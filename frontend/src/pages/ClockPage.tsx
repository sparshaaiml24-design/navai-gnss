import React from "react";
import { toast } from "sonner";
import { Download, TrendingDown, TrendingUp } from "lucide-react";
import { useApi } from "@/lib/api";
import { useData } from "@/context/DataContext";
import { useAnalysis, withTrend } from "@/hooks/useAnalysis";
import { ErrorNote, Kpi, Loading, NoDataset, PageHeader, Panel, Pill, StatsTable, Warnings, btn } from "@/components/navai/ui";
import { TimeChart } from "@/components/navai/charts";
import { COLORS, LABELS, dt, duration, num } from "@/lib/format";

export default function ClockPage() {
  const api = useApi();
  const { selected, loading: dsLoading } = useData();
  const { data, error, loading } = useAnalysis(selected?.id || null, "clock");
  if (dsLoading) return <Loading />;
  if (!selected) return <><PageHeader eyebrow="Clock Error Analysis" title="Satellite clock error" /><NoDataset /></>;
  const s = data?.statistics?.clock;
  const unit = data?.units?.clock;
  const rows = data && s ? withTrend(data.rows, "clock", s.trend) : [];

  return (
    <div data-testid="page-clock-error">
      <PageHeader eyebrow="Clock Error Analysis" title="Satellite clock error"
        description={`Observed values from the column "${selected.meta.mapping.clock || "—"}" of ${selected.name}. Units are taken from the CSV header; no unit conversion is applied.`}
        actions={<button className={btn.secondary} disabled={!s} onClick={() => api.download(`/reports/${selected.id}/clock.csv`, "clock.csv").then(() => toast.success("Clock analysis downloaded")).catch((e) => toast.error(e.message))} data-testid="clock-download-btn"><Download className="h-4 w-4" /> Download CSV</button>} />
      <ErrorNote message={error} />
      {loading && <Loading />}
      {data && !s && <Panel><p className="text-sm text-slate-400" data-testid="clock-unavailable">This dataset has no clock error column, so clock analysis is not available.</p></Panel>}
      {data && s && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone="cyan">{data.orbit_type}</Pill><Pill>unit: {unit || "unknown"}</Pill><Pill>{s.count} observations</Pill>
            <Pill>median interval {duration(data.intervals.median_seconds)}</Pill>
            <span className="font-data text-xs text-slate-500">{dt(data.start, true)} → {dt(data.end, true)}</span>
          </div>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
            <Kpi label="Minimum" value={num(s.min)} sub={`${unit || ""} · ${dt(s.min_at)}`} testId="clock-stat-min" />
            <Kpi label="Maximum" value={num(s.max)} sub={`${unit || ""} · ${dt(s.max_at)}`} testId="clock-stat-max" />
            <Kpi label="Mean" value={num(s.mean)} sub={unit} testId="clock-stat-mean" />
            <Kpi label="Std deviation" value={num(s.std)} sub={`${unit || ""} (sample)`} testId="clock-stat-std" />
            <Kpi label="RMS" value={num(s.rms)} sub={unit} testId="clock-stat-rms" />
            <Kpi label="Robust outliers" value={s.outliers} sub="|v − median| > 5·MAD·1.4826" tone={s.outliers ? "amber" : "slate"} testId="clock-stat-outliers" />
          </div>
          <Panel title="Clock error vs time" subtitle="Observed values, 5-observation rolling mean and least-squares linear trend. Drag the brush to zoom." testId="clock-chart-panel">
            <TimeChart data={rows} unit={unit} brush testId="clock-chart" lines={[
              { key: "clock", name: "Observed clock error", color: COLORS.clock, dots: rows.length < 200 },
              { key: "clock_rolling", name: "Rolling mean (5)", color: "#F59E0B", width: 1.2 },
              { key: "clock_trend", name: "Linear trend", color: "#F43F5E", dashed: true, width: 1.2 },
            ]} />
          </Panel>
          <div className="grid gap-6 xl:grid-cols-3">
            <Panel title="Trend analysis" testId="clock-trend-panel">
              {s.trend ? (
                <div className="space-y-3 text-sm text-slate-300">
                  <div className="flex items-center gap-2">
                    {s.trend.slope_per_day >= 0 ? <TrendingUp className="h-5 w-5 text-rose-400" /> : <TrendingDown className="h-5 w-5 text-emerald-400" />}
                    <span className="font-data text-lg" data-testid="clock-trend-slope">{num(s.trend.slope_per_day)} {unit}/day</span>
                  </div>
                  <p>Direction: <b>{s.trend.direction}</b>. Linear-fit R² = <span className="font-data">{num(s.trend.r2, 3)}</span>
                    {s.trend.r2 !== null && s.trend.r2 < 0.1 ? " — the linear trend explains very little of the variation; the series is dominated by short-term fluctuation." : "."}</p>
                  <p className="text-xs text-slate-500">Ordinary least squares of value against elapsed hours. Descriptive only, not a forecast.</p>
                </div>
              ) : <p className="text-sm text-slate-500">Not enough observations for a trend.</p>}
            </Panel>
            <Panel title="Summary statistics" className="xl:col-span-2">
              <StatsTable stats={data.statistics} params={["clock"]} units={data.units} labels={LABELS} testId="clock-stats-table" />
              <div className="mt-4"><Warnings items={data.warnings} /></div>
            </Panel>
          </div>
          <Panel title="Clock error observations" subtitle={`${data.rows.length} processed observations (UTC)`}>
            <div className="max-h-80 overflow-auto nv-scroll"><table className="nv-table" data-testid="clock-observations-table">
              <thead><tr><th>#</th><th>Timestamp (UTC)</th><th>Clock error ({unit || "?"})</th><th>Rolling mean</th></tr></thead>
              <tbody>{data.rows.map((r: any, i: number) => <tr key={i}><td>{i + 1}</td><td>{dt(r.date, true)}</td><td>{num(r.clock, 6)}</td><td>{num(r.clock_rolling, 6)}</td></tr>)}</tbody>
            </table></div>
          </Panel>
        </div>
      )}
    </div>
  );
}
