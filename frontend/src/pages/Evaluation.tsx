import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ReferenceLine } from "recharts";
import { Download } from "lucide-react";
import { Link } from "react-router-dom";
import { useApi } from "@/lib/api";
import { useData } from "@/context/DataContext";
import { ErrorNote, Loading, NoDataset, PageHeader, Panel, Pill, btn } from "@/components/navai/ui";
import { TimeChart, axis, tooltipStyle } from "@/components/navai/charts";
import { MetricsTable, Verdict } from "@/components/navai/Metrics";
import { COLORS, LABELS, dt, duration, num } from "@/lib/format";

function CompareBars({ model }: any) {
  const rf = model.metrics.model, base = model.metrics.baseline;
  const data = [{ metric: "MAE", rf: rf.mae, baseline: base.mae }, { metric: "RMSE", rf: rf.rmse, baseline: base.rmse }];
  return (
    <div style={{ height: 240 }} data-testid="metrics-bar-chart">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 8, left: 4, bottom: 4 }}>
          <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" />
          <XAxis dataKey="metric" {...axis} /><YAxis {...axis} width={60} tickFormatter={(v) => Number(v).toPrecision(2)} />
          <Tooltip {...tooltipStyle} formatter={(v: any) => Number(v).toPrecision(5)} cursor={{ fill: "rgba(30,44,79,0.4)" }} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="rf" name={(model.model_name || "Random Forest").split(" (")[0]} fill={COLORS.actual} radius={[3, 3, 0, 0]} />
          <Bar dataKey="baseline" name="Persistence baseline" fill={COLORS.baseline} radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function ScatterFit({ model }: any) {
  const pts = model.evaluation.map((e: any) => ({ actual: e.actual, predicted: e.predicted }));
  const all = pts.flatMap((p: any) => [p.actual, p.predicted]);
  const lo = Math.min(...all), hi = Math.max(...all);
  return (
    <div style={{ height: 260 }} data-testid="scatter-chart">
      <ResponsiveContainer>
        <ScatterChart margin={{ top: 8, right: 16, left: 4, bottom: 16 }}>
          <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" />
          <XAxis type="number" dataKey="actual" name="Actual" domain={[lo, hi]} {...axis} tickFormatter={(v) => Number(v).toPrecision(2)} label={{ value: "actual", fill: "#64748B", fontSize: 11, position: "insideBottom", offset: -8 }} />
          <YAxis type="number" dataKey="predicted" name="Predicted" domain={[lo, hi]} {...axis} width={60} tickFormatter={(v) => Number(v).toPrecision(2)} />
          <Tooltip {...tooltipStyle} formatter={(v: any) => Number(v).toPrecision(5)} />
          <ReferenceLine segment={[{ x: lo, y: lo }, { x: hi, y: hi }]} stroke="#64748B" strokeDasharray="4 4" />
          <Scatter data={pts} fill={COLORS.predicted} />
        </ScatterChart>
      </ResponsiveContainer>
    </div>
  );
}

function Importances({ model }: any) {
  const data = model.feature_importances.slice(0, 10);
  return (
    <div style={{ height: 260 }} data-testid="importance-chart">
      <ResponsiveContainer>
        <BarChart data={data} layout="vertical" margin={{ left: 30, right: 16 }}>
          <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" />
          <XAxis type="number" {...axis} /><YAxis type="category" dataKey="feature" {...axis} width={100} />
          <Tooltip {...tooltipStyle} formatter={(v: any) => Number(v).toFixed(4)} cursor={{ fill: "rgba(30,44,79,0.4)" }} />
          <Bar dataKey="importance" radius={[0, 3, 3, 0]}>{data.map((_: any, i: number) => <Cell key={i} fill={i === 0 ? "#00F0FF" : "#007AFF"} />)}</Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function LossCurve({ curve }: any) {
  return (
    <div style={{ height: 260 }} data-testid="loss-curve-chart">
      <ResponsiveContainer>
        <LineChart data={curve} margin={{ top: 8, right: 16, left: 4, bottom: 4 }}>
          <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" />
          <XAxis dataKey="epoch" {...axis} /><YAxis {...axis} width={50} tickFormatter={(v) => Number(v).toPrecision(2)} />
          <Tooltip {...tooltipStyle} formatter={(v: any) => Number(v).toPrecision(4)} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Line dataKey="train_mse" name="train" stroke="#00F0FF" dot={false} isAnimationActive={false} />
          <Line dataKey="val_mse" name="validation" stroke="#F59E0B" dot={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function ModelComparison({ models, parameter, onPick }: any) {
  const same = models.filter((m: any) => m.parameter === parameter);
  if (same.length < 2) return null;
  const latest: any = {};
  same.forEach((m: any) => { const k = m.model_type || "random_forest"; if (!latest[k]) latest[k] = m; });
  const rows = Object.values(latest) as any[];
  const data = rows.map((m) => ({ name: `${(m.model_name || "Random Forest").split(" (")[0]} (lags ${m.lags})`, rmse: m.metrics.model.rmse, baseline_rmse: m.metrics.baseline.rmse }));
  const testRanges = new Set(rows.map((m) => m.test_block_id || `legacy-${m.id}`));
  const fair = testRanges.size === 1;
  return (
    <Panel title={`Model-wise comparison · ${LABELS[parameter]}`} subtitle="Latest model of each type for this target" testId="model-comparison">
      <div className="grid gap-6 xl:grid-cols-2">
        <table className="nv-table"><thead><tr><th>Model</th><th>Lags</th><th>Test N</th><th>MAE</th><th>RMSE</th><th>R²</th><th>Baseline RMSE</th><th>vs baseline</th></tr></thead>
          <tbody>{rows.map((m) => (
            <tr key={m.id} className="cursor-pointer" onClick={() => onPick(m.id)} data-testid={`compare-row-${m.model_type || "random_forest"}`}>
              <td className="text-slate-100">{(m.model_name || "Random Forest").split(" (")[0]}</td><td>{m.lags}</td><td>{m.split.test.observations}</td>
              <td>{num(m.metrics.model.mae)}</td><td>{num(m.metrics.model.rmse)}</td><td>{num(m.metrics.model.r2, 3)}</td><td>{num(m.metrics.baseline.rmse)}</td>
              <td>{m.rf_better_than_baseline ? <Pill tone="green">better</Pill> : <Pill tone="amber">worse</Pill>}</td>
            </tr>))}</tbody></table>
        <div style={{ height: 220 }}>
          <ResponsiveContainer>
            <BarChart data={data}><CartesianGrid stroke="#1E293B" strokeDasharray="3 3" /><XAxis dataKey="name" {...axis} /><YAxis {...axis} width={60} tickFormatter={(v) => Number(v).toPrecision(2)} />
              <Tooltip {...tooltipStyle} formatter={(v: any) => Number(v).toPrecision(5)} cursor={{ fill: "rgba(30,44,79,0.4)" }} /><Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="rmse" name="Model RMSE" fill="#00F0FF" radius={[3, 3, 0, 0]} /><Bar dataKey="baseline_rmse" name="Persistence RMSE (same test block)" fill="#94A3B8" radius={[3, 3, 0, 0]} /></BarChart>
          </ResponsiveContainer>
        </div>
      </div>
      {fair && <p className="mt-3 text-xs text-emerald-300" data-testid="comparison-fair">✓ Fair comparison: all models were evaluated on the identical test block ({rows[0].split.test.observations} observations from {dt(rows[0].split.test.start, true)}), so they share one persistence baseline.</p>}
      {!fair && <p className="mt-3 text-xs text-amber-300" data-testid="comparison-warning">These models were evaluated on different test blocks (some trained before the shared-split update), so each is compared with its own baseline. Use "Train all models (fair comparison)" in the ML Centre for a like-for-like comparison.</p>}
    </Panel>
  );
}

export default function Evaluation() {
  const api = useApi();
  const { selected, loading: dsLoading } = useData();
  const [models, setModels] = useState<any[] | null>(null);
  const [modelId, setModelId] = useState("");
  const [model, setModel] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!selected) return;
    setModels(null); setModel(null);
    api.get(`/models?dataset_id=${selected.id}`).then((list) => { setModels(list); setModelId(list[0]?.id || ""); }).catch((e) => setError(e.message));
  }, [api, selected]);
  useEffect(() => { if (modelId) api.get(`/models/${modelId}`).then(setModel).catch((e) => setError(e.message)); }, [api, modelId]);

  const series = useMemo(() => model?.evaluation.map((e: any) => ({ ...e, residual: e.predicted - e.actual })) || [], [model]);

  if (dsLoading) return <Loading />;
  if (!selected) return <><PageHeader eyebrow="Model Evaluation" title="Model evaluation" /><NoDataset /></>;
  return (
    <div data-testid="page-model-evaluation">
      <PageHeader eyebrow="Model Evaluation" title="Models vs persistence baseline"
        description="Metrics are calculated by the backend on the chronologically held-out test block. Persistence baseline predicts each value as the previous observation."
        actions={models?.length ? <>
          <button className={btn.secondary} onClick={() => api.download(`/reports/models/${modelId}/evaluation.csv`, "evaluation.csv").then(() => toast.success("Evaluation downloaded")).catch((e) => toast.error(e.message))} data-testid="evaluation-download-btn"><Download className="h-4 w-4" /> Test predictions CSV</button>
          <button className={btn.ghost} onClick={() => api.download(`/reports/metrics.csv?dataset_id=${selected.id}`, "metrics.csv").catch((e) => toast.error(e.message))} data-testid="metrics-download-btn"><Download className="h-3 w-3" /> All metrics CSV</button>
        </> : null} />
      <ErrorNote message={error} />
      {!models && <Loading />}
      {models && !models.length && (
        <Panel testId="evaluation-empty"><p className="text-sm text-slate-400">No trained models for <b>{selected.name}</b>. <Link to="/predictions" className="text-cyan-300 underline">Train a model in the ML Centre</Link> first.</p></Panel>
      )}
      {models && models.length > 0 && (
        <div className="space-y-6">
          <Panel title="All models for this dataset" testId="evaluation-models-table">
            <div className="overflow-x-auto nv-scroll"><table className="nv-table">
              <thead><tr><th></th><th>Parameter</th><th>Model</th><th>Trained</th><th>Lags</th><th>Model MAE</th><th>Model RMSE</th><th>Model R²</th><th>Base MAE</th><th>Base RMSE</th><th>Base R²</th><th>Result</th></tr></thead>
              <tbody>{models.map((m) => (
                <tr key={m.id} onClick={() => setModelId(m.id)} className="cursor-pointer" data-testid={`evaluation-model-row-${m.id}`}>
                  <td><input type="radio" readOnly checked={m.id === modelId} className="accent-cyan-400" /></td>
                  <td className="text-slate-100">{LABELS[m.parameter]}</td><td>{(m.model_name || "Random Forest").split(" (")[0]}</td><td>{dt(m.trained_at, true)}</td><td>{m.lags}</td>
                  <td>{num(m.metrics.model.mae)}</td><td>{num(m.metrics.model.rmse)}</td><td>{num(m.metrics.model.r2, 3)}</td>
                  <td>{num(m.metrics.baseline.mae)}</td><td>{num(m.metrics.baseline.rmse)}</td><td>{num(m.metrics.baseline.r2, 3)}</td>
                  <td>{m.rf_better_than_baseline ? <Pill tone="green">better</Pill> : <Pill tone="amber">worse</Pill>}</td>
                </tr>
              ))}</tbody>
            </table></div>
          </Panel>
          {!model ? <Loading /> : (
            <>
              <ModelComparison models={models} parameter={model.parameter} onPick={setModelId} />
              <div className="grid gap-6 xl:grid-cols-3">
                <Panel title={`Test metrics · ${model.parameter_label}`} className="xl:col-span-2" testId="evaluation-metrics">
                  <MetricsTable model={model} testId="eval-metrics-table" />
                  <div className="mt-4"><Verdict model={model} /></div>
                  <p className="mt-3 text-xs text-slate-500">Validation block — model RMSE {num(model.metrics.validation_model.rmse)} vs baseline {num(model.metrics.validation_baseline.rmse)}. RMSE skill vs baseline: <span className="font-data">{model.rmse_skill_vs_baseline === null ? "—" : `${(model.rmse_skill_vs_baseline * 100).toFixed(1)}%`}</span></p>
                </Panel>
                <Panel title="MAE / RMSE comparison"><CompareBars model={model} /></Panel>
              </div>
              <Panel title="Actual vs predicted (test block)" subtitle="One-step-ahead predictions using only earlier observations" testId="actual-vs-predicted-panel">
                <TimeChart data={series} unit={model.unit} testId="actual-vs-predicted-chart" lines={[
                  { key: "actual", name: "Actual", color: COLORS.actual, dots: true },
                  { key: "predicted", name: (model.model_name || "Random Forest").split(" (")[0], color: COLORS.predicted, dots: true },
                  { key: "baseline", name: "Persistence baseline", color: COLORS.baseline, dashed: true },
                ]} />
              </Panel>
              <div className="grid gap-6 xl:grid-cols-3">
                <Panel title="Predicted vs actual scatter" subtitle="Dashed line = perfect prediction"><ScatterFit model={model} /></Panel>
                <Panel title="Residuals (RF − actual)"><TimeChart data={series} unit={model.unit} height={260} lines={[{ key: "residual", name: "Residual", color: "#F43F5E", dots: true }]} /></Panel>
                {model.feature_importances?.length ? <Panel title="Feature importance"><Importances model={model} /></Panel>
                  : <Panel title="Training curve (real losses)" subtitle="Standardised MSE per epoch"><LossCurve curve={model.loss_curve || []} /></Panel>}
              </div>
              <div className="grid gap-6 xl:grid-cols-2">
                <Panel title="Training & testing information" testId="evaluation-training-info">
                  <table className="nv-table"><tbody>
                    <tr><td className="text-slate-500">Model</td><td>{model.model_name}{model.n_estimators ? ` · ${model.n_estimators} trees` : ""} · seed 42</td></tr>
                    <tr><td className="text-slate-500">Split method</td><td>{model.split.method}</td></tr>
                    {["train", "validation", "test"].map((k) => <tr key={k} data-testid={`split-${k}`}><td className="text-slate-500 capitalize">{k}</td><td>{model.split[k].observations} obs · {dt(model.split[k].start, true)} → {dt(model.split[k].end, true)}</td></tr>)}
                    <tr><td className="text-slate-500">Features</td><td className="whitespace-normal break-words" style={{ maxWidth: 360 }}>{model.features.join(", ")}</td></tr>
                    <tr><td className="text-slate-500">Selected params</td><td className="whitespace-normal">{Object.entries(model.hyperparameters).map(([k, v]) => `${k}=${String(v)}`).join(", ")}</td></tr>
                    <tr><td className="text-slate-500">Saved artifact</td><td>{model.artifact_format} · {(model.artifact_bytes / 1024).toFixed(1)} KB</td></tr>
                  </tbody></table>
                  <p className="mt-3 text-xs leading-relaxed text-slate-500">{model.protocol}</p>
                </Panel>
                <Panel title="Dataset information" testId="evaluation-dataset-info">
                  <table className="nv-table"><tbody>
                    <tr><td className="text-slate-500">Dataset</td><td>[{model.orbit_type}] {model.dataset_name}</td></tr>
                    <tr><td className="text-slate-500">Parameter / unit</td><td>{model.parameter_label} · {model.unit || "unknown"}</td></tr>
                    <tr><td className="text-slate-500">Valid observations</td><td>{model.valid_observations} ({model.windows} lag windows, lags={model.lags})</td></tr>
                    <tr><td className="text-slate-500">Median sampling step</td><td>{duration(model.sampling_step_seconds)}</td></tr>
                    <tr><td className="text-slate-500">Irregular intervals</td><td>{selected.meta.intervals.irregular_intervals} (gap to target used as a feature)</td></tr>
                  </tbody></table>
                  <p className="mt-3 text-[11px] uppercase tracking-widest text-slate-500">Validation search (RMSE)</p>
                  <div className="mt-2 grid grid-cols-2 gap-1 font-data text-[11px] text-slate-400 md:grid-cols-4">
                    {model.validation_search.map((v: any, i: number) => <span key={i}>d={String(v.params.max_depth)} l={v.params.min_samples_leaf}: {num(v.val_rmse, 3)}</span>)}
                  </div>
                </Panel>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
