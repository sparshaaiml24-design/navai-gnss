import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Activity, AlertTriangle, Database, Gauge, Plug, PlugZap, ShieldCheck, Unplug } from "lucide-react";
import { useApi } from "@/lib/api";
import { ErrorNote, Kpi, PageHeader, Panel, Pill, btn } from "@/components/navai/ui";
import { GnssStatusPill } from "@/components/navai/GnssStatus";
import { dt, num } from "@/lib/format";
import LiveVsHistory from "@/components/navai/LiveVsHistory";

const ACTIVE = ["connecting", "connected", "receiving", "decoding", "ssr_available"];
const bytes = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(2)} MB` : n > 1024 ? `${(n / 1024).toFixed(1)} KB` : `${n} B`);

function SsrTable({ sats }: any) {
  const rows = sats.filter((s: any) => s.ssr_orbit || s.ssr_clock);
  if (!rows.length) return <p className="text-sm text-slate-500" data-testid="ssr-none">No SSR orbit or clock corrections have been extracted from this stream. Values appear here only after valid SSR messages (1057–1068, 1240–1263, 4076) are decoded.</p>;
  return (
    <div className="max-h-80 overflow-auto nv-scroll"><table className="nv-table" data-testid="ssr-table">
      <thead><tr><th>Sat</th><th>Radial (mm)</th><th>Along (mm)</th><th>Cross (mm)</th><th>Clock C0 (mm)</th><th>C1 (mm/s)</th><th>C2 (mm/s²)</th><th>Msg</th><th>SSR epoch</th><th>Applied to broadcast orbit</th></tr></thead>
      <tbody>{rows.map((s: any) => (
        <tr key={s.satellite}><td className="text-slate-100">{s.satellite}</td><td>{num(s.ssr_orbit?.radial, 1)}</td><td>{num(s.ssr_orbit?.along, 1)}</td><td>{num(s.ssr_orbit?.cross, 1)}</td>
          <td>{num(s.ssr_clock?.c0, 1)}</td><td>{num(s.ssr_clock?.c1, 3)}</td><td>{num(s.ssr_clock?.c2, 5)}</td><td>{s.ssr_orbit?.message || s.ssr_clock?.message}</td><td>{s.ssr_epoch?.value ?? "—"}</td>
          <td className="whitespace-normal">{s.corrected ? `|δ| ${num(s.corrected.correction_3d_m, 3)} m · ECEF ${s.corrected.corrected_ecef_m.map((v: number) => (v / 1000).toFixed(3)).join(", ")} km (IOD ${s.corrected.iod})`
            : s.corrected_status || (s.ephemeris_iod === undefined ? "waiting for broadcast ephemeris" : "—")}</td></tr>
      ))}</tbody>
    </table></div>
  );
}

export default function GnssMonitor() {
  const api = useApi();
  const [snap, setSnap] = useState<any>(null);
  const [sources, setSources] = useState<any[]>([]);
  const [sourceId, setSourceId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const poll = useCallback(() => api.get("/gnss/status").then((s) => { setSnap(s); setError(null); }).catch((e) => setError(e.message)), [api]);
  useEffect(() => { api.get("/gnss/sources").then((s) => { setSources(s); setSourceId((cur) => cur || s.find((x: any) => x.mountpoint)?.id || ""); }).catch((e) => setError(e.message)); }, [api]);
  useEffect(() => { poll(); const t = setInterval(poll, 2000); return () => clearInterval(t); }, [poll]);

  const connect = async () => { setBusy(true); try { setSnap(await api.post("/gnss/connect", { source_id: sourceId })); } catch (e: any) { toast.error(e.message); setError(e.message); } finally { setBusy(false); } };
  const disconnect = async () => { setBusy(true); try { setSnap(await api.post("/gnss/disconnect", {})); toast.success("Disconnected"); } catch (e: any) { toast.error(e.message); } finally { setBusy(false); } };

  const live = snap?.bytes_received !== undefined;
  const active = snap?.live && ACTIVE.includes(snap.status);
  const m = snap || {};
  return (
    <div data-testid="page-gnss-monitor">
      <PageHeader eyebrow="Live GNSS · Monitor" title="NTRIP / RTCM live monitor"
        description="Everything on this page comes from the backend NTRIP session. Nothing here is historical or sample data, and live data is not mixed into the historical datasets."
        actions={<GnssStatusPill status={snap?.status || "not_configured"} />} />
      <ErrorNote message={error} />
      <Panel className="mb-6" testId="gnss-controls">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1.5"><span className="text-[11px] font-semibold uppercase tracking-widest text-slate-400">Source</span>
            <select className="nv-input min-w-[280px]" value={sourceId} onChange={(e) => setSourceId(e.target.value)} disabled={active} data-testid="monitor-source-select">
              {!sources.length && <option value="">No sources — configure one first</option>}
              {sources.map((s) => <option key={s.id} value={s.id} disabled={!s.mountpoint}>{s.name} · {s.host}/{s.mountpoint || "(no mountpoint)"}</option>)}
            </select></label>
          {active ? <button className={btn.secondary} onClick={disconnect} disabled={busy} data-testid="monitor-disconnect-btn"><Unplug className="h-4 w-4" /> Disconnect</button>
            : <button className={btn.primary} onClick={connect} disabled={busy || !sourceId} data-testid="monitor-connect-btn"><Plug className="h-4 w-4" /> Connect</button>}
          <Link to="/ntrip" className={btn.ghost} data-testid="monitor-configure-link">Configure sources</Link>
          {snap?.detail && <span className="font-data text-xs text-slate-400" data-testid="gnss-status-detail">{snap.detail}</span>}
        </div>
      </Panel>

      {!live && (
        <Panel testId="gnss-idle">
          <p className="font-display text-xl font-semibold text-slate-100" data-testid="gnss-idle-title">{snap?.status === "not_configured" ? "NOT CONFIGURED / DISCONNECTED" : "DISCONNECTED"}</p>
          <p className="mt-1 text-sm text-slate-400">{snap?.detail}</p>
          {snap?.last_session && (
            <div className="mt-4 text-xs text-slate-400" data-testid="gnss-last-session">
              Last session: {snap.last_session.source?.host}/{snap.last_session.source?.mountpoint} · {dt(snap.last_session.started_at, true)} → {dt(snap.last_session.ended_at, true)} ·
              {" "}{bytes(snap.last_session.bytes_received)} · {snap.last_session.frames_valid} valid frames · {snap.last_session.crc_failures} CRC failures · ended as <b>{snap.last_session.final_status}</b>
            </div>
          )}
        </Panel>
      )}

      {live && (
        <div className="space-y-6">
          <div className="flex flex-wrap gap-2 text-xs"><Pill tone="cyan">{m.source.host}:{m.source.port}</Pill><Pill>mountpoint {m.source.mountpoint}</Pill><Pill>NTRIP {m.source.version}.0</Pill>
            <Pill>started {dt(m.started_at, true)}</Pill>{m.last_data_at && <Pill tone="green">last data {dt(m.last_data_at, true)}</Pill>}</div>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4 xl:grid-cols-7">
            <Kpi label="Bytes received" value={bytes(m.bytes_received)} sub={`${m.bytes_per_second} B/s (10 s avg)`} icon={Database} testId="gnss-bytes" />
            <Kpi label="Valid frames" value={m.frames_valid} sub="CRC-24Q verified" icon={ShieldCheck} tone="green" testId="gnss-valid-frames" />
            <Kpi label="CRC failures" value={m.crc_failures} sub={`${m.discarded_bytes} bytes discarded`} icon={AlertTriangle} tone={m.crc_failures ? "red" : "slate"} testId="gnss-crc-failures" />
            <Kpi label="Decoded" value={m.frames_decoded} sub="parsed into fields" icon={Activity} tone="cyan" testId="gnss-decoded" />
            <Kpi label="Unsupported" value={m.frames_undecoded} sub="valid but not decodable" icon={Gauge} tone={m.frames_undecoded ? "amber" : "slate"} testId="gnss-undecoded" />
            <Kpi label="SSR orbit" value={m.ssr.orbit_available ? "available" : "none"} sub={`${m.ssr.messages} SSR messages`} icon={PlugZap} tone={m.ssr.orbit_available ? "green" : "slate"} testId="gnss-ssr-orbit" />
            <Kpi label="SSR clock" value={m.ssr.clock_available ? "available" : "none"} sub={m.ssr.systems.join(", ") || "—"} icon={PlugZap} tone={m.ssr.clock_available ? "green" : "slate"} testId="gnss-ssr-clock" />
          </div>
          <div className="grid gap-6 xl:grid-cols-3">
            <Panel title="RTCM message types received" className="xl:col-span-2" testId="gnss-messages">
              {m.messages.length ? (
                <div className="max-h-80 overflow-auto nv-scroll"><table className="nv-table">
                  <thead><tr><th>Type</th><th>Category</th><th>Count</th><th>Decoded</th><th>Status</th><th>Last received</th><th>Last epoch</th></tr></thead>
                  <tbody>{m.messages.map((x: any) => (
                    <tr key={x.identity} data-testid={`msg-row-${x.identity}`}><td className="text-slate-100">{x.identity}</td><td>{x.category}</td><td>{x.count}</td><td>{x.decoded}</td>
                      <td>{x.decoded ? <Pill tone="green">decoded</Pill> : <Pill tone="amber">unsupported</Pill>}</td><td>{dt(x.last_at, true)}</td><td>{x.last_epoch ? `${x.last_epoch.value} (${x.last_epoch.field})` : "—"}</td></tr>
                  ))}</tbody>
                </table></div>
              ) : <p className="text-sm text-slate-500">No valid RTCM frames yet.</p>}
            </Panel>
            <Panel title="Station & epoch" testId="gnss-station">
              <div className="space-y-2 font-data text-xs text-slate-300">
                <p>Latest epoch: {m.latest_epoch ? `${m.latest_epoch.value} · ${m.latest_epoch.description} (msg ${m.latest_epoch.message})` : "—"}</p>
                {m.station ? <>
                  <p>Reference station ID: {m.station.station_id}</p>
                  <p>ECEF X {num(m.station.ecef_x_m, 3)} m</p><p>ECEF Y {num(m.station.ecef_y_m, 3)} m</p><p>ECEF Z {num(m.station.ecef_z_m, 3)} m</p>
                </> : <p className="text-slate-500">No 1005/1006 station message yet.</p>}
                <p>Reconnects: {m.reconnects}</p>
              </div>
            </Panel>
          </div>
          <Panel title="SSR orbit & clock corrections" subtitle="Extracted per satellite from decoded SSR messages only" testId="gnss-ssr"><SsrTable sats={m.satellites} /></Panel>
          <div className="grid gap-6 xl:grid-cols-2">
            <Panel title={`Satellites seen (${m.satellites.length})`} subtitle="From decoded MSM observation and ephemeris messages" testId="gnss-satellites">
              {m.satellites.length ? <div className="flex flex-wrap gap-1.5">{m.satellites.map((s: any) => (
                <span key={s.satellite} title={`${s.system}${s.ephemeris_at ? " · ephemeris" : ""}${s.observed_at ? " · observed" : ""}`}
                  className={`rounded border px-2 py-0.5 font-data text-[11px] ${s.ssr_orbit || s.ssr_clock ? "border-fuchsia-500/50 text-fuchsia-300" : s.ephemeris_at ? "border-emerald-500/40 text-emerald-300" : "border-cyan-500/30 text-cyan-300"}`}>{s.satellite}</span>
              ))}</div> : <p className="text-sm text-slate-500">No satellite identities decoded yet.</p>}
              <p className="mt-3 text-[11px] text-slate-500">cyan = observed (MSM) · green = ephemeris received · magenta = SSR correction</p>
            </Panel>
            <Panel title="Connection log" testId="gnss-log">
              <div className="max-h-64 space-y-1 overflow-auto font-data text-[11px] nv-scroll">
                {m.log.map((l: any, i: number) => <p key={i} className={l.level === "error" ? "text-rose-300" : l.level === "success" ? "text-emerald-300" : "text-slate-400"}>{dt(l.at, true)} · {l.message}</p>)}
              </div>
            </Panel>
          </div>
          <Panel title="Recent frames" testId="gnss-recent">
            <div className="max-h-56 overflow-auto nv-scroll"><table className="nv-table"><thead><tr><th>Received</th><th>Type</th><th>Category</th><th>Bytes</th><th>Decoded</th></tr></thead>
              <tbody>{m.recent.map((r: any, i: number) => <tr key={i}><td>{dt(r.received_at, true)}</td><td>{r.identity}</td><td>{r.category}</td><td>{r.length}</td><td>{r.decoded ? "yes" : `no${r.error ? ` (${r.error})` : ""}`}</td></tr>)}</tbody></table></div>
          </Panel>
        </div>
      )}
      <LiveVsHistory />
      <p className="mt-6 text-xs text-slate-500">Continuous real-time ML prediction from these live epochs is <b className="text-amber-300">future scope</b>; models in the ML Centre are trained on historical CSV datasets only.</p>
    </div>
  );
}
