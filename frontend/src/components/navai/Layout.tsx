import React, { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { UserButton } from "@clerk/react";
import { BookOpen, Presentation, CheckCircle2, Clock, Compass, Cpu, FileText, GitCompare, LayoutDashboard, Menu, Orbit, Radio, RadioTower, Satellite, UploadCloud, X } from "lucide-react";
import { useData } from "@/context/DataContext";
import { healthUrl } from "@/lib/api";

export const NAV = [
  { to: "/", label: "Mission Overview", icon: LayoutDashboard, id: "overview", group: "Historical data" },
  { to: "/upload", label: "Dataset Upload", icon: UploadCloud, id: "upload", group: "Historical data" },
  { to: "/clock", label: "Clock Error Analysis", icon: Clock, id: "clock", group: "Historical data" },
  { to: "/ephemeris", label: "Ephemeris Error Analysis", icon: Orbit, id: "ephemeris", group: "Historical data" },
  { to: "/compare", label: "GEO vs MEO", icon: GitCompare, id: "compare", group: "Historical data" },
  { to: "/predictions", label: "ML Centre", icon: Cpu, id: "predictions", group: "Machine learning" },
  { to: "/evaluation", label: "Model Evaluation", icon: CheckCircle2, id: "evaluation", group: "Machine learning" },
  { to: "/ntrip", label: "NTRIP & Sourcetable", icon: RadioTower, id: "ntrip", group: "Live GNSS" },
  { to: "/gnss", label: "GNSS Live Monitor", icon: Radio, id: "gnss", group: "Live GNSS" },
  { to: "/reports", label: "Reports", icon: FileText, id: "reports", group: "Resources" },
  { to: "/learn", label: "Learning Guide", icon: BookOpen, id: "learn", group: "Resources" },
  { to: "/demo", label: "Faculty Demo Mode", icon: Presentation, id: "demo", group: "Resources" },
  { to: "/about", label: "About & Future Scope", icon: Compass, id: "about", group: "Resources" },
];

function BackendStatus() {
  const [state, setState] = useState<"checking" | "online" | "offline">("checking");
  useEffect(() => {
    const check = () => fetch(healthUrl).then((r) => setState(r.ok ? "online" : "offline")).catch(() => setState("offline"));
    check();
    const t = setInterval(check, 30000);
    return () => clearInterval(t);
  }, []);
  const tone = state === "online" ? "bg-emerald-400" : state === "offline" ? "bg-rose-500" : "bg-slate-500";
  return (
    <span className="flex items-center gap-2 font-data text-[11px] uppercase tracking-wider text-slate-400" data-testid="backend-status">
      <span className={`h-2 w-2 rounded-full ${tone}`} /> Python API {state}
    </span>
  );
}

function DatasetSelect() {
  const { datasets, selectedId, select } = useData();
  if (!datasets.length) return <span className="font-data text-xs text-slate-500" data-testid="header-no-dataset">No dataset loaded</span>;
  return (
    <select className="nv-input max-w-[260px] py-1.5 text-xs" value={selectedId || ""} onChange={(e) => select(e.target.value)} data-testid="header-dataset-select">
      {datasets.map((d) => (
        <option key={d.id} value={d.id}>[{d.meta.orbit_type}] {d.name}</option>
      ))}
    </select>
  );
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 px-5 py-6">
        <div className="flex h-10 w-10 items-center justify-center rounded-md border border-cyan-500/40 bg-cyan-500/10">
          <Satellite className="h-5 w-5 text-cyan-300" />
        </div>
        <div>
          <div className="font-display text-xl font-bold leading-none tracking-wide text-slate-100">NavAI</div>
          <div className="mt-1 font-data text-[10px] uppercase tracking-[0.2em] text-cyan-400/70">Satellite Intelligence</div>
        </div>
      </div>
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 nv-scroll">
        {NAV.map(({ to, label, icon: Icon, id, group }, i) => (
          <React.Fragment key={to}>
          {(i === 0 || NAV[i - 1].group !== group) && <p className="px-3 pb-1 pt-4 font-data text-[10px] uppercase tracking-[0.2em] text-slate-600">{group}</p>}
          <NavLink to={to} end={to === "/"} onClick={onNavigate} data-testid={`nav-item-${id}`}
            className={({ isActive }) => `flex items-center gap-3 rounded-r-md border-l-2 px-3 py-2.5 text-sm transition-colors ${isActive ? "border-cyan-400 bg-cyan-500/10 font-medium text-cyan-200" : "border-transparent text-slate-400 hover:bg-slate-800/40 hover:text-slate-200"}`}>
            <Icon className="h-4 w-4" /> {label}
          </NavLink>
          </React.Fragment>
        ))}
      </nav>
      <div className="m-4 rounded-md border border-[#1E2C4F] bg-[#0B132B] p-3 font-data text-[10px] uppercase leading-relaxed tracking-wider text-slate-500">
        Historical datasets and live NTRIP data are kept separate
      </div>
    </div>
  );
}

export default function Layout() {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const current = NAV.find((n) => (n.to === "/" ? location.pathname === "/" : location.pathname.startsWith(n.to)));
  return (
    <div className="flex min-h-screen bg-[#060A12]">
      <aside className="fixed inset-y-0 left-0 hidden w-64 border-r border-[#1E2C4F] bg-[#070E1F] lg:block"><Sidebar /></aside>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/60" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-64 border-r border-[#1E2C4F] bg-[#070E1F]">
            <button className="absolute right-3 top-3 text-slate-400" onClick={() => setOpen(false)} data-testid="mobile-nav-close"><X className="h-5 w-5" /></button>
            <Sidebar onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        <header className="sticky top-0 z-40 flex items-center justify-between gap-3 border-b border-[#1E2C4F] bg-[#070E1F]/90 px-4 py-3 backdrop-blur-md sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button className="text-slate-300 lg:hidden" onClick={() => setOpen(true)} data-testid="mobile-nav-open"><Menu className="h-5 w-5" /></button>
            <span className="hidden truncate font-data text-xs uppercase tracking-wider text-slate-500 sm:block">NavAI / <span className="text-slate-300">{current?.label}</span></span>
          </div>
          <div className="flex items-center gap-4">
            <span className="hidden md:block"><BackendStatus /></span>
            <DatasetSelect />
            <div data-testid="user-menu"><UserButton /></div>
          </div>
        </header>
        <main className="nv-grid-bg flex-1 px-4 py-8 sm:px-8 lg:px-10" data-testid="main-content">
          <div className="mx-auto max-w-[1400px] nv-page" key={location.pathname}><Outlet /></div>
        </main>
      </div>
    </div>
  );
}
