import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { Activity, AlertTriangle, BrainCircuit, Clock, Info, LayoutDashboard, Menu, Orbit, PanelLeftClose, PanelLeftOpen, Upload, X } from "lucide-react";
import { NavAILogo } from "./Logo";
import { useNavAI } from "@/lib/navai-store";
import { cn } from "@/lib/utils";
import { ServiceStatus } from './ServiceStatus';

const NAV = [
  { to: "/", label: "Mission Overview", icon: LayoutDashboard },
  { to: "/upload", label: "Upload Dataset", icon: Upload },
  { to: "/clock", label: "Clock Error Analysis", icon: Clock },
  { to: "/ephemeris", label: "Ephemeris Error Analysis", icon: Orbit },
  { to: "/predictions", label: "AI Predictions", icon: BrainCircuit },
  { to: "/alerts", label: "Alerts & Monitoring", icon: AlertTriangle },
  { to: "/about", label: "About NavAI", icon: Info },
] as const;

function Brand({ compact }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <NavAILogo size={38} className="shrink-0 drop-shadow-[0_0_12px_var(--glow)]" />
      {!compact && (
        <div className="leading-tight">
          <div className="font-display text-lg font-bold tracking-tight text-foreground">NavAI</div>
          <div className="text-[11px] uppercase tracking-[0.18em] text-primary">Satellite Intelligence</div>
        </div>
      )}
    </div>
  );
}

function NavList({ compact, onNav }: { compact?: boolean; onNav?: () => void }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  return (
    <nav className="flex flex-col gap-1">
      {NAV.map(({ to, label, icon: Icon }) => {
        const active = to === "/" ? path === "/" : path.startsWith(to);
        return (
          <Link key={to} to={to} onClick={onNav} title={label}
            className={cn("group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-all",
              active ? "bg-primary/10 text-primary shadow-[inset_2px_0_0_var(--primary)]" : "text-muted-foreground hover:bg-secondary hover:text-foreground",
              compact && "justify-center px-0")}>
            <Icon className="h-4 w-4 shrink-0" />
            {!compact && <span>{label}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(false);
  const { isDemo, dataset } = useNavAI();
  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="pointer-events-none fixed inset-0 bg-starfield" />
      <aside className={cn("fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-border bg-sidebar/80 p-4 backdrop-blur-xl transition-all md:flex", collapsed ? "w-20" : "w-64")}>
        <div className={cn("mb-8 flex items-center", collapsed ? "justify-center" : "justify-between")}><Brand compact={collapsed} /></div>
        <NavList compact={collapsed} />
        <button onClick={() => setCollapsed(!collapsed)} className="mt-auto flex items-center justify-center gap-2 rounded-lg border border-border py-2 text-xs text-muted-foreground transition hover:text-foreground">
          {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <><PanelLeftClose className="h-4 w-4" /> Collapse</>}
        </button>
      </aside>
      {mobile && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-background/70 backdrop-blur" onClick={() => setMobile(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 border-r border-border bg-sidebar p-4">
            <div className="mb-8 flex items-center justify-between"><Brand /><button onClick={() => setMobile(false)} aria-label="Close menu"><X className="h-5 w-5" /></button></div>
            <NavList onNav={() => setMobile(false)} />
          </aside>
        </div>
      )}
      <div className={cn("relative transition-all", collapsed ? "md:pl-20" : "md:pl-64")}>
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-border bg-background/70 px-4 py-3 backdrop-blur-xl md:px-8">
          <button className="md:hidden" onClick={() => setMobile(true)} aria-label="Open menu"><Menu className="h-5 w-5" /></button>
          <div className="md:hidden"><NavAILogo size={28} /></div>
          <div className="min-w-0 flex-1">
            <div className="truncate font-display text-sm font-semibold md:text-base">
              <span className="text-gradient">NavAI</span> <span className="text-muted-foreground">– Satellite Clock &amp; Ephemeris Error Prediction</span>
            </div>
          </div>
          <div className={cn("hidden items-center gap-2 rounded-full border px-3 py-1 text-xs sm:flex", isDemo ? "border-warning/40 text-warning" : "border-success/40 text-success")}>
            <Activity className="h-3 w-3" /> {isDemo ? "Demo data" : dataset ? `Dataset: ${dataset.name}` : 'No dataset'}
          </div>
        </header>
        <main className="relative mx-auto max-w-7xl p-4 md:p-8"><ServiceStatus />{children}</main>
      </div>
    </div>
  );
}

export function LoadingScreen() {
  const [show, setShow] = useState(true);
  useEffect(() => { const t = setTimeout(() => setShow(false), 1100); return () => clearTimeout(t); }, []);
  if (!show) return null;
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-background animate-out fade-out fill-mode-forwards delay-900 duration-200">
      <NavAILogo size={84} className="animate-pulse drop-shadow-[0_0_30px_var(--glow)]" />
      <div className="font-display text-2xl font-bold">NavAI</div>
      <div className="text-xs uppercase tracking-[0.25em] text-primary">Satellite Intelligence</div>
    </div>
  );
}
