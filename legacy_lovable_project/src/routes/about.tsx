import { createFileRoute } from "@tanstack/react-router";
import { NavAILogo } from "@/components/navai/Logo";
import { PageHeader, Panel } from "@/components/navai/ui";

export const Route = createFileRoute("/about")({
  head: () => ({
    meta: [
      { title: "About NavAI – Satellite Intelligence" },
      { name: "description", content: "Objective, methodology and technologies behind NavAI." },
      { property: "og:title", content: "About NavAI" },
      { property: "og:description", content: "AI-based satellite clock and ephemeris error prediction project." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: About,
});

const STEPS = ["Upload satellite error datasets.", "Perform data preprocessing.", "Analyse historical clock and ephemeris errors.", "Extract time-dependent patterns.", "Train machine learning models.", "Predict future error build-up.", "Evaluate prediction performance."];
const TECH = ["Python", "Machine Learning", "Flask", "React", "TypeScript", "Time-Series Forecasting"];

function About() {
  return (
    <>
      <PageHeader title="About NavAI" />
      <Panel>
        <div className="flex flex-col items-center gap-6 md:flex-row">
          <NavAILogo size={120} className="drop-shadow-[0_0_30px_var(--glow)]" />
          <div>
            <h2 className="font-display text-3xl font-bold"><span className="text-gradient">NavAI</span></h2>
            <p className="text-sm uppercase tracking-[0.2em] text-primary">Satellite Intelligence & Error Prediction System</p>
            <p className="mt-3 max-w-2xl text-muted-foreground">To develop AI/ML-based models to predict time-varying patterns of the error build-up between uploaded and modelled values of both satellite clock and ephemeris parameters of navigation satellites.</p>
          </div>
        </div>
      </Panel>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel title="Analysis methodology">
          <ol className="space-y-3">
            {STEPS.map((s, i) => <li key={s} className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/15 font-mono text-xs text-primary">{i + 1}</span><span className="text-sm">{s}</span></li>)}
          </ol>
        </Panel>
        <Panel title="Technologies">
          <div className="flex flex-wrap gap-2">{TECH.map((t) => <span key={t} className="rounded-full border border-border bg-secondary px-3 py-1 text-sm">{t}</span>)}</div>
          <h3 className="mt-6 font-display text-sm font-semibold uppercase tracking-wider text-muted-foreground">System status</h3>
          <p className="mt-2 text-sm text-muted-foreground">Analysis and training run in a separate Python Flask service. Random Forest, LSTM and a PatchTST-style transformer train from uploaded historical errors; no pretrained checkpoints are supplied. Models are marked trained only after successful evaluation. Demo observations remain clearly labelled and cannot be used for model training. Production use requires the Python service to be hosted separately.</p>
        <p className="mt-3 text-sm text-muted-foreground">Uploaded datasets are not live satellite data. Precomputed errors cannot independently verify raw-versus-modelled differences. Irregular timestamps require an explicit modelling policy; held-out one-step metrics do not guarantee multi-step forecast accuracy.</p>
        </Panel>
      </div>
    </>
  );
}
