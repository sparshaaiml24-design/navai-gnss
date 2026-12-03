import React from "react";
import { Pill } from "@/components/navai/ui";
import { num } from "@/lib/format";

export function MetricsTable({ model, testId = "metrics-table" }: any) {
  const rf = model.metrics.model;
  const base = model.metrics.baseline;
  const better = (k: string) => (k === "r2" ? (rf.r2 ?? -Infinity) > (base.r2 ?? -Infinity) : rf[k] < base[k]);
  return (
    <div className="overflow-x-auto nv-scroll">
      <table className="nv-table" data-testid={testId}>
        <thead><tr><th>Model (test block)</th><th>MAE ({model.unit || "?"})</th><th>RMSE ({model.unit || "?"})</th><th>R²</th><th>N</th></tr></thead>
        <tbody>
          <tr data-testid={`${testId}-rf`}>
            <td className="text-cyan-200">{(model.model_name || "Random Forest").split(" (")[0]}</td>
            {["mae", "rmse", "r2"].map((k) => <td key={k} className={better(k) ? "text-emerald-300" : "text-amber-300"} data-testid={`${testId}-rf-${k}`}>{num(rf[k], k === "r2" ? 3 : 4)}</td>)}
            <td>{rf.n}</td>
          </tr>
          <tr data-testid={`${testId}-baseline`}>
            <td className="text-slate-300">Persistence baseline</td>
            {["mae", "rmse", "r2"].map((k) => <td key={k} data-testid={`${testId}-baseline-${k}`}>{num(base[k], k === "r2" ? 3 : 4)}</td>)}
            <td>{base.n}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export function Verdict({ model }: any) {
  return (
    <div className={`rounded-md border p-3 text-sm ${model.rf_better_than_baseline ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200" : "border-amber-500/40 bg-amber-500/10 text-amber-200"}`} data-testid="model-verdict">
      <div className="mb-1"><Pill tone={model.rf_better_than_baseline ? "green" : "amber"}>{model.rf_better_than_baseline ? "model beats baseline" : "model worse than baseline"}</Pill></div>
      {model.verdict}
      {rfR2Note(model)}
    </div>
  );
}

function rfR2Note(model: any) {
  const r2 = model.metrics.model.r2;
  if (r2 === null || r2 === undefined) return <p className="mt-1 text-xs opacity-80">R² is undefined because the test values are constant.</p>;
  if (r2 < 0) return <p className="mt-1 text-xs opacity-80">Negative R² means the model is worse than predicting the test-set mean; high accuracy is not claimed.</p>;
  return null;
}
