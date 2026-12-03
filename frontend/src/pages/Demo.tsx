import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Circle, Clock3, FileDown, Mic, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useApi } from "@/lib/api";
import { ErrorNote, PageHeader, Panel, Pill, btn } from "@/components/navai/ui";

type Step = { id: string; minutes: number; title: string; to: string; action: string; say: string; done: (s: any) => boolean | null; check: string };

const STEPS: Step[] = [
  { id: "intro", minutes: 0.5, title: "Introduce the problem", to: "/", action: "Open Mission Overview and click “New to NavAI? Start Here”.",
    say: "Satellites broadcast their position and time with small errors. NavAI analyses historical clock and orbit errors and tests whether ML can forecast them — honestly, against a simple baseline.", done: () => null, check: "Presenter step" },
  { id: "upload", minutes: 1, title: "Upload GEO and MEO datasets", to: "/upload", action: "Upload DATA_GEO_Train.csv as GEO and DATA_MEO_Train2.csv as MEO. Point at the validation summary (duplicates removed, re-read timestamps, intervals).",
    say: "The original file is stored unchanged. A cleaned copy is created: day/month order is detected, duplicates removed, and every warning is shown.", done: (s) => s.geo > 0 && s.meo > 0, check: "≥1 GEO and ≥1 MEO dataset" },
  { id: "analysis", minutes: 1, title: "Clock & ephemeris analysis", to: "/ephemeris", action: "Show the X/Y/Z toggle and the 3D error chart, then Clock Error Analysis and GEO vs MEO.",
    say: "3D error is √(X²+Y²+Z²), computed only because all three components exist in metres. These are precomputed errors from the CSV — we do not recompute them from raw signals.", done: (s) => s.geo > 0 || s.meo > 0, check: "a dataset exists" },
  { id: "train", minutes: 1.5, title: "Train RF, LSTM and PatchTST", to: "/predictions", action: "Select the GEO dataset, parameter clock, then “Train all models (fair comparison)”.",
    say: "All three models are trained here on the backend. The last 15% of observations is a test block that no model sees during training; scaling uses training data only.", done: (s) => s.models.random_forest > 0 && s.models.lstm > 0 && s.models.patchtst > 0, check: "one model of each type" },
  { id: "evaluate", minutes: 1, title: "Evaluate honestly", to: "/evaluation", action: "Show the model-wise comparison with the green “Fair comparison” note, the actual-vs-predicted chart and R².",
    say: "Every model is compared with persistence — repeating the last value. If a model is worse, NavAI says so; negative R² means worse than predicting the mean.", done: (s) => s.fair_comparison_ready, check: "3 model types on one test block" },
  { id: "forecast", minutes: 0.5, title: "Forecast from the saved model", to: "/predictions", action: "Click “Generate forecast”.",
    say: "The saved Joblib model is loaded without retraining. Forecast steps follow the dataset's median sampling interval and are labelled model-generated.", done: (s) => s.predictions > 0, check: "≥1 forecast" },
  { id: "ntrip", minutes: 1, title: "Browse a caster sourcetable", to: "/ntrip", action: "Fetch the BKG IGS Products sourcetable (SSR tags), then RTK2go; filter, click Use on a public mountpoint, enter your e-mail, save.",
    say: "The sourcetable lists what each caster advertises. BKG streams with SSR need credentials; RTK2go streams are public base-station observations.", done: (s) => s.sources_with_mountpoint > 0, check: "a source with mountpoint" },
  { id: "live", minutes: 1.5, title: "Live RTCM decoding", to: "/gnss", action: "Connect. Show bytes, valid frames, 0 CRC failures, decoded message types, satellites seen. Then disconnect.",
    say: "Every frame is CRC-checked before decoding. SSR shows “none” because this stream contains no SSR messages — NavAI never fabricates corrections.", done: (s) => s.gnss_frames_valid > 0 || s.gnss_sessions > 0, check: "a live session received valid frames" },
  { id: "reports", minutes: 0.5, title: "Reports & future scope", to: "/reports", action: "Download the consolidated PDF, then open About & Future Scope.",
    say: "Continuous real-time prediction, online retraining and applying SSR to broadcast orbits are the next steps.", done: () => null, check: "Presenter step" },
];

export default function Demo() {
  const api = useApi();
  const [s, setS] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState(true);
  const load = useCallback(() => api.get("/demo/status").then(setS).catch((e) => setError(e.message)), [api]);
  useEffect(() => { load(); const t = setInterval(load, 8000); return () => clearInterval(t); }, [load]);
  const total = STEPS.reduce((a, b) => a + b.minutes, 0);
  const verified = s ? STEPS.filter((st) => st.done(s) === true).length : 0;
  const checkable = STEPS.filter((st) => st.check !== "Presenter step").length;

  return (
    <div data-testid="page-demo">
      <PageHeader eyebrow="Faculty Demo Mode" title={`${total}-minute guided demo`}
        description="A presenter script from upload to live decoding. Ticks come from real backend state (your datasets, models, sources and sessions), not from clicking the steps."
        actions={<>
          <button className={btn.ghost} onClick={() => setNotes((n) => !n)} data-testid="demo-toggle-notes"><Mic className="h-3 w-3" /> {notes ? "Hide" : "Show"} speaker notes</button>
          <button className={btn.primary} onClick={() => api.download("/reports/demo-handout.pdf", "navai_demo_handout.pdf").then(() => toast.success("Handout downloaded")).catch((e) => toast.error(e.message))} data-testid="demo-handout-btn"><FileDown className="h-4 w-4" /> Examiner handout (PDF)</button>
          <button className={btn.ghost} onClick={load} data-testid="demo-refresh"><RefreshCw className="h-3 w-3" /> Refresh</button>
        </>} />
      <ErrorNote message={error} />
      <div className="mb-6 flex flex-wrap gap-2"><Pill tone={verified === checkable ? "green" : "cyan"} testId="demo-progress">{verified}/{checkable} verifiable steps complete</Pill>
        {s && <Pill>GNSS: {s.gnss_status}</Pill>}</div>
      <ol className="space-y-4">
        {STEPS.map((st, i) => {
          const done = s ? st.done(s) : null;
          return (
            <li key={st.id} data-testid={`demo-step-${st.id}`}>
              <Panel>
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex gap-3">
                    {done === true ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" data-testid={`demo-step-${st.id}-done`} /> : <Circle className="mt-0.5 h-5 w-5 shrink-0 text-slate-600" />}
                    <div>
                      <p className="font-display text-lg font-semibold text-slate-100">{i + 1}. {st.title}</p>
                      <p className="mt-1 text-sm text-slate-300">{st.action}</p>
                      {notes && <p className="mt-2 rounded-md border-l-2 border-cyan-400 bg-cyan-500/5 px-3 py-2 text-xs italic leading-relaxed text-cyan-100" data-testid={`demo-say-${st.id}`}>“{st.say}”</p>}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-2">
                    <span className="flex items-center gap-1 font-data text-xs text-slate-400"><Clock3 className="h-3 w-3" /> {st.minutes} min</span>
                    <Pill tone={done === true ? "green" : done === null ? "slate" : "amber"}>{done === null ? "presenter step" : done ? "verified" : `needs: ${st.check}`}</Pill>
                    <Link to={st.to} className={btn.secondary} data-testid={`demo-go-${st.id}`}>Open</Link>
                  </div>
                </div>
              </Panel>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
