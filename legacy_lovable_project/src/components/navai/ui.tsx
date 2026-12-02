import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export function PageHeader({ title, subtitle, right }: { title: string; subtitle?: string; right?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight md:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {right}
    </div>
  );
}

export function Panel({ title, children, className, right }: { title?: ReactNode; children: ReactNode; className?: string; right?: ReactNode }) {
  return (
    <section className={cn("glass rounded-xl p-5", className)}>
      {(title || right) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-muted-foreground">{title}</h2>}
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function StatCard({ label, value, unit, icon: Icon, tone = "primary", hint }: { label: string; value: ReactNode; unit?: string; icon: LucideIcon; tone?: "primary" | "accent" | "warning" | "destructive" | "success"; hint?: string }) {
  const tones = { primary: "text-primary bg-primary/10", accent: "text-accent bg-accent/10", warning: "text-warning bg-warning/10", destructive: "text-destructive bg-destructive/10", success: "text-success bg-success/10" };
  return (
    <div className="glass group rounded-xl p-5 transition hover:-translate-y-0.5 hover:border-primary/40">
      <div className="flex items-start justify-between">
        <span className="text-xs uppercase tracking-wider text-muted-foreground">{label}</span>
        <span className={cn("rounded-lg p-2", tones[tone])}><Icon className="h-4 w-4" /></span>
      </div>
      <div className="mt-3 font-mono text-2xl font-semibold">{value}{unit && <span className="ml-1 text-sm text-muted-foreground">{unit}</span>}</div>
      {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

export function DemoBadge({ children = "Demo data" }: { children?: ReactNode }) {
  return <span className="inline-flex items-center rounded-full border border-warning/40 bg-warning/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-warning">{children}</span>;
}

export function DataBadge({ isDemo }: { isDemo: boolean }) {
  return isDemo ? <DemoBadge /> : <span className="inline-flex items-center rounded-full border border-success/40 bg-success/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-success">Uploaded data</span>;
}

export const chartTooltip = {
  contentStyle: { background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12, color: "var(--foreground)" },
  labelStyle: { color: "var(--muted-foreground)" },
};
export const axis = { stroke: "var(--muted-foreground)", fontSize: 11, tickLine: false, axisLine: false } as const;
