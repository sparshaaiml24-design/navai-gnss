import { createFileRoute } from '@tanstack/react-router';
import { useMemo } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowDown, ArrowUp, Sigma } from 'lucide-react';
import { useNavAI } from '@/lib/navai-store';
import { fmt, stats } from '@/lib/navai-data';
import { axis, chartTooltip, DataBadge, PageHeader, Panel, StatCard } from '@/components/navai/ui';
import { useDateRange } from '@/components/navai/DateRange';
export const Route = createFileRoute('/clock')({ head: () => ({ meta: [
 { title: 'Clock Error Analysis – NavAI' }, { name: 'description', content: 'Real uploaded satellite clock error statistics and time-series analysis.' },
 { property: 'og:title', content: 'Clock Error Analysis – NavAI' }, { property: 'og:description', content: 'Analyse precomputed or source-derived satellite clock errors.' },
 { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' },
]}), component: ClockPage });
function ClockPage() {
 const { rows, isDemo, dataset, predictions, satellite, unit } = useNavAI(); const { filtered, control } = useDateRange(rows);
 const s = stats(filtered.map(r=>r.clock)); const u=unit('clock');
 const prediction = predictions.filter(p=>p.parameter==='clock' && p.satellite===satellite).at(-1);
 const chart=useMemo(()=>[...filtered.map(r=>({date:r.date,actual:r.clock,predicted:null as number|null})),...(prediction?.rows ?? []).map(r=>({date:r.date,actual:null,predicted:r.value}))],[filtered,prediction]);
 return <>
  <PageHeader title="Satellite Clock Error Analysis" subtitle={isDemo?'DEMO clock error observations':`Uploaded dataset · ${dataset?.provenance.clock ?? 'No clock parameter available'}`} right={control}/>
  <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
   <StatCard label="Average" value={fmt(s.avg)} unit={u} icon={Sigma}/><StatCard label="Maximum" value={fmt(s.max)} unit={u} icon={ArrowUp} tone="destructive"/>
   <StatCard label="Minimum" value={fmt(s.min)} unit={u} icon={ArrowDown} tone="success"/><StatCard label="Standard deviation" value={fmt(s.std)} unit={u} icon={Sigma} tone="accent"/>
  </div>
  <Panel className="mt-4" title={`Historical vs predicted clock error (${u})`} right={<DataBadge isDemo={isDemo}/> }>
   {filtered.some(r=>r.clock!==null)?<ResponsiveContainer width="100%" height={340}><LineChart data={chart}>
    <CartesianGrid stroke="var(--border)" vertical={false}/><XAxis dataKey="date" {...axis} minTickGap={40}/><YAxis {...axis} width={44}/><Tooltip {...chartTooltip}/><Legend/>
    <Line dataKey="actual" name={isDemo?'Historical (DEMO)':'Historical (uploaded)'} stroke="var(--chart-1)" dot={false} strokeWidth={2} connectNulls={false}/>
    {prediction && <Line dataKey="predicted" name={`${prediction.model} forecast`} stroke="var(--chart-2)" strokeDasharray="6 4" dot={false} strokeWidth={2}/>}
   </LineChart></ResponsiveContainer>:<p className="py-16 text-center text-sm text-muted-foreground">No clock observations in this range.</p>}
   <p className="mt-3 text-xs text-muted-foreground">{filtered.length} observations in range{prediction ? ` · Forecast generated ${prediction.generated_at}`:' · No trained forecast available'}</p>
  </Panel>
 </>;
}
