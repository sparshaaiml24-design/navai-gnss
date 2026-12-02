import { createFileRoute } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import { CheckCircle2, FileSpreadsheet, LoaderCircle, Trash2, UploadCloud } from 'lucide-react';
import { useNavAI } from '@/lib/navai-store';
import { api, type Inspection } from '@/lib/navai-api';
import { DataBadge, PageHeader, Panel } from '@/components/navai/ui';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
export const Route = createFileRoute('/upload')({ head: () => ({ meta: [
  { title: 'Upload Dataset – NavAI' }, { name: 'description', content: 'Upload and validate GEO/MEO satellite error CSVs with explicit column mapping.' },
  { property: 'og:title', content: 'Upload Dataset – NavAI' }, { property: 'og:description', content: 'Process real satellite error observations with Python.' },
  { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' },
] }), component: UploadPage });
const selectClass = 'mt-1 w-full rounded-md border border-input bg-secondary px-3 py-2 text-sm text-foreground';
function UploadPage() {
  const { dataset, datasets, analysis, isDemo, busy, setBusy, setError, refresh, selectDataset, removeDataset, demoMode } = useNavAI();
  const [drag, setDrag] = useState(false); const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null); const [inspection, setInspection] = useState<Inspection | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({}); const [orbit, setOrbit] = useState('GEO');
  const [dateOrder, setDateOrder] = useState('day-first'); const [units, setUnits] = useState<Record<string, string>>({});
  const handle = async (f: File | undefined) => {
    if (!f || busy) return; setError(null); setInspection(null); setFile(null);
    if (!f.name.toLowerCase().endsWith('.csv')) { setError('Only .csv files are supported.'); return; }
    setBusy('Inspecting CSV');
    try { const result = await api.inspect(f); setInspection(result); setMapping(result.mapping); setFile(f); setUnits({}); }
    catch (e) { setError(e instanceof Error ? e.message : 'CSV inspection failed.'); } finally { setBusy(null); }
  };
  const upload = async () => {
    if (!file) return; setBusy('Processing CSV'); setError(null);
    try { const result = await api.upload(file, { orbit_type: orbit, date_order: dateOrder, mapping, units });
      setFile(null); setInspection(null); await refresh(); await selectDataset(result.dataset);
    } catch (e) { setError(e instanceof Error ? e.message : 'Upload failed.'); } finally { setBusy(null); }
  };
  const mappingSelect = (key: string, label: string) => <label key={key} className="text-xs text-muted-foreground">{label}
    <select aria-label={label} className={selectClass} value={mapping[key] ?? ''} onChange={e => setMapping({ ...mapping, [key]: e.target.value })}>
      <option value="">Not supplied</option>{inspection?.columns.map(c => <option key={c} value={c}>{c}</option>)}
    </select></label>;
  return <>
    <PageHeader title="Upload Dataset" subtitle="GEO & MEO uploaded observations" right={<DataBadge isDemo={isDemo} />} />
    <div className="mb-4 flex flex-wrap items-end gap-3">
      <label className="text-xs text-muted-foreground">Orbit type<select aria-label="Orbit type" className={selectClass} value={orbit} onChange={e=>setOrbit(e.target.value)}><option>GEO</option><option>MEO</option></select></label>
      <label className="text-xs text-muted-foreground">Date order<select aria-label="Date order" className={selectClass} value={dateOrder} onChange={e=>setDateOrder(e.target.value)}><option value="day-first">Day–month–year</option><option value="month-first">Month–day–year</option><option value="iso">ISO (year–month–day)</option></select></label>
      <Button variant="outline" disabled={!!busy} onClick={demoMode}>Demo mode</Button>
    </div>
    <input ref={input} type="file" accept=".csv" aria-label="Upload CSV" className="hidden" onChange={e=>void handle(e.target.files?.[0])} />
    <div onDragOver={e=>{e.preventDefault();setDrag(true);}} onDragLeave={()=>setDrag(false)} onDrop={e=>{e.preventDefault();setDrag(false);void handle(e.dataTransfer.files[0]);}}
      className={cn('glass flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed p-10 text-center',drag && 'border-primary bg-primary/5')}>
      <UploadCloud className="h-12 w-12 text-primary" /><div className="font-display text-lg font-semibold">{file?.name ?? 'Drag & drop your CSV here'}</div>
      <Button variant="outline" disabled={!!busy} onClick={()=>input.current?.click()}><FileSpreadsheet />Browse CSV</Button>
    </div>
    {inspection && <Panel className="mt-4" title={`Column mapping · ${inspection.total_rows} rows`}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{mappingSelect('date','Timestamp')}{mappingSelect('satellite','Satellite ID (optional)')}
        {(['clock','x','y','z'] as const).map(p=>mappingSelect(p,`${p === 'clock' ? 'Clock' : p.toUpperCase()} error`))}</div>
      <details className="mt-4 text-sm"><summary className="cursor-pointer text-primary">Raw / modelled parameter pairs</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">{(['clock','x','y','z'] as const).flatMap(p=>[mappingSelect(`${p}_raw`,`${p.toUpperCase()} raw`),mappingSelect(`${p}_modelled`,`${p.toUpperCase()} modelled`)])}</div>
      </details>
      <div className="mt-4 grid gap-3 sm:grid-cols-4">{(['clock','x','y','z'] as const).map(p=><label key={p} className="text-xs text-muted-foreground">{p.toUpperCase()} unit
        <select aria-label={`${p} unit`} className={selectClass} value={units[p] ?? ''} onChange={e=>setUnits({...units,[p]:e.target.value})}><option value="">From header / unknown</option>{['m','km','cm','mm','ns','us','s'].map(u=><option key={u}>{u}</option>)}</select></label>)}</div>
      <Button className="mt-4" disabled={!!busy || !mapping['date']} onClick={()=>void upload()}>{busy ? <LoaderCircle className="animate-spin"/>:<UploadCloud/>}Process & upload</Button>
    </Panel>}
    {!!datasets.length && <Panel className="mt-4" title="Uploaded datasets"><div className="space-y-2">{datasets.map(d=><div key={d.id} className="flex flex-wrap items-center gap-3 border-b border-border py-2">
      <FileSpreadsheet className="h-5 w-5 shrink-0 text-primary"/><Button variant="link" className="min-w-0 max-w-full whitespace-normal break-all text-left" disabled={!!busy} onClick={()=>void selectDataset(d)}>{d.name}</Button>
      <span className="text-xs text-muted-foreground">{d.orbit_type} · {d.valid_rows} observations {dataset?.id===d.id && '· Active'}</span>
      <Button className="ml-auto" size="icon" variant="ghost" disabled={!!busy} aria-label={`Remove ${d.name}`} title="Remove dataset and saved models" onClick={()=>{if(window.confirm(`Remove ${d.name} and all its models and results?`))void removeDataset(d.id);}}><Trash2/></Button>
    </div>)}</div></Panel>}
    {dataset && <>
      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[['Rows',dataset.total_rows],['Columns',dataset.columns.length],['Missing values (rows)',dataset.missing],['Duplicate rows removed',dataset.duplicates],['Invalid timestamps',dataset.invalid_timestamps],['Invalid parameter rows',dataset.invalid_values],['Valid observations',dataset.valid_rows],['Removed rows',dataset.dropped]].map(([k,v])=><div key={k} className="glass rounded-xl p-4"><div className="text-xs text-muted-foreground">{k}</div><div className="mt-1 font-mono text-2xl">{v}</div></div>)}</div>
      <Panel className="mt-4" title="Preprocessing status"><ul className="grid gap-2 text-sm md:grid-cols-2">{['CSV stored safely','Timestamp parsing and sorting complete',`${dataset.parameters.length} available parameters`,`${dataset.date_order} date interpretation`].map(s=><li key={s} className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-success"/>{s}</li>)}</ul>
        <ul className="mt-4 space-y-2 text-xs text-warning">{(analysis?.warnings ?? dataset.warnings).map(w=><li key={w}>{w}</li>)}</ul></Panel>
      <Panel className="mt-4" title="Dataset preview (first 10 observations)"><div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b border-border text-left text-xs text-muted-foreground"><th className="px-3 py-2">Timestamp</th>{dataset.parameters.map(p=><th key={p} className="px-3 py-2">{p} ({dataset.units[p] ?? 'unit unknown'})</th>)}</tr></thead><tbody className="font-mono">{analysis?.rows.slice(0,10).map((r,i)=><tr key={i} className="border-b border-border/50"><td className="whitespace-nowrap px-3 py-2">{r.date}</td>{dataset.parameters.map(p=><td key={p} className="px-3 py-2">{r[p] ?? '—'}</td>)}</tr>)}</tbody></table></div></Panel>
    </>}
  </>;
}
