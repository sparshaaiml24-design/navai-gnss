import React, { useState } from "react";
import { toast } from "sonner";
import { Download } from "lucide-react";
import { useApi } from "@/lib/api";
import { useData } from "@/context/DataContext";
import { useAnalysis } from "@/hooks/useAnalysis";
import { ErrorNote, Kpi, Loading, NoDataset, PageHeader, Panel, Pill, StatsTable, Warnings, btn } from "@/components/navai/ui";
import { TimeChart } from "@/components/navai/charts";
import { COLORS, LABELS, SHORT, dt, num } from "@/lib/format";

export default function EphemerisPage() {
  const api = useApi();
  const { selected, loading: dsLoading } = useData();
  const { data, error, loading } = useAnalysis(selected?.id || null, "ephemeris");
  const [view, setView] = useState("all");
  if (dsLoading) return <Loading />;
  if (!selected) return <><PageHeader eyebrow="Ephemeris Error Analysis" title="Orbit / ephemeris error" /><NoDataset /></>;
  const params: string[] = data?.parameters || [];
  const axes = params.filter((p) => p !== "orbit");
  const unit = data?.units?.[axes[0]];
  const shown = view === "all" ? axes : [view];

  return (
    <div data-testid="page-ephemeris-error">
      <PageHeader eyebrow="Ephemeris Error Analysis" title="Orbit / ephemeris error"
        description="X, Y and Z are precomputed error components taken directly from the uploaded CSV. The 3D position error is computed only when all three exist with matching units."
        actions={<button className={btn.secondary} disabled={!params.length} onClick={() => api.download(`/reports/${selected.id}/ephemeris.csv`, "ephemeris.csv").then(() => toast.success("Ephemeris analysis downloaded")).catch((e) => toast.error(e.message))} data-testid="ephemeris-download-btn"><Download className="h-4 w-4" /> Download CSV</button>} />
      <ErrorNote message={error} />
      {loading && <Loading />}
      {data && !params.length && <Panel><p className="text-sm text-slate-400">No X/Y/Z error columns in this dataset.</p></Panel>}
      {data && params.length > 0 && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone="cyan">{data.orbit_type}</Pill>
            {params.map((p) => <Pill key={p}>{SHORT[p]}: {data.units[p] || "unknown"}</Pill>)}
            {data.unavailable.length > 0 && <Pill tone="amber">unavailable: {data.unavailable.join(", ")}</Pill>}
            {!selected.meta.has_satellite_ids && <Pill tone="slate">single series · no satellite IDs</Pill>}
          </div>
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            {params.map((p) => (
              <Kpi key={p} label={`${SHORT[p]} mean (σ)`} value={num(data.statistics[p].mean)} sub={`σ ${num(data.statistics[p].std)} · max ${num(data.statistics[p].max)} ${data.units[p] || ""}`}
                tone={p === "orbit" ? "red" : "cyan"} testId={`ephemeris-kpi-${p}`} />
            ))}
          </div>
          <Panel title="Axis errors vs time" testId="ephemeris-axis-panel"
            actions={
              <div className="flex rounded-md border border-[#1E2C4F] bg-[#091024] p-1">
                {["all", ...axes].map((v) => (
                  <button key={v} onClick={() => setView(v)} data-testid={`ephemeris-view-${v}`}
                    className={`rounded px-3 py-1 font-data text-xs transition-colors ${view === v ? "bg-cyan-500/20 text-cyan-200" : "text-slate-400 hover:text-slate-200"}`}>{v === "all" ? "X·Y·Z" : SHORT[v]}</button>
                ))}
              </div>
            }>
            <TimeChart data={data.rows} unit={unit} brush testId="ephemeris-axis-chart"
              lines={shown.flatMap((p) => [{ key: p, name: LABELS[p], color: COLORS[p] }, ...(view !== "all" ? [{ key: `${p}_rolling`, name: "Rolling mean (5)", color: "#F59E0B", width: 1.2 }] : [])])} />
          </Panel>
          {params.includes("orbit") && (
            <Panel title="3D position error" subtitle={`3D Position Error = ${data.formula} · unit: ${data.units.orbit}`} testId="ephemeris-3d-panel">
              <TimeChart data={data.rows} unit={data.units.orbit} brush testId="ephemeris-3d-chart"
                lines={[{ key: "orbit", name: LABELS.orbit, color: COLORS.orbit }, { key: "orbit_rolling", name: "Rolling mean (5)", color: "#F59E0B", width: 1.2 }]} />
            </Panel>
          )}
          <Panel title="Summary statistics">
            <StatsTable stats={data.statistics} params={params} units={data.units} labels={LABELS} testId="ephemeris-stats-table" />
            <div className="mt-4"><Warnings items={data.warnings} /></div>
          </Panel>
          <Panel title="Observations" subtitle={`${data.rows.length} processed observations (UTC)`}>
            <div className="max-h-80 overflow-auto nv-scroll"><table className="nv-table" data-testid="ephemeris-observations-table">
              <thead><tr><th>#</th><th>Timestamp (UTC)</th>{params.map((p) => <th key={p}>{SHORT[p]} ({data.units[p] || "?"})</th>)}</tr></thead>
              <tbody>{data.rows.map((r: any, i: number) => <tr key={i}><td>{i + 1}</td><td>{dt(r.date, true)}</td>{params.map((p) => <td key={p}>{num(r[p], 6)}</td>)}</tr>)}</tbody>
            </table></div>
          </Panel>
        </div>
      )}
    </div>
  );
}
