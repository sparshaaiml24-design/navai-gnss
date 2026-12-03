import React from "react";

export const GNSS_STATUS: Record<string, { label: string; tone: string; dot: string }> = {
  not_configured: { label: "Not configured", tone: "border-slate-600 text-slate-300", dot: "bg-slate-500" },
  disconnected: { label: "Disconnected", tone: "border-slate-600 text-slate-300", dot: "bg-slate-500" },
  connecting: { label: "Connecting", tone: "border-amber-500/50 text-amber-300", dot: "bg-amber-400 nv-pulse" },
  connected: { label: "Connected", tone: "border-sky-500/50 text-sky-300", dot: "bg-sky-400" },
  receiving: { label: "Receiving data", tone: "border-cyan-500/50 text-cyan-300", dot: "bg-cyan-400 nv-pulse" },
  decoding: { label: "Decoding data", tone: "border-emerald-500/50 text-emerald-300", dot: "bg-emerald-400 nv-pulse" },
  ssr_available: { label: "SSR available", tone: "border-fuchsia-500/50 text-fuchsia-300", dot: "bg-fuchsia-400 nv-pulse" },
  error: { label: "Error", tone: "border-rose-500/50 text-rose-300", dot: "bg-rose-500" },
};

export function GnssStatusPill({ status }: { status: string }) {
  const s = GNSS_STATUS[status] || GNSS_STATUS.error;
  return (
    <span className={`inline-flex items-center gap-2 rounded border bg-[#0B132B] px-2.5 py-1 font-data text-xs uppercase tracking-wider ${s.tone}`} data-testid="gnss-status-pill" data-status={status}>
      <span className={`h-2 w-2 rounded-full ${s.dot}`} /> {s.label}
    </span>
  );
}
