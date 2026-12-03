import React, { useMemo, useState } from "react";
import { BookOpen, Search } from "lucide-react";
import { PageHeader, Panel, Pill, btn } from "@/components/navai/ui";
import { FlowDiagram, OrbitDiagram, RtcmFrameDiagram, XYZDiagram } from "@/components/navai/Diagrams";
import { IntroTour } from "@/components/navai/IntroTour";
import { CHAPTERS, GLOSSARY } from "@/lib/learnContent";

function Term({ name }: { name: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-block">
      <button className="rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 font-data text-[11px] text-cyan-300 transition-colors hover:bg-cyan-500/20"
        onClick={() => setOpen((o) => !o)} onBlur={() => setOpen(false)} data-testid={`explain-term-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}>
        Explain: {name}
      </button>
      {open && <span className="absolute left-0 top-7 z-20 w-64 rounded-md border border-[#1E2C4F] bg-[#0B132B] p-3 text-xs leading-relaxed text-slate-300 shadow-xl" role="tooltip">{GLOSSARY[name]}</span>}
    </span>
  );
}

const DIAGRAMS: Record<string, React.ReactNode> = {
  orbit: <OrbitDiagram size={200} />,
  xyz: <XYZDiagram />,
  ntrip: <FlowDiagram steps={["Base station / IGS analysis centre", "NTRIP caster", "NavAI backend client", "RTCM decoder", "Monitor"]} />,
  rtcm: <RtcmFrameDiagram />,
  ml: <FlowDiagram steps={["Lag window (k values)", "RF / LSTM / PatchTST", "Next value", "Compare with persistence"]} />,
  workflow: <FlowDiagram steps={["Upload CSV", "Validate & clean copy", "Clock / ephemeris analysis", "Train models", "Evaluate vs baseline", "Forecast", "Reports"]} />,
};

export default function Learn() {
  const [q, setQ] = useState("");
  const [technical, setTechnical] = useState<Record<string, boolean>>({});
  const [tour, setTour] = useState(false);
  const query = q.trim().toLowerCase();
  const chapters = useMemo(() => CHAPTERS.filter((c) => !query || [c.title, ...c.simple, ...c.technical, c.example].join(" ").toLowerCase().includes(query)), [query]);
  const glossary = Object.entries(GLOSSARY).filter(([k, v]) => !query || `${k} ${v}`.toLowerCase().includes(query));

  return (
    <div data-testid="page-learn">
      <PageHeader eyebrow="Learning Guide" title="GNSS & NavAI explained"
        description="Beginner-friendly explanations with optional technical detail. Search any term, or take the interactive introduction."
        actions={<button className={btn.primary} onClick={() => setTour(true)} data-testid="learn-start-tour"><BookOpen className="h-4 w-4" /> Interactive introduction</button>} />
      <div className="relative mb-6 max-w-xl">
        <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
        <input className="nv-input w-full pl-9" placeholder="Search: SSR, RMSE, mountpoint, GEO…" value={q} onChange={(e) => setQ(e.target.value)} data-testid="learn-search" />
      </div>
      <div className="grid gap-6 xl:grid-cols-[220px_1fr]">
        <nav className="hidden space-y-1 xl:block" aria-label="Chapters">
          {CHAPTERS.map((c) => <a key={c.id} href={`#ch-${c.id}`} className="block rounded px-2 py-1 text-xs text-slate-400 transition-colors hover:bg-slate-800/50 hover:text-cyan-300">{c.title}</a>)}
        </nav>
        <div className="space-y-5">
          {!chapters.length && <p className="text-sm text-slate-500" data-testid="learn-no-results">No chapter matches “{q}”.</p>}
          {chapters.map((c) => (
            <Panel key={c.id} testId={`chapter-${c.id}`}>
              <div id={`ch-${c.id}`} className="scroll-mt-24">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-xl font-semibold text-slate-100">{c.title}</h2>
                  <button className={btn.ghost} onClick={() => setTechnical((t) => ({ ...t, [c.id]: !t[c.id] }))} data-testid={`chapter-toggle-${c.id}`}>
                    {technical[c.id] ? "Show simple explanation" : "Show technical explanation"}
                  </button>
                </div>
                <div className="grid gap-5 lg:grid-cols-[1fr_auto]">
                  <div className="space-y-2 text-sm leading-relaxed text-slate-300">
                    <Pill tone={technical[c.id] ? "cyan" : "green"}>{technical[c.id] ? "technical" : "simple"}</Pill>
                    {(technical[c.id] ? c.technical : c.simple).map((p) => <p key={p}>{p}</p>)}
                    <p className="rounded-md border-l-2 border-amber-400 bg-amber-500/5 px-3 py-2 text-xs text-amber-100"><b>Example:</b> {c.example}</p>
                    {c.terms && <div className="flex flex-wrap gap-2 pt-1">{c.terms.map((t) => <Term key={t} name={t} />)}</div>}
                  </div>
                  {c.diagram && <div className="flex max-w-md items-center justify-center">{DIAGRAMS[c.diagram]}</div>}
                </div>
              </div>
            </Panel>
          ))}
          <Panel title="Glossary" testId="glossary">
            <dl className="grid gap-3 md:grid-cols-2">
              {glossary.map(([k, v]) => (
                <div key={k} className="rounded-md border border-[#1E2C4F] bg-[#0B132B] p-3" data-testid={`glossary-${k.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}>
                  <dt className="font-data text-xs text-cyan-300">{k}</dt><dd className="mt-1 text-xs leading-relaxed text-slate-400">{v}</dd>
                </div>
              ))}
            </dl>
          </Panel>
        </div>
      </div>
      <IntroTour open={tour} onClose={() => setTour(false)} />
    </div>
  );
}
