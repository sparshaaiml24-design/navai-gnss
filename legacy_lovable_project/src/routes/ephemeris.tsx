import { createFileRoute } from '@tanstack/react-router';
import { useMemo } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useNavAI } from '@/lib/navai-store';
import { fmt, stats, withOrbit } from '@/lib/navai-data';
import { axis, chartTooltip, DataBadge, PageHeader, Panel } from '@/components/navai/ui';
import { useDateRange } from '@/components/navai/DateRange';
export const Route = createFileRoute('/ephemeris')({ head: () => ({ meta: [
 { title: 'Ephemeris Error Analysis – NavAI' }, { name: 'description', content: 'Analyse real X, Y, Z and available combined 3D position errors.' },
 { property: 'og:title', content: 'Ephemeris Error Analysis – NavAI' }, { property: 'og:description', content: 'Satellite position error components and genuine saved forecasts.' },
 { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' },
]}), component: EphemerisPage });
const AXES = [{key:'x',label:'X-axis error',color:'var(--chart-1)'},{key:'y',label:'Y-axis error',color:'var(--chart-3)'},{key:'z',label:'Z-axis error',color:'var(--chart-5)'},{key:'orbit',label:'3D orbit error',color:'var(--chart-2)'}] as const;
function EphemerisPage() {
 const {rows,isDemo,predictions,satellite,unit}=useNavAI(); const {filtered,control}=useDateRange(rows);
 const data=useMemo(()=>withOrbit(filtered),[filtered]); const prediction=predictions.filter(p=>p.parameter==='orbit' && p.satellite===satellite).at(-1);
 const compare=[...data.map(r=>({date:r.date,actual:r.orbit,predicted:null as number|null})),...(prediction?.rows??[]).map(r=>({date:r.date,actual:null,predicted:r.value}))];
 return <>
  <PageHeader title="Ephemeris Error Analysis" subtitle="3D orbit error = √(X² + Y² + Z²), only for available components with matching units." right={control}/>
  <Panel title="Error statistics" right={<DataBadge isDemo={isDemo}/>}><div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs text-muted-foreground"><th className="py-2">Component</th><th>Unit</th><th>Average</th><th>Maximum</th><th>Minimum</th><th>Std. deviation</th></tr></thead><tbody className="font-mono">
   {AXES.map(a=>{const s=stats(data.map(r=>r[a.key]));return <tr key={a.key} className="border-t border-border/50"><td className="py-2 font-sans">{a.label}</td><td>{unit(a.key)}</td><td>{fmt(s.avg)}</td><td>{fmt(s.max)}</td><td>{fmt(s.min)}</td><td>{fmt(s.std)}</td></tr>;})}
  </tbody></table></div></Panel>
  <div className="mt-4 grid gap-4 md:grid-cols-3">{AXES.slice(0,3).map(a=><Panel key={a.key} title={`${a.label} (${unit(a.key)})`}>
   {data.some(r=>r[a.key]!==null)?<ResponsiveContainer width="100%" height={180}><LineChart data={data}><CartesianGrid stroke="var(--border)" vertical={false}/><XAxis dataKey="date" {...axis} minTickGap={50}/><YAxis {...axis} width={40}/><Tooltip {...chartTooltip}/><Line dataKey={a.key} stroke={a.color} dot={false} strokeWidth={2} connectNulls={false}/></LineChart></ResponsiveContainer>:<p className="py-16 text-center text-xs text-muted-foreground">Component unavailable.</p>}
  </Panel>)}</div>
  <Panel className="mt-4" title={`Combined 3D orbit error – historical vs predicted (${unit('orbit')})`}>
   {data.some(r=>r.orbit!==null)?<ResponsiveContainer width="100%" height={320}><LineChart data={compare}><CartesianGrid stroke="var(--border)" vertical={false}/><XAxis dataKey="date" {...axis} minTickGap={40}/><YAxis {...axis} width={40}/><Tooltip {...chartTooltip}/><Legend/>
    <Line dataKey="actual" name={isDemo?'Historical 3D error (DEMO)':'Historical 3D error'} stroke="var(--chart-2)" dot={false} strokeWidth={2}/>
    {prediction&&<Line dataKey="predicted" name={`${prediction.model} forecast`} stroke="var(--chart-1)" strokeDasharray="6 4" dot={false} strokeWidth={2}/>}</LineChart></ResponsiveContainer>:<p className="py-16 text-center text-sm text-muted-foreground">3D error unavailable: X, Y and Z with confirmed matching position units are required.</p>}
  </Panel>
 </>;
}
