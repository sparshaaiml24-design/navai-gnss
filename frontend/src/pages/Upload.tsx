import React, { useRef, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Download, FileUp, Loader2, Trash2, XCircle } from "lucide-react";
import { useApi } from "@/lib/api";
import { useData } from "@/context/DataContext";
import { ErrorNote, Field, PageHeader, Panel, Pill, Warnings, btn } from "@/components/navai/ui";
import { LABELS, dt, duration, num } from "@/lib/format";

function InspectView({ report }: any) {
  return (
    <div className="space-y-4" data-testid="inspect-result">
      <div className="flex items-center gap-2">
        {report.compatible ? <Pill tone="green" testId="inspect-compatible">compatible</Pill> : <Pill tone="red" testId="inspect-incompatible">incompatible</Pill>}
        <span className="text-xs text-slate-400">{report.total_rows} data rows · {report.columns.length} columns</span>
      </div>
      {report.problems.map((p: string) => <ErrorNote key={p} message={p} testId="inspect-problem" />)}
      <div className="overflow-x-auto nv-scroll">
        <table className="nv-table">
          <thead><tr><th>CSV column</th><th>Identified as</th><th>Unit (from header)</th></tr></thead>
          <tbody>
            {report.columns.map((c: string) => {
              const key = Object.keys(report.mapping).find((k) => report.mapping[k] === c);
              return (
                <tr key={c} data-testid={`column-row-${key || "unmapped"}`}>
                  <td className="text-slate-100">{c}</td>
                  <td>{key ? (key === "date" ? "Timestamp" : LABELS[key] || key) : <span className="text-slate-500">not used</span>}</td>
                  <td>{key && key !== "date" ? report.units[key] || "unknown" : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] uppercase tracking-widest text-slate-500">Original file preview (first 10 rows, unmodified)</p>
      <div className="max-h-64 overflow-auto nv-scroll"><table className="nv-table" data-testid="raw-preview-table">
        <thead><tr>{report.columns.map((c: string) => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>{report.preview.map((r: any, i: number) => <tr key={i}>{report.columns.map((c: string) => <td key={c}>{r[c]}</td>)}</tr>)}</tbody>
      </table></div>
    </div>
  );
}

function SummaryView({ ds }: any) {
  const m = ds.meta;
  const items = [
    ["Rows in file", m.total_rows], ["Valid observations", m.valid_rows], ["Exact duplicates removed", m.exact_duplicates],
    ["Conflicting timestamps", m.conflicting_duplicates], ["Invalid timestamps", m.invalid_timestamps], ["Re-read timestamps", m.reinterpreted_timestamps],
    ["Out-of-order rows", m.out_of_order_rows], ["Date order", m.date_order], ["Median interval", duration(m.intervals.median_seconds)],
    ["Irregular intervals", m.intervals.irregular_intervals], ["Gaps > 2× median", m.intervals.gaps], ["Satellite IDs", m.has_satellite_ids ? "present" : "not in file"],
  ];
  return (
    <div className="space-y-5" data-testid="dataset-summary">
      <div className="flex flex-wrap items-center gap-2">
        <Pill tone="cyan">{m.orbit_type}</Pill>
        <span className="font-data text-sm text-slate-200">{ds.name}</span>
        <span className="font-data text-xs text-slate-500">{dt(m.start, true)} → {dt(m.end, true)}</span>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        {items.map(([l, v]) => (
          <div key={l as string} className="rounded-md border border-[#1E2C4F] bg-[#0B132B] p-3" data-testid={`summary-${String(l).toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}>
            <div className="text-[10px] uppercase tracking-widest text-slate-500">{l}</div>
            <div className="mt-1 font-data text-base text-slate-100">{v as any}</div>
          </div>
        ))}
      </div>
      <div className="overflow-x-auto nv-scroll"><table className="nv-table" data-testid="parameter-quality-table">
        <thead><tr><th>Parameter</th><th>Source column</th><th>Unit</th><th>Missing</th><th>Invalid (non-numeric)</th></tr></thead>
        <tbody>{m.parameters.map((p: string) => (
          <tr key={p}><td className="text-slate-100">{LABELS[p]}</td><td>{p === "orbit" ? "computed √(X²+Y²+Z²)" : m.mapping[p]}</td><td>{m.units[p] || "unknown"}</td>
            <td>{p === "orbit" ? "—" : m.missing_values[p]}</td><td>{p === "orbit" ? "—" : m.invalid_values[p]}</td></tr>
        ))}</tbody>
      </table></div>
      <Warnings items={m.warnings} />
      {ds.preview && (
        <>
          <p className="text-[11px] uppercase tracking-widest text-slate-500">Processed copy preview (sorted, UTC)</p>
          <div className="max-h-64 overflow-auto nv-scroll"><table className="nv-table" data-testid="processed-preview-table">
            <thead><tr><th>Timestamp (UTC)</th>{m.parameters.map((p: string) => <th key={p}>{p} ({m.units[p] || "?"})</th>)}</tr></thead>
            <tbody>{ds.preview.map((r: any, i: number) => <tr key={i}><td>{dt(r.date, true)}</td>{m.parameters.map((p: string) => <td key={p}>{num(r[p], 6)}</td>)}</tr>)}</tbody>
          </table></div>
        </>
      )}
    </div>
  );
}

export default function Upload() {
  const api = useApi();
  const { datasets, refresh, select, selectedId } = useData();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [orbit, setOrbit] = useState<"GEO" | "MEO" | "">("");
  const [order, setOrder] = useState("auto");
  const [report, setReport] = useState<any>(null);
  const [result, setResult] = useState<any>(null);
  const [busy, setBusy] = useState<"" | "inspect" | "upload">("");
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);

  const choose = async (f: File | undefined) => {
    if (!f) return;
    setFile(f); setReport(null); setResult(null); setError(null);
    if (/geo/i.test(f.name)) setOrbit("GEO");
    else if (/meo/i.test(f.name)) setOrbit("MEO");
    setBusy("inspect");
    try {
      const form = new FormData(); form.append("file", f);
      setReport(await api.upload("/datasets/inspect", form));
    } catch (e: any) { setError(e.message); } finally { setBusy(""); }
  };

  const submit = async () => {
    if (!file || !orbit) return;
    setBusy("upload"); setError(null);
    try {
      const form = new FormData();
      form.append("file", file); form.append("orbit_type", orbit); form.append("date_order", order);
      const ds = await api.upload("/datasets", form);
      setResult(ds);
      await refresh();
      select(ds.id);
      toast.success(`${ds.name} processed: ${ds.meta.valid_rows} valid observations.`);
    } catch (e: any) { setError(e.message); toast.error("Upload failed"); } finally { setBusy(""); }
  };

  const remove = async (d: any) => {
    if (!window.confirm(`Delete ${d.name} and all models/forecasts trained on it?`)) return;
    try { await api.del(`/datasets/${d.id}`); toast.success("Dataset deleted"); if (result?.id === d.id) setResult(null); await refresh(); }
    catch (e: any) { toast.error(e.message); }
  };

  return (
    <div data-testid="page-dataset-upload">
      <PageHeader eyebrow="Dataset Upload & Validation" title="Upload GEO / MEO datasets"
        description="The file is inspected and validated by the Python backend. The original upload is stored unchanged; analysis uses a separate processed copy." />
      <div className="grid gap-6 xl:grid-cols-5">
        <Panel title="1 · Select file and orbit" className="xl:col-span-2">
          <div className="space-y-5">
            <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); choose(e.dataTransfer.files[0]); }}
              onClick={() => inputRef.current?.click()} data-testid="upload-dropzone"
              className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-8 text-center transition-colors ${drag ? "border-cyan-400 bg-cyan-500/10" : "border-[#2D4373] hover:border-cyan-500/60"}`}>
              <FileUp className="h-8 w-8 text-cyan-400" />
              <p className="text-sm text-slate-200">{file ? file.name : "Drop a CSV here or click to browse"}</p>
              <p className="text-xs text-slate-500">{file ? `${(file.size / 1024).toFixed(1)} KB` : "CSV with header row · max 8 MB"}</p>
              <input ref={inputRef} type="file" accept=".csv,text/csv" className="hidden" data-testid="upload-file-input"
                onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ""; }} />
            </div>
            <Field label="Orbit type">
              <div className="grid grid-cols-2 gap-2">
                {(["GEO", "MEO"] as const).map((o) => (
                  <button key={o} type="button" onClick={() => setOrbit(o)} data-testid={`orbit-${o.toLowerCase()}-btn`}
                    className={`rounded-md border px-3 py-2.5 text-left text-sm transition-colors ${orbit === o ? "border-cyan-400 bg-cyan-500/10 text-cyan-200" : "border-[#1E2C4F] text-slate-400 hover:border-slate-500"}`}>
                    <div className="font-display text-lg font-semibold">{o}</div>
                    <div className="text-[11px] text-slate-500">{o === "GEO" ? "Geostationary orbit" : "Medium Earth orbit"}</div>
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Date order" hint="Auto detects DD-MM vs MM-DD from the data and reports how it decided.">
              <select className="nv-input" value={order} onChange={(e) => setOrder(e.target.value)} data-testid="date-order-select">
                <option value="auto">Auto-detect</option><option value="day-first">Day first (DD-MM-YYYY)</option><option value="month-first">Month first (MM-DD-YYYY)</option>
              </select>
            </Field>
            <button className={`${btn.primary} w-full`} disabled={!file || !orbit || !report?.compatible || !!busy} onClick={submit} data-testid="upload-submit-btn">
              {busy === "upload" ? <><Loader2 className="h-4 w-4 animate-spin" /> Processing…</> : "Validate, preprocess & save"}
            </button>
            {!orbit && file && <p className="text-xs text-amber-300">Select GEO or MEO before saving.</p>}
            <ErrorNote message={error} testId="upload-error" />
          </div>
        </Panel>
        <Panel title={result ? "3 · Dataset summary" : "2 · Column identification"} className="xl:col-span-3">
          {busy === "inspect" && <p className="flex items-center gap-2 text-sm text-slate-400"><Loader2 className="h-4 w-4 animate-spin" /> Inspecting columns…</p>}
          {result ? <SummaryView ds={result} /> : report ? <InspectView report={report} /> : !busy && <p className="text-sm text-slate-500">Choose a CSV to see its detected columns, units and a raw preview.</p>}
        </Panel>
      </div>

      <Panel title="Stored datasets" className="mt-6" testId="stored-datasets">
        {datasets.length ? (
          <div className="overflow-x-auto nv-scroll"><table className="nv-table">
            <thead><tr><th></th><th>Name</th><th>Orbit</th><th>Valid / total rows</th><th>Span (UTC)</th><th>Parameters</th><th>Uploaded</th><th></th></tr></thead>
            <tbody>{datasets.map((d) => (
              <tr key={d.id} data-testid={`dataset-row-${d.id}`}>
                <td>{d.id === selectedId ? <CheckCircle2 className="h-4 w-4 text-cyan-400" /> : <XCircle className="h-4 w-4 text-slate-700" />}</td>
                <td className="text-slate-100">{d.name}</td><td><Pill tone="cyan">{d.meta.orbit_type}</Pill></td>
                <td>{d.meta.valid_rows} / {d.meta.total_rows}</td><td>{dt(d.meta.start)} → {dt(d.meta.end)}</td>
                <td>{d.meta.parameters.join(", ")}</td><td>{dt(d.uploaded_at, true)}</td>
                <td className="flex gap-2">
                  <button className={btn.ghost} onClick={() => { select(d.id); setResult(null); api.get(`/datasets/${d.id}`).then(setResult).catch((e) => toast.error(e.message)); }} data-testid={`dataset-view-${d.id}`}>View</button>
                  <button className={btn.ghost} onClick={() => api.download(`/datasets/${d.id}/original`, d.name).catch((e) => toast.error(e.message))} data-testid={`dataset-original-${d.id}`}><Download className="h-3 w-3" /> Original</button>
                  <button className={btn.danger} onClick={() => remove(d)} data-testid={`dataset-delete-${d.id}`}><Trash2 className="h-3 w-3" /></button>
                </td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : <p className="text-sm text-slate-500" data-testid="no-stored-datasets">No datasets stored for your account yet.</p>}
      </Panel>
    </div>
  );
}
