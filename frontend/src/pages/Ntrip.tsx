import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Loader2, Pencil, Plug, RefreshCw, Save, Search, Trash2 } from "lucide-react";
import { useApi } from "@/lib/api";
import { ErrorNote, Field, PageHeader, Panel, Pill, btn } from "@/components/navai/ui";
import { GnssStatusPill } from "@/components/navai/GnssStatus";
import { dt } from "@/lib/format";

const EMPTY = { name: "", host: "", port: 2101, mountpoint: "", version: 2, credential_source: "none", username: "", password: "", auto_reconnect: true };
const FILTERS = [["ssr", "Advertises SSR", "advertises_ssr"], ["orbitclock", "Orbit/clock SSR", "advertises_orbit_clock"], ["eph", "Ephemeris", "advertises_ephemeris"],
  ["obs", "Observations", "advertises_observations"], ["public", "Public (no auth)", "public"], ["rtcm3", "RTCM 3 only", "is_rtcm3"]];

function SourceForm({ form, setForm, presets, envConfigured, onSave, saving, editing, onCancel }: any) {
  const set = (k: string, v: any) => setForm((f: any) => ({ ...f, [k]: v }));
  return (
    <div className="space-y-4" data-testid="source-form">
      <div className="flex flex-wrap gap-2">
        {presets.map((p: any) => (
          <button key={p.host} className={btn.ghost} title={p.note} data-testid={`preset-${p.host.split(".")[0]}`}
            onClick={() => setForm((f: any) => ({ ...f, name: f.name || p.name, host: p.host, port: p.port, version: p.version, credential_source: p.host === "rtk2go.com" ? "stored" : f.credential_source, password: p.host === "rtk2go.com" ? "none" : f.password }))}>
            {p.name}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Name"><input className="nv-input" value={form.name} onChange={(e) => set("name", e.target.value)} data-testid="source-name" /></Field>
        <Field label="Caster host"><input className="nv-input" value={form.host} onChange={(e) => set("host", e.target.value.trim())} placeholder="products.igs-ip.net" data-testid="source-host" /></Field>
        <Field label="Port"><input type="number" className="nv-input" value={form.port} onChange={(e) => set("port", Number(e.target.value))} data-testid="source-port" /></Field>
        <Field label="Protocol">
          <select className="nv-input" value={form.version} onChange={(e) => set("version", Number(e.target.value))} data-testid="source-version">
            <option value={2}>NTRIP 2.0 (HTTP/1.1)</option><option value={1}>NTRIP 1.0 (ICY)</option>
          </select>
        </Field>
        <Field label="Mountpoint" hint="Pick from the sourcetable or type it"><input className="nv-input" value={form.mountpoint} onChange={(e) => set("mountpoint", e.target.value.trim())} data-testid="source-mountpoint" /></Field>
        <Field label="Credentials">
          <select className="nv-input" value={form.credential_source} onChange={(e) => set("credential_source", e.target.value)} data-testid="source-credential-source">
            <option value="none">None (public stream)</option><option value="stored">Stored on backend (encrypted)</option>
            <option value="env">Deployment secrets NTRIP_USERNAME / NTRIP_PASSWORD{envConfigured ? "" : " (not set)"}</option>
          </select>
        </Field>
      </div>
      {form.credential_source === "stored" && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="User name" hint={form.host === "rtk2go.com" ? "RTK2go: your real e-mail address" : undefined}><input className="nv-input" value={form.username || ""} onChange={(e) => set("username", e.target.value)} autoComplete="off" data-testid="source-username" /></Field>
          <Field label="Password" hint={editing?.has_password ? "Leave empty to keep the stored password" : "Write-only: never shown again"}>
            <input type="password" className="nv-input" value={form.password || ""} onChange={(e) => set("password", e.target.value)} autoComplete="new-password" placeholder={editing?.has_password ? "•••••• (stored)" : ""} data-testid="source-password" />
          </Field>
        </div>
      )}
      <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" className="accent-cyan-400" checked={form.auto_reconnect} onChange={(e) => set("auto_reconnect", e.target.checked)} data-testid="source-auto-reconnect" /> Auto-reconnect (up to 5 attempts)</label>
      <div className="flex gap-2">
        <button className={btn.primary} onClick={onSave} disabled={saving || !form.name || !form.host} data-testid="source-save-btn">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} {editing ? "Update source" : "Save source"}</button>
        {editing && <button className={btn.ghost} onClick={onCancel} data-testid="source-cancel-edit">Cancel</button>}
      </div>
    </div>
  );
}

function Sourcetable({ table, onUse }: any) {
  const [q, setQ] = useState("");
  const [flags, setFlags] = useState<Record<string, boolean>>({});
  const rows = useMemo(() => {
    const query = q.toLowerCase();
    return table.streams.filter((s: any) => (!query || `${s.mountpoint} ${s.identifier} ${s.format_details} ${s.country} ${s.nav_system} ${s.misc}`.toLowerCase().includes(query))
      && FILTERS.every(([k, , field]) => !flags[k] || s[field]));
  }, [table, q, flags]);
  return (
    <div data-testid="sourcetable">
      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-slate-400">
        <Pill tone="cyan">{table.host}:{table.port}</Pill><Pill>{table.protocol}</Pill><Pill>{table.streams.length} mountpoints</Pill>
        <Pill tone="amber">{table.streams.filter((s: any) => s.advertises_ssr).length} advertise SSR</Pill>
        <span>fetched {dt(table.fetched_at, true)}</span>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="relative"><Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500" />
          <input className="nv-input w-64 pl-8" placeholder="Search mountpoint, country, message…" value={q} onChange={(e) => setQ(e.target.value)} data-testid="sourcetable-search" /></div>
        {FILTERS.map(([k, label]) => (
          <label key={k} className="flex items-center gap-1.5 text-xs text-slate-300"><input type="checkbox" className="accent-cyan-400" checked={!!flags[k]} onChange={(e) => setFlags((f) => ({ ...f, [k]: e.target.checked }))} data-testid={`filter-${k}`} /> {label}</label>
        ))}
      </div>
      <p className="mb-2 text-xs text-slate-500">Tags come from what each caster <i>advertises</i>; a stream may be offline, restricted or different in practice. {rows.length} shown{rows.length > 300 ? " (first 300)" : ""}.</p>
      <div className="max-h-[520px] overflow-auto nv-scroll"><table className="nv-table">
        <thead><tr><th></th><th>Mountpoint</th><th>Identifier</th><th>Format</th><th>Messages (advertised)</th><th>Systems</th><th>Country</th><th>Access</th><th>Tags</th></tr></thead>
        <tbody>{rows.slice(0, 300).map((s: any) => (
          <tr key={s.mountpoint} data-testid={`mount-row-${s.mountpoint}`}>
            <td><button className={btn.ghost} onClick={() => onUse(s)} data-testid={`mount-use-${s.mountpoint}`}>Use</button></td>
            <td className="text-slate-100">{s.mountpoint}</td><td className="max-w-[160px] truncate" title={s.identifier}>{s.identifier}</td><td>{s.format}</td>
            <td className="max-w-[260px] truncate" title={s.format_details}>{s.format_details}</td><td className="max-w-[140px] truncate">{s.nav_system}</td><td>{s.country}</td>
            <td>{s.public ? <Pill tone="green">public</Pill> : <Pill tone="amber">{s.authentication === "B" || s.authentication === "D" ? "auth" : s.access}</Pill>}</td>
            <td className="flex gap-1">{s.advertises_igs_ssr && <Pill tone="cyan">IGS-SSR</Pill>}{s.advertises_orbit_clock && <Pill tone="cyan">orbit/clock</Pill>}{s.advertises_ssr && !s.advertises_orbit_clock && <Pill>SSR</Pill>}{s.advertises_ephemeris && <Pill>eph</Pill>}{s.advertises_observations && <Pill>obs</Pill>}</td>
          </tr>
        ))}</tbody>
      </table></div>
    </div>
  );
}

export default function Ntrip() {
  const api = useApi();
  const [sources, setSources] = useState<any[]>([]);
  const [presets, setPresets] = useState<any>({ presets: [], env_credentials_configured: false });
  const [form, setForm] = useState<any>(EMPTY);
  const [editing, setEditing] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [table, setTable] = useState<any>(null);
  const [fetching, setFetching] = useState(false);
  const [status, setStatus] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [s, p, st] = await Promise.all([api.get("/gnss/sources"), api.get("/gnss/presets"), api.get("/gnss/status")]);
    setSources(s); setPresets(p); setStatus(st);
  }, [api]);
  useEffect(() => { load().catch((e) => setError(e.message)); }, [load]);

  const save = async () => {
    setSaving(true); setError(null);
    try {
      const body = { ...form, port: Number(form.port), username: form.username || null, password: form.password || null };
      const saved = editing ? await api.put(`/gnss/sources/${editing.id}`, body) : await api.post("/gnss/sources", body);
      toast.success(`Source "${saved.name}" saved`);
      setEditing(saved); setForm({ ...EMPTY, ...saved, password: "" });
      await load();
    } catch (e: any) { setError(e.message); } finally { setSaving(false); }
  };

  const fetchTable = async () => {
    setFetching(true); setError(null);
    try {
      const t = await api.post("/gnss/sourcetable", { host: form.host, port: Number(form.port), source_id: editing?.host === form.host ? editing.id : null });
      setTable(t); toast.success(`${t.streams.length} mountpoints from ${t.host}`);
    } catch (e: any) { setError(e.message); } finally { setFetching(false); }
  };

  const use = (s: any) => { setForm((f: any) => ({ ...f, mountpoint: s.mountpoint, host: table.host, port: table.port, name: f.name || `${table.host} / ${s.mountpoint}`, credential_source: s.public ? f.credential_source : f.credential_source === "none" ? "stored" : f.credential_source })); toast.message(`Mountpoint ${s.mountpoint} copied to the configuration — save to keep it.`); };
  const edit = (s: any) => { setEditing(s); setForm({ ...EMPTY, ...s, password: "" }); };
  const remove = async (s: any) => {
    if (!window.confirm(`Delete source ${s.name}?`)) return;
    try { await api.del(`/gnss/sources/${s.id}`); if (editing?.id === s.id) { setEditing(null); setForm(EMPTY); } await load(); } catch (e: any) { toast.error(e.message); }
  };
  const connect = async (s: any) => {
    try { await api.post("/gnss/connect", { source_id: s.id }); toast.message(`Connecting to ${s.host}/${s.mountpoint}… see GNSS Live Monitor`); await load(); } catch (e: any) { toast.error(e.message); setError(e.message); }
  };

  return (
    <div data-testid="page-ntrip">
      <PageHeader eyebrow="Live GNSS · NTRIP" title="NTRIP sources & sourcetable"
        description="Configure casters, browse their sourcetables and choose a mountpoint. Connections run on the Python backend; credentials are stored encrypted and never returned to the browser."
        actions={<div className="flex items-center gap-3"><GnssStatusPill status={status?.status || "not_configured"} /><Link to="/gnss" className={btn.secondary} data-testid="goto-monitor">Open live monitor</Link></div>} />
      <ErrorNote message={error} testId="ntrip-error" />
      <div className="mt-4 grid gap-6 xl:grid-cols-5">
        <Panel title={editing ? `Edit source · ${editing.name}` : "New NTRIP source"} className="xl:col-span-2 min-w-0">
          <SourceForm form={form} setForm={setForm} presets={presets.presets} envConfigured={presets.env_credentials_configured} onSave={save} saving={saving} editing={editing}
            onCancel={() => { setEditing(null); setForm(EMPTY); }} />
          {presets.presets.map((p: any) => <p key={p.host} className="mt-3 text-xs leading-relaxed text-slate-500"><b className="text-slate-400">{p.name}:</b> {p.note}</p>)}
        </Panel>
        <Panel title="Saved sources" className="xl:col-span-3 min-w-0" testId="saved-sources">
          {sources.length ? (
            <div className="overflow-x-auto nv-scroll"><table className="nv-table">
              <thead><tr><th>Source</th><th>Mountpoint</th><th>Credentials</th><th></th></tr></thead>
              <tbody>{sources.map((s) => (
                <tr key={s.id} data-testid={`source-row-${s.id}`}>
                  <td className="whitespace-normal text-slate-100">{s.name}<div className="text-[11px] text-slate-500">{s.host}:{s.port} · NTRIP {s.version}.0</div></td>
                  <td>{s.mountpoint || <span className="text-amber-300">not selected</span>}</td>
                  <td className="whitespace-normal">{s.credential_source === "stored" ? <>{s.username || "—"}<div className="text-[11px] text-slate-500">{s.has_password ? "password stored" : "no password"}</div></> : s.credential_source === "env" ? "deployment secrets" : "none"}</td>
                  <td className="flex gap-1.5">
                    <button className={btn.ghost} onClick={() => connect(s)} disabled={!s.mountpoint} data-testid={`source-connect-${s.id}`}><Plug className="h-3 w-3" /> Connect</button>
                    <button className={btn.ghost} onClick={() => edit(s)} data-testid={`source-edit-${s.id}`}><Pencil className="h-3 w-3" /></button>
                    <button className={btn.danger} onClick={() => remove(s)} data-testid={`source-delete-${s.id}`}><Trash2 className="h-3 w-3" /></button>
                  </td>
                </tr>
              ))}</tbody>
            </table></div>
          ) : <p className="text-sm text-slate-500" data-testid="no-sources">No sources configured. Status: NOT CONFIGURED / DISCONNECTED.</p>}
        </Panel>
      </div>
      <Panel title="Sourcetable browser" className="mt-6" testId="sourcetable-panel"
        actions={<button className={btn.secondary} onClick={fetchTable} disabled={fetching || !form.host} data-testid="fetch-sourcetable-btn">{fetching ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Fetch sourcetable from {form.host || "…"}</button>}>
        {table ? <Sourcetable table={table} onUse={use} /> : <p className="text-sm text-slate-500">Choose a preset or enter a caster host above, then fetch its sourcetable. NavAI tries NTRIP 2.0 then 1.0.</p>}
      </Panel>
    </div>
  );
}
