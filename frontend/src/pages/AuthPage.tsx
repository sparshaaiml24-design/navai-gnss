import React from "react";
import { Satellite } from "lucide-react";

export default function AuthPage({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen bg-[#060A12]">
      <div className="nv-grid-bg relative hidden flex-1 flex-col justify-between border-r border-[#1E2C4F] p-12 lg:flex">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-md border border-cyan-500/40 bg-cyan-500/10">
            <Satellite className="h-5 w-5 text-cyan-300" />
          </div>
          <span className="font-display text-2xl font-bold tracking-wide text-slate-100">NavAI</span>
        </div>
        <div className="max-w-lg">
          <p className="mb-3 font-data text-xs uppercase tracking-[0.25em] text-cyan-400/80">Satellite Intelligence</p>
          <h1 className="font-display text-5xl font-bold uppercase leading-[1.05] text-slate-100">GNSS clock &amp; ephemeris error analysis</h1>
          <p className="mt-5 text-sm leading-relaxed text-slate-400">
            Upload historical GEO and MEO error datasets, analyse clock and orbit errors, and train Random Forest forecasters
            evaluated honestly against a persistence baseline.
          </p>
        </div>
        <p className="font-data text-[11px] uppercase tracking-wider text-slate-600">Historical datasets · live NTRIP / RTCM decoding kept separate</p>
      </div>
      <div className="flex flex-1 items-center justify-center p-6" data-testid="auth-page">{children}</div>
    </div>
  );
}
