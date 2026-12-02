import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, BrainCircuit, Clock, Orbit, Satellite } from "lucide-react";
import { useNavAI } from "@/lib/navai-store";
import { detectAlerts, fmt, stats, withOrbit } from "@/lib/navai-data";
import { axis, chartTooltip, DataBadge, DemoBadge, PageHeader, Panel, StatCard } from "@/components/navai/ui";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Mission Overview – NavAI Satellite Error Prediction" },
      { name: "description", content: "Mission overview of satellite clock and ephemeris errors, alerts and prediction activity." },
      { property: "og:title", content: "Mission Overview – NavAI" },
      { property: "og:description", content: "Satellite clock and ephemeris uploaded-dataset analysis dashboard." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Overview,
});

function Overview() {
  const { rows, isDemo, thresholds, dataset, models, predictions, connection, busy, unit } = useNavAI();
  const data = useMemo(() => withOrbit(rows), [rows]);
  const clock = stats(rows.map((r) => r.clock));
  const orbit = stats(data.map((r) => r.orbit));
  const alerts = useMemo(() => detectAlerts(rows, thresholds, dataset?.id), [rows, thresholds, dataset]);
  const dist = useMemo(() => {
    const values = rows.map(r => r.clock).filter((v): v is number => typeof v === 'number');
    if (!values.length) return [];
    const min = Math.min(...values), max = Math.max(...values), step = (max - min || 1) / 8;
    return Array.from({ length: 8 }, (_, i) => ({ bin: `${fmt(min + i * step, 1)}–${fmt(min + (i+1)*step, 1)}`, count: values.filter(v=>v>=min+i*step&&(i===7||v<min+(i+1)*step)).length }));
  }, [rows]);

  return (
    <>
      <PageHeader title="Mission Overview" subtitle="Satellite clock and ephemeris error build-up from uploaded datasets." right={<DataBadge isDemo={isDemo} />} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <StatCard label="Identified Satellites" value={dataset?.satellite_count ?? "—"} icon={Satellite} hint="Only IDs supplied in the CSV" />
        <StatCard label="Avg Clock Error" value={fmt(clock.avg)} unit={unit("clock")} icon={Clock} />
        <StatCard label="Avg Ephemeris Error" value={fmt(orbit.avg)} unit={unit("orbit")} icon={Orbit} tone="accent" hint="3D orbit error" />
        <StatCard label="Prediction Status" value={busy === "Training model" ? "Training" : models.length ? "Trained" : "Not trained"} icon={BrainCircuit} tone="warning" hint={`${models.length} saved models`} />
        <StatCard label="High-Error Alerts" value={alerts.length} icon={AlertTriangle} tone="destructive" hint={`${alerts.filter((a) => a.severity === "critical").length} critical`} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel title={`Satellite clock error trend (${unit("clock")})`}>
          <ResponsiveContainer width="100%" height={240}>
            <AreaChart data={data}>
              <defs><linearGradient id="gc" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--chart-1)" stopOpacity={0.4} /><stop offset="1" stopColor="var(--chart-1)" stopOpacity={0} /></linearGradient></defs>
              <CartesianGrid stroke="var(--border)" vertical={false} />
              <XAxis dataKey="date" {...axis} minTickGap={40} /><YAxis {...axis} width={36} />
              <Tooltip {...chartTooltip} />
              <Area dataKey="clock" name="Clock error" stroke="var(--chart-1)" fill="url(#gc)" strokeWidth={2} />
            </AreaChart>
          </ResponsiveContainer>
        </Panel>
        <Panel title={`3D orbit error trend (${unit("orbit")})`}>
          <ResponsiveContainer width="100%" height={240}>
            <LineChart data={data}>
              <CartesianGrid stroke="var(--border)" vertical={false} />
              <XAxis dataKey="date" {...axis} minTickGap={40} /><YAxis {...axis} width={36} />
              <Tooltip {...chartTooltip} formatter={(v: number) => v.toFixed(3)} />
              <Line dataKey="orbit" name="3D orbit error" stroke="var(--chart-2)" dot={false} strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>
        </Panel>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Panel title="Clock error distribution">
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={dist}><XAxis dataKey="bin" {...axis} /><YAxis {...axis} width={28} /><Tooltip {...chartTooltip} cursor={{ fill: "var(--secondary)" }} /><Bar dataKey="count" fill="var(--chart-3)" radius={[4, 4, 0, 0]} /></BarChart>
          </ResponsiveContainer>
        </Panel>
        <Panel title="Recent alerts" right={<Link to="/alerts" className="text-xs text-primary hover:underline">View all</Link>}>
          <ul className="space-y-2">
            {alerts.slice(0, 5).map((a) => (
              <li key={a.id} className="flex items-center justify-between rounded-lg bg-secondary/60 px-3 py-2 text-sm">
                <span className="flex items-center gap-2"><span className={a.severity === "critical" ? "h-2 w-2 rounded-full bg-destructive" : "h-2 w-2 rounded-full bg-warning"} />{a.category}</span>
                <span className="font-mono text-xs text-muted-foreground">{a.date} · {fmt(a.value, 2)} {unit(a.parameter)}</span>
              </li>
            ))}
            {!alerts.length && <li className="text-sm text-muted-foreground">No alerts above thresholds.</li>}
          </ul>
        </Panel>
        <Panel title="System monitoring">
          <ul className="space-y-3 text-sm">
            {[
              ["Data ingestion", isDemo ? "DEMO dataset loaded" : dataset ? "Uploaded dataset active" : "No dataset", "success"],
              ["Preprocessing", busy === "Analyzing dataset" ? "Processing" : rows.length ? "Complete" : "Pending", "success"],
              ["Prediction engine", models.length ? `${models.length} trained models` : "Not trained", "warning"],
              ["Flask ML API", connection, connection === "online" ? "success" : "muted"],
            ].map(([k, v, t]) => (
              <li key={k} className="flex items-center justify-between">
                <span className="text-muted-foreground">{k}</span>
                <span className={t === "success" ? "text-success" : t === "warning" ? "text-warning" : "text-muted-foreground"}>{v}</span>
              </li>
            ))}
          </ul>
          <div className="mt-4 border-t border-border pt-3">
            <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">Recent prediction activity {isDemo && <DemoBadge>DEMO</DemoBadge>}</div>
            <ul className="space-y-1 font-mono text-xs text-muted-foreground">
              {predictions.slice(-3).map(p => <li key={p.model_id}>{p.model} · {p.horizon} observations · {p.parameter}</li>)}
              {!predictions.length && <li>No saved predictions.</li>}
            </ul>
          </div>
        </Panel>
      </div>
      <p className="mt-4 text-xs text-muted-foreground">Latest 3D orbit error: <span className="font-mono">{fmt(data.at(-1)?.orbit)} {unit("orbit")}</span></p>
    </>
  );
}
