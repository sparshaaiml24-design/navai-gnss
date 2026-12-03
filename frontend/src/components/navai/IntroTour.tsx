import React, { useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { X } from "lucide-react";
import { OrbitDiagram } from "@/components/navai/Diagrams";
import { btn } from "@/components/navai/ui";

const STEPS = [
  { title: "What problem does NavAI solve?", body: "Satellites broadcast where they are and what time it is, but both contain small errors. NavAI analyses historical clock and ephemeris (orbit) errors for GEO and MEO satellites and tries to forecast them." },
  { title: "Why do satellite errors matter?", body: "Signals travel at ~300 000 km/s: 1 ns of clock error ≈ 30 cm of range error. Orbit errors shift the computed position too. Understanding and predicting them improves positioning accuracy." },
  { title: "How does machine learning help?", body: "Random Forest, LSTM and PatchTST learn patterns from past observations (lags) to predict the next one. Every model is compared with a simple persistence baseline, so you can see honestly whether ML helps." },
  { title: "How do I use the app?", body: "1 · Upload a GEO or MEO CSV. 2 · Explore Clock and Ephemeris analysis. 3 · Train a model in the ML Centre. 4 · Check Model Evaluation. 5 · Optionally connect to an NTRIP caster on the Live GNSS pages. 6 · Download reports.", link: { to: "/upload", label: "Go to Dataset Upload" } },
  { title: "How do I read the results?", body: "Lower MAE/RMSE is better. R² near 1 is good, 0 means no better than the average, negative means worse. If a model is worse than the persistence baseline, NavAI says so. Forecasts are model-generated, never live measurements.", link: { to: "/learn", label: "Open the Learning Guide" } },
];

export function IntroTour({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [i, setI] = useState(0);
  const reduce = useReducedMotion();
  if (!open) return null;
  const step = STEPS[i];
  const close = () => { setI(0); onClose(); };
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" data-testid="intro-tour">
      <div className="relative w-full max-w-2xl rounded-xl border border-[#1E2C4F] bg-[#0B132B] p-6 shadow-2xl">
        <button className="absolute right-4 top-4 text-slate-400 hover:text-white" onClick={close} data-testid="intro-close"><X className="h-5 w-5" /></button>
        <div className="grid items-center gap-6 sm:grid-cols-[200px_1fr]">
          <div className="hidden justify-center sm:flex"><OrbitDiagram size={190} /></div>
          <AnimatePresence mode="wait">
            <motion.div key={i} initial={reduce ? false : { opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={reduce ? undefined : { opacity: 0, x: -24 }} transition={{ duration: 0.25 }}>
              <p className="font-data text-[11px] uppercase tracking-[0.2em] text-cyan-400">Step {i + 1} of {STEPS.length}</p>
              <h2 className="mt-2 font-display text-2xl font-bold text-slate-100" data-testid="intro-step-title">{step.title}</h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-300">{step.body}</p>
              {step.link && <Link to={step.link.to} onClick={close} className="mt-3 inline-block text-sm text-cyan-300 underline" data-testid="intro-step-link">{step.link.label}</Link>}
            </motion.div>
          </AnimatePresence>
        </div>
        <div className="mt-6 flex items-center justify-between">
          <div className="flex gap-1.5">{STEPS.map((_, k) => <span key={k} className={`h-1.5 w-6 rounded-full transition-colors ${k === i ? "bg-cyan-400" : "bg-slate-700"}`} />)}</div>
          <div className="flex gap-2">
            <button className={btn.ghost} disabled={i === 0} onClick={() => setI(i - 1)} data-testid="intro-prev">Back</button>
            {i < STEPS.length - 1 ? <button className={btn.primary} onClick={() => setI(i + 1)} data-testid="intro-next">Next</button>
              : <button className={btn.primary} onClick={close} data-testid="intro-finish">Finish</button>}
          </div>
        </div>
      </div>
    </div>
  );
}
