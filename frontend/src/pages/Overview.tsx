import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Activity, Clock, Cpu, Database, Orbit, Satellite, Sigma, Target } from "lucide-react";
import { useApi } from "@/lib/api";
import { useData } from "@/context/DataContext";
import { ErrorNote, Kpi, Loading, NoDataset, PageHeader, Panel, Pill, btn } from "@/components/navai/ui";
import { TimeChart } from "@/components/navai/charts";
import { COLORS, LABELS, dt, num } from "@/lib/format";

function OrbitStatus({ type, ids, summaries }: any) {
  const loaded = ids.length > 0;
  const latest = summaries.find((s: any) => s.orbit_type === type);
  return (
    <Panel title={`${type} datasets`} testId={`status-${type.toLowerCase()}`}
      actions={<Pill tone={loaded ? "green" : "slate"} testId={`status-${type.toLowerCase()}-pill`}>{loaded ? `${ids.length} loaded` : "not uploaded"}</Pill>}>
      {latest ? (
        <div className="space-y-1 text-sm text-slate-300">
          <p className="truncate font-data text-xs text-slate-400">{latest.name}</p>
          <p><span className="text-slate-500">Observations:</span> <span className="font-data">{latest.valid_rows}</span></p>
          <p><span className="text-slate-500">Span:</span> <span className="font-data text-xs">{dt(latest.start, true)} → {dt(latest.end, true)}</span></p>
        </div>
      ) : (
        <p className="text-sm text-slate-500">No {type} dataset has been uploaded. <Link to="/upload" className="text-cyan-300 underline">Upload one</Link>.</p>
      )}
    </Panel>
  );
}

export default function Overview() {
  const api = useApi();
  const { datasets, selectedId } = useData();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.get("/overview").then(setData).catch((e) => setError(e.message));
  }, [api, datasets.length]);

  if (error) return <ErrorNote message={error} />;
  if (!data) return <Loading />;
  const summary = data.summaries.find((s: any) => s.id === selectedId) || data.summaries[0];
  const model = data.models[0];
  const pred = data.latest_prediction;
  const rf = model?.metrics.random_forest;

  return (
    <div data-testid="page-mission-overview">
      <PageHeader eyebrow="Mission Overview" title="Satellite error intelligence"
        description="All figures below are computed by the Python backend from your uploaded historical datasets. Nothing on this page is a live satellite measurement." />
      {!data.total_datasets ? <NoDataset /> : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            <Kpi label="Datasets" value={data.total_datasets} sub={`${data.geo.length} GEO · ${data.meo.length} MEO`} icon={Database} testId="kpi-datasets" />
            <Kpi label="Observations" value={data.total_observations.toLocaleString()} sub={`${data.total_rows_in_files} rows in files`} icon={Activity} testId="kpi-observations" />
            <Kpi label="Models trained" value={data.model_count} sub={model ? `latest: ${LABELS[model.parameter]}` : "no model trained yet"} icon={Cpu}
              tone={data.model_count ? "green" : "slate"} testId="kpi-models" />
            <Kpi label="Latest RF test RMSE" value={rf ? num(rf.rmse) : "—"} icon={Target} tone={model ? (model.rf_better_than_baseline ? "green" : "amber") : "slate"}
              sub={model ? `${model.unit || ""} · baseline ${num(model.metrics.baseline.rmse)} · R² ${num(rf.r2, 3)}` : "train a model on AI Predictions"} testId="kpi-latest-rmse" />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <OrbitStatus type="GEO" ids={data.geo} summaries={data.summaries} />
            <OrbitStatus type="MEO" ids={data.meo} summaries={data.summaries} />
          </div>

          {summary && (
            <>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                <Kpi label="Clock error mean" value={summary.clock ? num(summary.clock.mean) : "n/a"} sub={summary.clock ? `σ ${num(summary.clock.std)} ${summary.units.clock || ""}` : "no clock column"} icon={Clock} testId="kpi-clock-mean" />
                <Kpi label="Clock error range" value={summary.clock ? `${num(summary.clock.min, 2)} … ${num(summary.clock.max, 2)}` : "n/a"} sub={summary.units.clock || ""} icon={Sigma} testId="kpi-clock-range" />
                <Kpi label="3D position error mean" value={summary.orbit ? num(summary.orbit.mean) : "n/a"} sub={summary.orbit ? `σ ${num(summary.orbit.std)} ${summary.units.orbit || ""}` : "X/Y/Z not all available"} icon={Orbit} testId="kpi-orbit-mean" />
                <Kpi label="3D position error max" value={summary.orbit ? num(summary.orbit.max) : "n/a"} sub={summary.units.orbit || ""} icon={Satellite} tone="red" testId="kpi-orbit-max" />
              </div>
              <div className="grid gap-4 xl:grid-cols-2">
                <Panel title={`Clock error · ${summary.name}`} subtitle={`[${summary.orbit_type}] unit: ${summary.units.clock || "unknown"}`} testId="overview-clock-chart">
                  <TimeChart data={summary.clock_series} lines={[{ key: "value", name: LABELS.clock, color: COLORS.clock }]} unit={summary.units.clock} height={240} />
                </Panel>
                <Panel title={`3D position error · ${summary.name}`} subtitle="√(X² + Y² + Z²) from the uploaded components" testId="overview-orbit-chart">
                  {summary.orbit_series.length ? <TimeChart data={summary.orbit_series} lines={[{ key: "value", name: LABELS.orbit, color: COLORS.orbit }]} unit={summary.units.orbit} height={240} />
                    : <p className="text-sm text-slate-500">Unavailable for this dataset.</p>}
                </Panel>
              </div>
            </>
          )}

          <div className="grid gap-4 xl:grid-cols-3">
            <Panel title="Model training & evaluation" className="xl:col-span-2" testId="overview-models"
              actions={<Link to="/evaluation" className={btn.ghost} data-testid="overview-goto-evaluation">Open evaluation</Link>}>
              {data.models.length ? (
                <div className="overflow-x-auto nv-scroll">
                  <table className="nv-table">
                    <thead><tr><th>Dataset</th><th>Parameter</th><th>Train/Val/Test</th><th>RF MAE</th><th>RF RMSE</th><th>RF R²</th><th>Baseline RMSE</th><th>Result</th></tr></thead>
                    <tbody>
                      {data.models.map((m: any) => (
                        <tr key={m.id} data-testid={`overview-model-row-${m.id}`}>
                          <td>[{m.orbit_type}] {m.dataset_name}</td><td>{LABELS[m.parameter]}</td>
                          <td>{m.split.train.observations}/{m.split.validation.observations}/{m.split.test.observations}</td>
                          <td>{num(m.metrics.random_forest.mae)}</td><td>{num(m.metrics.random_forest.rmse)}</td><td>{num(m.metrics.random_forest.r2, 3)}</td>
                          <td>{num(m.metrics.baseline.rmse)}</td>
                          <td>{m.rf_better_than_baseline ? <Pill tone="green">beats baseline</Pill> : <Pill tone="amber">worse than baseline</Pill>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="text-sm text-slate-500" data-testid="overview-no-models">Model status: <b className="text-slate-300">not trained</b>. Train a Random Forest on the AI Predictions page.</p>}
            </Panel>
            <Panel title="Latest prediction" testId="overview-latest-prediction"
              actions={<Pill tone="amber">model-generated</Pill>}>
              {pred ? (
                <div className="space-y-2 text-sm">
                  <p className="text-slate-300">{LABELS[pred.parameter]} · [{pred.orbit_type}] {pred.dataset_name}</p>
                  <p className="text-xs text-slate-500">Generated {dt(pred.generated_at, true)} · {pred.horizon} steps</p>
                  <table className="nv-table mt-2">
                    <thead><tr><th>Timestamp</th><th>Predicted ({pred.unit || "?"})</th></tr></thead>
                    <tbody>{pred.rows.slice(0, 5).map((r: any) => <tr key={r.step}><td>{dt(r.date, true)}</td><td>{num(r.predicted)}</td></tr>)}</tbody>
                  </table>
                </div>
              ) : <p className="text-sm text-slate-500">No forecast generated yet.</p>}
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}
