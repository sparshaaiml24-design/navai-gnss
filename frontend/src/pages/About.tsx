import React from "react";
import { Brain, CheckCircle2, Layers, RadioTower, Satellite, Timer, Waves } from "lucide-react";
import { PageHeader, Panel, Pill } from "@/components/navai/ui";

const IMPLEMENTED = [
  "CSV upload with column/unit detection, DD-MM / MM-DD timestamp auto-detection, missing, invalid, duplicate and irregular-interval checks; originals preserved",
  "Clock error statistics, rolling mean, linear trend and robust outlier detection",
  "X/Y/Z ephemeris error analysis, 3D position error √(X²+Y²+Z²) and GEO vs MEO comparison",
  "Random Forest (scikit-learn), LSTM and PatchTST-style Transformer (PyTorch) trained from the app, saved with Joblib and reused for forecasts",
  "Chronological 70/15/15 split, train-only scaling, persistence baseline, MAE / RMSE / R² on the held-out test block",
  "NTRIP 1.0 / 2.0 client on the backend: sourcetable browser, configurable casters, encrypted credentials, reconnection, byte and frame counters",
  "RTCM 3 framing with CRC-24Q validation and decoding (pyrtcm) of station, ephemeris, MSM and SSR messages",
  "SSR orbit (radial/along/cross) and clock (C0/C1/C2) extraction per satellite, stored when actually received",
  "CSV, SVG chart and PDF reports, including a consolidated GEO/MEO report; beginner Learning Guide",
];

const FUTURE = [
  { icon: Timer, title: "Continuous real-time prediction", body: "Forecast satellite errors continuously as new epochs arrive from the live NTRIP stream." },
  { icon: Brain, title: "Online model retraining", body: "Retrain or fine-tune RF/LSTM/PatchTST incrementally on newly received live data." },
  { icon: Waves, title: "Rolling live forecasts", body: "Rolling multi-step forecasts from live SSR-corrected orbit and clock values." },
  { icon: Layers, title: "Automatic model adaptation", body: "Detect drift in satellite error patterns and switch or adapt models automatically." },
  { icon: Satellite, title: "Applying SSR to broadcast orbits", body: "Combine decoded SSR corrections with broadcast ephemerides (matching IOD) to compute corrected positions and live error series." },
  { icon: RadioTower, title: "BKG/IGS SSR production use", body: "Validate the SSR pipeline against IGS products streams once BKG credentials are approved." },
];

export default function About() {
  return (
    <div data-testid="page-about">
      <PageHeader eyebrow="About NavAI" title="About & future scope"
        description="NavAI analyses historical GEO/MEO satellite clock and ephemeris error datasets with genuine ML models, and separately ingests live GNSS data over NTRIP with RTCM 3 / SSR decoding." />
      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="Implemented in this submission" testId="about-implemented">
          <ul className="space-y-2">
            {IMPLEMENTED.map((t) => <li key={t} className="flex gap-2 text-sm text-slate-300"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />{t}</li>)}
          </ul>
        </Panel>
        <Panel title="Architecture & methodology" testId="about-architecture">
          <div className="space-y-3 text-sm leading-relaxed text-slate-300">
            <p><b className="text-cyan-300">Frontend:</b> React + TypeScript, Tailwind CSS, Recharts. Every value is fetched from the backend API.</p>
            <p><b className="text-cyan-300">Backend:</b> Python FastAPI with Pandas, NumPy, scikit-learn, PyTorch, Joblib, pyrtcm and ReportLab. Data, models, forecasts, NTRIP sources and SSR records are stored per user in MongoDB.</p>
            <p><b className="text-cyan-300">Forecasting:</b> each target is predicted from the previous <i>k</i> observations, their mean/std, the time gap to the target and (optionally) hour of day. Forecasts are recursive at the dataset's median sampling interval.</p>
            <p><b className="text-cyan-300">Limitations:</b> datasets contain precomputed errors and no satellite IDs, so results describe each file as one series. Sampling is irregular; small datasets give small test sets, so metrics carry high uncertainty.</p>
          </div>
        </Panel>
      </div>
      <h2 className="mb-4 mt-10 flex items-center gap-2 font-display text-2xl font-bold uppercase text-slate-100"><Layers className="h-5 w-5 text-cyan-400" /> Future scope</h2>
      <p className="mb-4 text-sm text-slate-400">The following are <b className="text-amber-300">not implemented</b>. Live GNSS pages only show data actually received from a connected caster.</p>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" data-testid="future-scope">
        {FUTURE.map(({ icon: Icon, title, body }) => (
          <div key={title} className="rounded-lg border border-dashed border-[#2D4373] bg-[#0B132B] p-5" data-testid={`future-${title.split(" ")[0].toLowerCase()}`}>
            <div className="mb-3 flex items-center justify-between"><Icon className="h-5 w-5 text-slate-400" /><Pill tone="amber">future scope</Pill></div>
            <p className="font-display text-lg font-semibold text-slate-100">{title}</p>
            <p className="mt-1 text-sm text-slate-400">{body}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
