import React from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Database, Loader2 } from "lucide-react";
import { num } from "@/lib/format";

export const btn = {
  primary:
    "inline-flex items-center justify-center gap-2 rounded-md bg-cyan-400 px-4 py-2 text-sm font-semibold text-slate-950 transition-colors hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-50",
  secondary:
    "inline-flex items-center justify-center gap-2 rounded-md border border-cyan-500/30 bg-[#142247] px-4 py-2 text-sm font-medium text-cyan-300 transition-colors hover:bg-[#1C3063] disabled:cursor-not-allowed disabled:opacity-50",
  ghost:
    "inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-700 px-3 py-1.5 text-xs text-slate-300 transition-colors hover:border-slate-500 hover:text-white disabled:opacity-50",
  danger:
    "inline-flex items-center justify-center gap-1.5 rounded-md border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs text-rose-300 transition-colors hover:bg-rose-500/25",
};

export function PageHeader({ eyebrow, title, description, actions, testId }: any) {
  return (
    <div className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between nv-fade-in" data-testid={testId}>
      <div className="max-w-3xl">
        <p className="mb-2 font-data text-[11px] uppercase tracking-[0.25em] text-cyan-400/80">{eyebrow}</p>
        <h1 className="font-display text-3xl font-bold uppercase tracking-tight text-slate-100 sm:text-4xl">{title}</h1>
        {description && <p className="mt-2 text-sm leading-relaxed text-slate-400">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Panel({ title, subtitle, children, actions, className = "", testId }: any) {
  return (
    <section className={`rounded-lg border border-[#1E2C4F] bg-[#0F1A36] p-5 nv-fade-in ${className}`} data-testid={testId}>
      {(title || actions) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            {title && <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300/90">{title}</h2>}
            {subtitle && <p className="mt-1 text-xs text-slate-500">{subtitle}</p>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Kpi({ label, value, sub, icon: Icon, tone = "cyan", testId }: any) {
  const tones: any = { cyan: "text-cyan-300", green: "text-emerald-400", amber: "text-amber-400", red: "text-rose-400", slate: "text-slate-300" };
  return (
    <div className="flex flex-col justify-between rounded-lg border border-[#1E2C4F] bg-[#0B132B] p-5 transition-colors hover:border-cyan-500/40" data-testid={testId}>
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-widest text-slate-400">{label}</span>
        {Icon && <Icon className={`h-4 w-4 ${tones[tone]}`} />}
      </div>
      <div className={`mt-3 font-data text-2xl font-bold tracking-tight ${tones[tone]}`} data-testid={testId ? `${testId}-value` : undefined}>{value}</div>
      {sub && <div className="mt-1 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

export function Pill({ tone = "slate", children, testId }: any) {
  const tones: any = {
    cyan: "border-cyan-500/40 bg-cyan-500/10 text-cyan-300",
    green: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
    amber: "border-amber-500/40 bg-amber-500/10 text-amber-300",
    red: "border-rose-500/40 bg-rose-500/10 text-rose-300",
    slate: "border-slate-600 bg-slate-800/40 text-slate-300",
  };
  return <span className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-data text-[11px] uppercase tracking-wider ${tones[tone]}`} data-testid={testId}>{children}</span>;
}

export function ErrorNote({ message, testId = "error-message" }: any) {
  if (!message) return null;
  return (
    <div className="flex items-start gap-2 rounded-md border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-200" role="alert" data-testid={testId}>
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> <span>{message}</span>
    </div>
  );
}

export function Loading({ label = "Loading from backend…" }: any) {
  return (
    <div className="flex items-center gap-2 p-6 text-sm text-slate-400" data-testid="loading-indicator">
      <Loader2 className="h-4 w-4 animate-spin text-cyan-400" /> {label}
    </div>
  );
}

export function NoDataset() {
  return (
    <Panel testId="no-dataset-state">
      <div className="flex flex-col items-start gap-3 py-6">
        <Database className="h-8 w-8 text-cyan-400" />
        <p className="font-display text-xl font-semibold text-slate-100">No dataset uploaded yet</p>
        <p className="max-w-lg text-sm text-slate-400">Upload a GEO or MEO CSV file first. Every analysis on this page is calculated by the Python backend from your uploaded data.</p>
        <Link to="/upload" className={btn.primary} data-testid="go-upload-link">Go to Dataset Upload</Link>
      </div>
    </Panel>
  );
}

export function StatsTable({ stats, params, units, labels, testId }: any) {
  const keys = [["count", "N"], ["min", "Min"], ["max", "Max"], ["mean", "Mean"], ["std", "Std dev"], ["median", "Median"], ["rms", "RMS"]];
  return (
    <div className="overflow-x-auto nv-scroll" data-testid={testId}>
      <table className="nv-table">
        <thead>
          <tr><th>Parameter</th><th>Unit</th>{keys.map(([, l]) => <th key={l}>{l}</th>)}<th>Trend / day</th><th>Outliers</th></tr>
        </thead>
        <tbody>
          {params.map((p: string) => {
            const s = stats[p];
            return (
              <tr key={p} data-testid={`stats-row-${p}`}>
                <td className="text-slate-100">{labels[p]}</td>
                <td>{units[p] || "unknown"}</td>
                {keys.map(([k]) => <td key={k}>{k === "count" ? s?.[k] : num(s?.[k])}</td>)}
                <td>{s?.trend ? num(s.trend.slope_per_day) : "—"}</td>
                <td>{s?.outliers ?? "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function Field({ label, children, hint }: any) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[11px] font-semibold uppercase tracking-widest text-slate-400">{label}</span>
      {children}
      {hint && <span className="text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export function Warnings({ items, testId = "dataset-warnings" }: any) {
  if (!items?.length) return null;
  return (
    <ul className="space-y-1.5" data-testid={testId}>
      {items.map((w: string, i: number) => (
        <li key={i} className="flex gap-2 text-xs leading-relaxed text-amber-200/90">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" /> {w}
        </li>
      ))}
    </ul>
  );
}
