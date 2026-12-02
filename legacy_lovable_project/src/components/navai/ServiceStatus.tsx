import { Activity, AlertCircle, CheckCircle2, LoaderCircle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useNavAI } from '@/lib/navai-store';
import { cn } from '@/lib/utils';
export function ServiceStatus() {
  const { connection, busy, error, success, refresh, dataset, satellite, selectDataset } = useNavAI();
  return <div className="mb-5 space-y-2 text-xs">
    <div className="flex flex-wrap items-center gap-2 text-muted-foreground"><Activity className={cn('h-3.5 w-3.5', connection==='online'?'text-success':'text-warning')}/>
      <span>Python service: <span className={connection==='online'?'text-success':'text-warning'}>{connection}</span></span>
      <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Retry Python connection" title="Refresh connection and datasets" disabled={!!busy} onClick={()=>void refresh()}><RefreshCw/></Button>
      {dataset && <span className="border-l border-border pl-2">{dataset.orbit_type} · {dataset.valid_rows} observations</span>}
      {dataset && dataset.satellites.length>1 && <select aria-label="Selected satellite" value={satellite ?? ''} disabled={!!busy} onChange={e=>void selectDataset(dataset,e.target.value)} className="rounded-md border border-input bg-secondary px-2 py-1 text-foreground">{dataset.satellites.map(s=><option key={s}>{s}</option>)}</select>}
      {busy && <span role="status" className="ml-auto flex items-center gap-2 text-primary"><LoaderCircle className="h-4 w-4 animate-spin"/>{busy}…</span>}
    </div>
    {error && <div role="alert" className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-destructive"><AlertCircle className="h-4 w-4 shrink-0"/>{error}</div>}
    {success && !error && <div role="status" className="flex items-center gap-2 text-success"><CheckCircle2 className="h-4 w-4"/>{success}</div>}
  </div>;
}
