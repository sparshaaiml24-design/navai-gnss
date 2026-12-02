import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'react';
import { useNavAI } from '@/lib/navai-store';
import { detectAlerts, fmt, type Thresholds } from '@/lib/navai-data';
import { DataBadge, PageHeader, Panel } from '@/components/navai/ui';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
export const Route = createFileRoute('/alerts')({head:()=>({meta:[
 {title:'Alerts & Monitoring – NavAI'},{name:'description',content:'Dataset-based actual and predicted satellite error alerts with configurable thresholds.'},
 {property:'og:title',content:'Alerts & Monitoring – NavAI'},{property:'og:description',content:'Threshold alerts for clock, X, Y, Z and combined 3D errors.'},
 {property:'og:type',content:'website'},{name:'twitter:card',content:'summary_large_image'},
]}),component:AlertsPage});
function AlertsPage(){
 const {rows,isDemo,dataset,thresholds,setThresholds,acknowledged,toggleAck,predictions,satellite,unit}=useNavAI();
 const [draft,setDraft]=useState<Thresholds>(thresholds);useEffect(()=>setDraft(thresholds),[thresholds]);
 const [filter,setFilter]=useState<'all'|'warning'|'critical'>('all');const [source,setSource]=useState('all');
 const all=useMemo(()=>[
  ...detectAlerts(rows,thresholds,dataset?.id??'demo'),
  ...predictions.filter(p=>p.satellite===satellite).flatMap(p=>detectAlerts(p.rows.map(r=>({date:r.date,clock:null,x:null,y:null,z:null,orbit:null,[p.parameter]:r.value})),thresholds,`${dataset?.id}-${p.model_id}`,'predicted')),
 ].sort((a,b)=>b.date.localeCompare(a.date)),[rows,thresholds,dataset,predictions,satellite]);
 const list=all.filter(a=>(filter==='all'||a.severity===filter)&&(source==='all'||a.source===source));const critical=all.filter(a=>a.severity==='critical').length;
 const overall=critical?'critical':all.length?'warning':'normal';
 return <>
  <PageHeader title="Alerts & Monitoring" subtitle={isDemo?'DEMO observation alerts':'Uploaded dataset monitoring · not a live satellite connection'} right={<DataBadge isDemo={isDemo}/>}/>
  <div className="grid gap-4 lg:grid-cols-3"><Panel title="Dataset status"><div className={cn('rounded-lg p-4 text-center font-display text-xl font-bold uppercase',overall==='critical'?'bg-destructive/15 text-destructive':overall==='warning'?'bg-warning/15 text-warning':'bg-success/15 text-success')}>{overall}</div>
   <div className="mt-3 grid grid-cols-3 text-center text-sm"><div><div className="font-mono text-lg">{all.length}</div><div className="text-xs text-muted-foreground">Total</div></div><div><div className="font-mono text-lg text-warning">{all.length-critical}</div><div className="text-xs text-muted-foreground">Warning</div></div><div><div className="font-mono text-lg text-destructive">{critical}</div><div className="text-xs text-muted-foreground">Critical</div></div></div>
  </Panel><Panel title="Thresholds · absolute error magnitude" className="lg:col-span-2"><div className="grid gap-3 sm:grid-cols-2">{(['clock','x','y','z','orbit'] as const).flatMap(p=>(['Warn','Crit'] as const).map(level=>{const key=`${p}${level}` as keyof Thresholds;const label=`${p==='orbit'?'3D orbit':p.toUpperCase()} ${level==='Warn'?'warning':'critical'} (${unit(p)})`;return <label key={key} className="text-xs text-muted-foreground">{label}<input aria-label={label} type="number" min={0} step="0.1" value={draft[key]} onChange={e=>setDraft({...draft,[key]:Number(e.target.value)})} className="mt-1 w-full rounded-md border border-input bg-secondary px-3 py-2 font-mono text-sm text-foreground"/></label>;}))}</div>
   <Button className="mt-3" size="sm" onClick={()=>setThresholds(draft)}>Save thresholds</Button>
   <p className="mt-2 text-xs text-muted-foreground">Signed errors are compared by magnitude. Critical must exceed warning. Unknown units must be confirmed before interpreting a threshold.</p>
  </Panel></div>
  <Panel className="mt-4" title="Alert log" right={<div className="flex flex-wrap items-center gap-1">{(['all','warning','critical'] as const).map(f=><Button key={f} size="sm" variant={filter===f?'default':'ghost'} className="capitalize" onClick={()=>setFilter(f)}>{f}</Button>)}<select aria-label="Alert source" value={source} onChange={e=>setSource(e.target.value)} className="ml-2 rounded-md border border-input bg-secondary px-2 py-1 text-xs"><option value="all">All sources</option><option value="actual">Actual observations</option><option value="predicted">Predicted errors</option></select></div>}>
   <div className="max-h-[480px] overflow-auto"><table className="w-full text-sm"><thead className="sticky top-0 bg-card"><tr className="text-left text-xs text-muted-foreground"><th className="px-3 py-2">Timestamp</th><th>Parameter</th><th>Source</th><th>Value</th><th>Severity</th><th>Status</th></tr></thead><tbody>{list.map(a=>{const ack=acknowledged.has(a.id);return <tr key={a.id} className="border-t border-border/50"><td className="whitespace-nowrap px-3 py-2 font-mono text-xs">{a.date}</td><td>{a.category}</td><td className={a.source==='predicted'?'text-accent':'text-primary'}>{a.source}</td><td className="whitespace-nowrap font-mono">{fmt(a.value)} {unit(a.parameter)}</td><td><span className={cn('rounded-full px-2 py-0.5 text-xs font-semibold uppercase',a.severity==='critical'?'bg-destructive/15 text-destructive':'bg-warning/15 text-warning')}>{a.severity}</span></td><td><Button variant="outline" size="sm" onClick={()=>toggleAck(a.id)} className={ack?'text-success':'text-muted-foreground'}>{ack?'Acknowledged':'Acknowledge'}</Button></td></tr>;})}
    {!list.length&&<tr><td colSpan={6} className="px-3 py-6 text-center text-muted-foreground">No alerts for this selection.</td></tr>}
   </tbody></table></div>
  </Panel>
 </>;
}
