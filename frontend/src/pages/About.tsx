import React from "react";
import { Brain, CheckCircle2, Layers, Radio, RadioTower, Satellite, Timer, Waves } from "lucide-react";
import { PageHeader, Panel, Pill } from "@/components/navai/ui";

const IMPLEMENTED = [
  "CSV upload with column/unit detection, timestamp parsing (DD-MM / MM-DD auto-detection), missing, invalid, duplicate and irregular-interval checks",
  "Original files preserved byte-for-byte; analysis uses a separate processed copy",
  "Clock error statistics, rolling mean and linear trend",
  "X/Y/Z ephemeris error analysis and 3D position error √(X²+Y²+Z²) when all components share units",
  "Random Forest regression (scikit-learn) with lag, gap and hour-of-day features",
  "Chronological 70/15/15 split, validation-based hyper-parameter choice, persistence baseline",
  "MAE, RMSE, R² from held-out test predictions; honest better/worse verdict",
  "Joblib model persistence and forecasts from saved models without retraining",
  "CSV downloads and a PDF report",
];

const FUTURE = [
  { icon: RadioTower, title: "Live GNSS ingestion via NTRIP", body: "Connect to NTRIP casters to stream corrections and observations in real time." },
  { icon: Radio, title: "RTCM decoding", body: "Decode RTCM 3.x messages (MSM, ephemeris, SSR) into clock and orbit parameters." },
  { icon: Satellite, title: "IGS-SSR integration", body: "Apply IGS State Space Representation orbit and clock corrections per satellite." },
  { icon: Waves, title: "Live clock & ephemeris monitoring", body: "Per-satellite dashboards fed by live data instead of uploaded historical CSVs." },
  { icon: Timer, title: "Continuous real-time prediction", body: "Online retraining and rolling forecasts as new epochs arrive." },
  { icon: Brain, title: "LSTM & PatchTST deep-learning models", body: "Sequence models for longer horizons. Earlier prototype code existed but was not validated, so it is not part of this release." },
];

export default function About() {
  return (
    <div data-testid="page-about">
      <PageHeader eyebrow="About NavAI" title="About & future scope"
        description="NavAI is an offline, historical-data application for analysing precomputed GNSS satellite clock and ephemeris errors and forecasting them with Random Forest regression." />
      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="Implemented in this submission" testId="about-implemented">
          <ul className="space-y-2">
            {IMPLEMENTED.map((t) => <li key={t} className="flex gap-2 text-sm text-slate-300"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />{t}</li>)}
          </ul>
        </Panel>
        <Panel title="Architecture & methodology" testId="about-architecture">
          <div className="space-y-3 text-sm leading-relaxed text-slate-300">
            <p><b className="text-cyan-300">Frontend:</b> React + TypeScript, Tailwind CSS, Recharts. Every value is fetched from the backend API.</p>
            <p><b className="text-cyan-300">Backend:</b> Python FastAPI with Pandas, NumPy, scikit-learn, Joblib and ReportLab. Data, models and forecasts are stored per user in MongoDB.</p>
            <p><b className="text-cyan-300">Forecasting:</b> each target is predicted from the previous <i>k</i> observations, their mean/std, the time gap to the target and (optionally) hour of day. Forecasts are recursive at the dataset's median sampling interval.</p>
            <p><b className="text-cyan-300">Limitations:</b> datasets contain precomputed errors and no satellite IDs, so results describe each file as one series. Sampling is irregular; small datasets give small test sets, so metrics carry high uncertainty.</p>
          </div>
        </Panel>
      </div>
      <h2 className="mb-4 mt-10 flex items-center gap-2 font-display text-2xl font-bold uppercase text-slate-100"><Layers className="h-5 w-5 text-cyan-400" /> Future scope</h2>
      <p className="mb-4 text-sm text-slate-400">The following are <b className="text-amber-300">not implemented</b>. No live satellite status or live data is shown anywhere in NavAI.</p>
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
