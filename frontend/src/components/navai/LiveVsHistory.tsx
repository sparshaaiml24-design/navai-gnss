import React, { useEffect, useMemo, useState } from "react";
import { useApi } from "@/lib/api";
import { useData } from "@/context/DataContext";
import { ErrorNote, Field, Panel, Pill } from "@/components/navai/ui";
import { TimeChart } from "@/components/navai/charts";
import { useAnalysis } from "@/hooks/useAnalysis";
import { COLORS, dt, num } from "@/lib/format";

export default function LiveVsHistory() {
  const api = useApi();
  const { selected } = useData();
  const [live, setLive] = useState<any>(null);
  const [sat, setSat] = useState("");
  const [error, setError] = useState<string | null>(null);
  const eph = useAnalysis(selected?.id || null, "ephemeris");
  const clock = useAnalysis(selected?.id || null, "clock");

  useEffect(() => {
    const load = () => api.get("/gnss/ssr/series").then((d) => { setLive(d); setSat((cur) => cur || d.satellites[0]?.satellite || ""); }).catch((e) => setError(e.message));
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [api]);

  const series = useMemo(() => live?.satellites.find((s: any) => s.satellite === sat), [live, sat]);
  const hist3d = eph.data?.statistics?.orbit;
  const histClock = clock.data?.statistics?.clock;

  return (
    <Panel title="Live SSR corrections vs historical errors" className="mt-6" testId="live-vs-history"
      subtitle="Left: corrections actually decoded from live SSR messages. Right: precomputed errors from the selected historical CSV. Different sources and periods — compare magnitudes only.">
      <ErrorNote message={error} />
      <div className="grid gap-6 xl:grid-cols-2">
        <div>
          <div className="mb-3 flex flex-wrap items-end gap-3">
            <Pill tone={live?.records ? "green" : "slate"} testId="live-ssr-records">{live?.records || 0} stored SSR messages</Pill>
            {live?.satellites.length > 0 && (
              <Field label="Satellite">
                <select className="nv-input py-1 text-xs" value={sat} onChange={(e) => setSat(e.target.value)} data-testid="live-ssr-satellite-select">
                  {live.satellites.map((s: any) => <option key={s.satellite} value={s.satellite}>{s.satellite} ({s.n})</option>)}
                </select>
              </Field>
            )}
          </div>
          {series ? (
            <>
              <TimeChart data={series.points} unit="m" height={260} testId="live-ssr-chart" lines={[
                { key: "orbit_3d_m", name: "SSR orbit correction |R,A,C|", color: COLORS.orbit, dots: true },
                { key: "clock_c0_m", name: "SSR clock correction C0", color: COLORS.clock, dots: true },
              ]} />
              {series.corrected_points > 0 ? (
                <div className="mt-4"><p className="mb-1 text-xs text-slate-400">SSR-corrected ECEF position of {sat} (broadcast ephemeris − SSR δ, matching IOD)</p>
                  <TimeChart data={series.points.filter((p: any) => p.corrected_x_km !== undefined)} unit="km" height={220} testId="ssr-corrected-position-chart" lines={[
                    { key: "corrected_x_km", name: "X", color: COLORS.x, dots: true }, { key: "corrected_y_km", name: "Y", color: COLORS.y, dots: true }, { key: "corrected_z_km", name: "Z", color: COLORS.z, dots: true }]} /></div>
              ) : <p className="mt-2 text-xs text-amber-300" data-testid="ssr-corrected-waiting">Corrected positions need a broadcast ephemeris (1019/1045/1046) for this satellite with the same IOD as the SSR message — e.g. BKG BCEP00BKG0 plus an SSR stream.</p>}
              <p className="mt-2 text-xs text-slate-500">{live.units}. Received {dt(live.first, true)} → {dt(live.last, true)} from {live.mountpoints.join(", ")}.</p>
            </>
          ) : (
            <p className="rounded-md border border-dashed border-[#2D4373] p-6 text-sm text-slate-400" data-testid="live-ssr-empty">
              No live SSR corrections have been received yet. Connect to a stream that actually carries SSR (e.g. BKG/IGS SSRA00BKG0 or IGS03 with approved credentials). Observation-only streams such as RTK2go will leave this empty.
            </p>
          )}
        </div>
        <div>
          {!selected ? <p className="text-sm text-slate-500">Select a historical dataset in the header.</p> : (
            <>
              <p className="mb-3 font-data text-xs text-slate-400">[{selected.meta.orbit_type}] {selected.name}</p>
              {eph.data?.parameters.includes("orbit") && (
                <TimeChart data={eph.data.rows.map((r: any) => ({ date: r.date, orbit: r.orbit, clock: clock.data?.rows.find((c: any) => c.date === r.date)?.clock ?? null }))}
                  unit="m" height={260} testId="historical-error-chart"
                  lines={[{ key: "orbit", name: "Historical 3D position error", color: COLORS.orbit }, { key: "clock", name: "Historical clock error", color: COLORS.clock }]} />
              )}
            </>
          )}
        </div>
      </div>
      <div className="mt-4 overflow-x-auto nv-scroll">
        <table className="nv-table" data-testid="live-vs-history-table">
          <thead><tr><th>Quantity</th><th>Historical ({selected?.meta.orbit_type || "—"})</th><th>Live SSR ({sat || "—"})</th></tr></thead>
          <tbody>
            <tr><td>Mean 3D orbit magnitude (m)</td><td>{num(hist3d?.mean)}</td><td>{num(series?.orbit_3d_mean_m)}</td></tr>
            <tr><td>Mean |clock| (m)</td><td>{num(histClock?.mean_abs)}</td><td>{num(series?.clock_c0_mean_abs_m)}</td></tr>
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
