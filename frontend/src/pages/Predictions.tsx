import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, Cpu, Download, Loader2, Play, Sparkles } from "lucide-react";
import { useApi } from "@/lib/api";
import { useData } from "@/context/DataContext";
import { ErrorNote, Field, Loading, NoDataset, PageHeader, Panel, Pill, btn } from "@/components/navai/ui";
import { TimeChart } from "@/components/navai/charts";
import { MetricsTable, Verdict } from "@/components/navai/Metrics";
import { COLORS, LABELS, dt, duration, num } from "@/lib/format";

export default function Predictions() {
  const api = useApi();
  const { selected, loading: dsLoading } = useData();
  const [parameter, setParameter] = useState("clock");
  const [lags, setLags] = useState(6);
  const [timeFeatures, setTimeFeatures] = useState(true);
  const [horizon, setHorizon] = useState(12);
  const [models, setModels] = useState<any[]>([]);
  const [modelId, setModelId] = useState<string>("");
  const [model, setModel] = useState<any>(null);
  const [forecast, setForecast] = useState<any>(null);
  const [busy, setBusy] = useState<"" | "train" | "forecast" | "load">("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { if (selected && !selected.meta.parameters.includes(parameter)) setParameter(selected.meta.parameters[0]); }, [selected, parameter]);

  const loadModels = useCallback(async (pick?: string) => {
    if (!selected) return;
    const list = (await api.get(`/models?dataset_id=${selected.id}`)).filter((m: any) => m.parameter === parameter);
    setModels(list);
    setModelId(pick || list[0]?.id || "");
  }, [api, selected, parameter]);

  useEffect(() => { setModel(null); setForecast(null); loadModels().catch((e) => setError(e.message)); }, [loadModels]);

  useEffect(() => {
    if (!modelId) { setModel(null); return; }
    setBusy("load");
    Promise.all([api.get(`/models/${modelId}`), api.get(`/predictions?model_id=${modelId}`)])
      .then(([m, preds]) => { setModel(m); setForecast(preds[0] || null); })
      .catch((e) => setError(e.message)).finally(() => setBusy(""));
  }, [api, modelId]);

  const train = async () => {
    setBusy("train"); setError(null);
    try {
      const m = await api.post("/models/train", { dataset_id: selected.id, parameter, model: "random_forest", lags, time_features: timeFeatures });
      toast.success(`Random Forest trained on ${m.split.train.observations} observations`);
      await loadModels(m.id);
    } catch (e: any) { setError(e.message); toast.error("Training failed"); setBusy(""); }
  };

  const runForecast = async () => {
    setBusy("forecast"); setError(null);
    try {
      const p = await api.post(`/models/${modelId}/forecast`, { horizon });
      setForecast(p);
      toast.success(`${p.horizon}-step forecast generated from saved model`);
    } catch (e: any) { setError(e.message); toast.error("Forecast failed"); } finally { setBusy(""); }
  };

  const chart = useMemo(() => {
    if (!model) return [];
    const hist = model.history.slice(-80).map((h: any) => ({ date: h.date, actual: h.actual }));
    const evalMap = Object.fromEntries(model.evaluation.map((e: any) => [e.date, e.predicted]));
    const rows = hist.map((h: any) => ({ ...h, test_pred: evalMap[h.date] ?? null }));
    if (forecast) {
      if (rows.length) rows[rows.length - 1].forecast = rows[rows.length - 1].actual;
      forecast.rows.forEach((r: any) => rows.push({ date: r.date, forecast: r.predicted }));
    }
    return rows;
  }, [model, forecast]);

  if (dsLoading) return <Loading />;
  if (!selected) return <><PageHeader eyebrow="AI Predictions" title="Random Forest forecasting" /><NoDataset /></>;
  const step = selected.meta.intervals.median_seconds;

  return (
    <div data-testid="page-predictions">
      <PageHeader eyebrow="AI Predictions" title="Random Forest forecasting"
        description="Train a scikit-learn RandomForestRegressor on lagged observations of the selected dataset, then generate recursive forecasts from the saved model. Forecasts are model-generated, not live satellite measurements." />
      <div className="grid gap-6 xl:grid-cols-3">
        <Panel title="Training setup" testId="training-setup">
          <div className="space-y-4">
            <Field label="1 · Dataset"><div className="nv-input font-data text-xs" data-testid="predict-dataset">[{selected.meta.orbit_type}] {selected.name}</div></Field>
            <Field label="2 · Error parameter">
              <select className="nv-input" value={parameter} onChange={(e) => setParameter(e.target.value)} data-testid="predict-parameter-select">
                {selected.meta.parameters.map((p: string) => <option key={p} value={p}>{LABELS[p]} ({selected.meta.units[p] || "unknown"})</option>)}
              </select>
            </Field>
            <Field label="3 · Model">
              <select className="nv-input" value="random_forest" onChange={() => {}} data-testid="predict-model-select">
                <option value="random_forest">Random Forest Regressor</option>
                <option disabled>LSTM — future scope</option><option disabled>PatchTST — future scope</option>
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Lag observations" hint="2–24 previous values">
                <input type="number" min={2} max={24} className="nv-input" value={lags} onChange={(e) => setLags(Number(e.target.value))} data-testid="predict-lags-input" />
              </Field>
              <Field label="Time features" hint="hour-of-day sin/cos">
                <label className="flex h-[38px] items-center gap-2 text-sm text-slate-300">
                  <input type="checkbox" checked={timeFeatures} onChange={(e) => setTimeFeatures(e.target.checked)} className="accent-cyan-400" data-testid="predict-time-features" /> include
                </label>
              </Field>
            </div>
            <button className={`${btn.primary} w-full`} onClick={train} disabled={!!busy} data-testid="train-model-btn">
              {busy === "train" ? <><Loader2 className="h-4 w-4 animate-spin" /> Training Random Forest…</> : <><Cpu className="h-4 w-4" /> 4 · Train model</>}
            </button>
            <p className="text-xs leading-relaxed text-slate-500">Chronological 70/15/15 split, no shuffling. Hyper-parameters are chosen on the validation block; metrics come from the untouched test block. Persistence baseline = previous observation.</p>
            <ErrorNote message={error} testId="predict-error" />
          </div>
        </Panel>

        <Panel title="Training status" className="xl:col-span-2" testId="training-status"
          actions={models.length > 0 && (
            <select className="nv-input py-1 text-xs" value={modelId} onChange={(e) => setModelId(e.target.value)} data-testid="predict-model-history-select">
              {models.map((m) => <option key={m.id} value={m.id}>{dt(m.trained_at, true)} · lags {m.lags}</option>)}
            </select>
          )}>
          {busy === "load" && <Loading label="Loading saved model…" />}
          {!model && busy !== "load" && (
            <p className="text-sm text-slate-400" data-testid="model-status-untrained">Status: <Pill>not trained</Pill> No Random Forest has been trained for {LABELS[parameter]} on this dataset yet.</p>
          )}
          {model && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Pill tone="green" testId="model-status-trained">trained</Pill>
                <span className="font-data text-slate-300" data-testid="model-name">{model.model_name}</span>
                <span className="text-slate-500">· {dt(model.trained_at, true)}</span>
              </div>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                {[["Training obs.", model.split.train.observations, "train"], ["Validation obs.", model.split.validation.observations, "val"], ["Test obs.", model.split.test.observations, "test"],
                  ["Best params", `depth ${model.hyperparameters.max_depth ?? "∞"} · leaf ${model.hyperparameters.min_samples_leaf}`, "params"]].map(([l, v, id]) => (
                  <div key={id as string} className="rounded-md border border-[#1E2C4F] bg-[#0B132B] p-3" data-testid={`model-info-${id}`}>
                    <div className="text-[10px] uppercase tracking-widest text-slate-500">{l}</div><div className="mt-1 font-data text-sm text-slate-100">{v as any}</div>
                  </div>
                ))}
              </div>
              <MetricsTable model={model} />
              <Verdict model={model} />
            </div>
          )}
        </Panel>
      </div>

      {model && (
        <>
          <Panel title="5 · Generate forecast" className="mt-6" testId="forecast-panel">
            <div className="flex flex-wrap items-end gap-4">
              <Field label="Horizon (steps)" hint={`1 step = median sampling interval ${duration(model.sampling_step_seconds ?? step)}`}>
                <input type="number" min={1} max={48} className="nv-input w-36" value={horizon} onChange={(e) => setHorizon(Number(e.target.value))} data-testid="forecast-horizon-input" />
              </Field>
              <div className="pb-6 font-data text-xs text-slate-400">≈ {duration(horizon * (model.sampling_step_seconds || 0))} ahead of the last observation ({dt(model.history[model.history.length - 1].date, true)})</div>
              <button className={`${btn.primary} mb-6`} onClick={runForecast} disabled={!!busy} data-testid="generate-forecast-btn">
                {busy === "forecast" ? <><Loader2 className="h-4 w-4 animate-spin" /> Forecasting…</> : <><Play className="h-4 w-4" /> Generate forecast</>}
              </button>
            </div>
            <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200" data-testid="forecast-disclaimer">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              Model-generated predictions from historical data — not live satellite measurements. Forecasts are recursive (each step reuses previous predictions), so error grows with horizon; the test RMSE of {num(model.metrics.random_forest.rmse)} {model.unit} applies to one-step predictions only.
            </div>
          </Panel>
          <div className="mt-6 grid gap-6 xl:grid-cols-3">
            <Panel title="Prediction graph" subtitle="Last 80 observations, test-block RF predictions and the future forecast" className="xl:col-span-2" testId="prediction-chart-panel">
              <TimeChart data={chart} unit={model.unit} testId="prediction-chart" refX={forecast ? model.history[model.history.length - 1].date : undefined} lines={[
                { key: "actual", name: "Observed", color: COLORS.actual },
                { key: "test_pred", name: "RF test prediction", color: "#818CF8", dots: true, width: 1.2 },
                { key: "forecast", name: "Forecast (model-generated)", color: COLORS.forecast, dashed: true, dots: true, width: 2 },
              ]} />
            </Panel>
            <Panel title="Predicted values" testId="forecast-values-panel"
              actions={forecast && <button className={btn.ghost} onClick={() => api.download(`/reports/predictions/${forecast.id}.csv`, "forecast.csv").catch((e) => toast.error(e.message))} data-testid="forecast-download-btn"><Download className="h-3 w-3" /> CSV</button>}>
              {forecast ? (
                <div className="max-h-[320px] overflow-auto nv-scroll">
                  <p className="mb-2 flex items-center gap-1 text-xs text-amber-300"><Sparkles className="h-3 w-3" /> generated {dt(forecast.generated_at, true)} · loaded from {forecast.loaded_from}</p>
                  <table className="nv-table" data-testid="forecast-table">
                    <thead><tr><th>Step</th><th>Timestamp (UTC)</th><th>Predicted ({forecast.unit || "?"})</th></tr></thead>
                    <tbody>{forecast.rows.map((r: any) => <tr key={r.step}><td>{r.step}</td><td>{dt(r.date, true)}</td><td>{num(r.predicted, 6)}</td></tr>)}</tbody>
                  </table>
                </div>
              ) : <p className="text-sm text-slate-500" data-testid="no-forecast">No forecast generated for this model yet.</p>}
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
