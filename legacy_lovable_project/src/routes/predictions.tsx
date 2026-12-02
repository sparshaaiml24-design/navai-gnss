import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { BrainCircuit, Info, LoaderCircle, Play } from 'lucide-react';
import { useNavAI } from '@/lib/navai-store';
import { fmt, MODELS, withOrbit } from '@/lib/navai-data';
import { duration, type Parameter } from '@/lib/navai-api';
import { axis, chartTooltip, DataBadge, PageHeader, Panel } from '@/components/navai/ui';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
export const Route = createFileRoute('/predictions')({ head: () => ({ meta: [
 { title: 'AI Predictions – NavAI' }, { name: 'description', content: 'Train genuine Random Forest, LSTM and patch-transformer satellite error models.' },
 { property: 'og:title', content: 'AI Predictions – NavAI' }, { property: 'og:description', content: 'Real chronological evaluation and frequency-aware satellite error forecasting.' },
 { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' },
]}), component: PredictionsPage });
const metricHelp={mae:'Average absolute difference between test observations and predictions. Lower is better.',rmse:'Typical prediction error, penalising large misses more. Lower is better.',r2:'Fit compared with predicting the test mean. 1 is perfect; negative is worse than that baseline. Undefined for constant test values.'};
function PredictionsPage(){
 const {rows,dataset,isDemo,analysis,models,predictions,satellite,health,busy,trainModel,predictModel,unit}=useNavAI();
 const [horizon,setHorizon]=useState(14);const [model,setModel]=useState('rf');const [parameter,setParameter]=useState<Parameter>('clock');
 const [lags,setLags]=useState(12);const [epochs,setEpochs]=useState(40);const [resample,setResample]=useState(false);const [minutes,setMinutes]=useState(120);
 const p=dataset?.parameters.includes(parameter)?parameter:dataset?.parameters[0]??parameter;
 const trained=models.filter(m=>m.model===model&&m.parameter===p&&m.satellite===satellite&&m.lags===lags&&m.resample_seconds===(resample?minutes*60:null)).at(-1);
 const prediction=trained?predictions.find(x=>x.model_id===trained.id):undefined;
 const history=trained?.history ?? withOrbit(rows).map(r=>({date:r.date,value:r[p]}));
 const chart=[...history.map(r=>({date:r.date,actual:r.value,predicted:null as number|null})),...(prediction?.rows??[]).map(r=>({date:r.date,actual:null,predicted:r.value}))];
 const scores=MODELS.map(m=>({ ...m,result:models.filter(t=>t.model===m.id&&t.parameter===p&&t.satellite===satellite&&t.lags===lags&&t.resample_seconds===(resample?minutes*60:null)).at(-1)}));
 const comparable=scores.filter(s=>s.result&&(!trained||s.result.test_start===trained.test_start)).map(s=>({name:s.name,MAE:s.result?.metrics.mae,RMSE:s.result?.metrics.rmse}));
 const available=health?.models.find(m=>m.id===model)?.available??false;
 const seconds=prediction?.frequency_seconds??trained?.resample_seconds??analysis?.frequency_seconds;
 const selectClass='rounded-md border border-input bg-secondary px-3 py-2 text-sm text-foreground';
 return <>
  <PageHeader title="AI Predictions" subtitle={isDemo?'DEMO observations · no trained forecasts':'Uploaded satellite errors · genuine model training'} right={<DataBadge isDemo={isDemo}/>}/>
  <div className="mb-4 flex flex-wrap gap-4">
   <div className="glass flex flex-wrap items-center gap-1 rounded-lg p-1">{[7,14,30].map(h=><Button key={h} size="sm" variant={horizon===h?'default':'ghost'} onClick={()=>setHorizon(h)}>{h} observations</Button>)}</div>
   <div className="glass flex flex-wrap items-center gap-1 rounded-lg p-1">{MODELS.map(m=><Button key={m.id} size="sm" variant={model===m.id?'secondary':'ghost'} onClick={()=>setModel(m.id)}>{m.name}</Button>)}</div>
  </div>
  <div className="mb-4 flex flex-wrap items-end gap-3">
   <label className="text-xs text-muted-foreground">Parameter<select aria-label="Error parameter" value={p} className={cn('mt-1 block',selectClass)} onChange={e=>setParameter(e.target.value as Parameter)}>{(dataset?.parameters??['clock','orbit']).map(q=><option key={q} value={q}>{q==='orbit'?'3D orbit':q.toUpperCase()} ({unit(q)})</option>)}</select></label>
   <label className="text-xs text-muted-foreground">Lag observations<input aria-label="Lag observations" type="number" min={4} max={48} value={lags} onChange={e=>setLags(Number(e.target.value))} className={cn('mt-1 block w-28',selectClass)}/></label>
   {model!=='rf'&&<label className="text-xs text-muted-foreground">Epochs<input aria-label="Training epochs" type="number" min={1} max={150} value={epochs} onChange={e=>setEpochs(Number(e.target.value))} className={cn('mt-1 block w-24',selectClass)}/></label>}
   <label className="text-xs text-muted-foreground">Forecast observations<input aria-label="Forecast observations" type="number" min={1} max={120} value={horizon} onChange={e=>setHorizon(Number(e.target.value))} className={cn('mt-1 block w-32',selectClass)}/></label>
   <Button disabled={!!busy||isDemo||!dataset||!available} onClick={()=>void trainModel({model,parameter:p,lags,epochs,resample_seconds:resample?minutes*60:null})}>{busy==='Training model'?<LoaderCircle className="animate-spin"/>:<BrainCircuit/>}Train model</Button>
   <Button variant="outline" disabled={!!busy||!trained||!Number.isInteger(horizon)||horizon<1||horizon>120} onClick={()=>{if(trained)void predictModel(trained.id,horizon);}}><Play/>Generate forecast</Button>
  </div>
  {!isDemo&&<div className="mb-4 border-y border-border py-3 text-xs">
   <div className="flex flex-wrap items-center gap-3"><span className="text-muted-foreground">Sampling: {analysis?.regular&&analysis.frequency_seconds?duration(analysis.frequency_seconds):'Irregular / unavailable'}</span>
    <label className="flex items-center gap-2"><input aria-label="Explicit regularisation" type="checkbox" checked={resample} disabled={!!busy} onChange={e=>setResample(e.target.checked)}/>Explicit regularisation</label>
    {resample&&<label className="flex items-center gap-2 text-muted-foreground">Bin interval (minutes)<input aria-label="Bin interval (minutes)" type="number" min={1} max={1440} value={minutes} onChange={e=>setMinutes(Number(e.target.value))} className={cn('w-24',selectClass)}/></label>}
   </div>
   {resample&&<p className="mt-2 text-warning">Bin means; past-only forward fill for at most one missing bin; train on the longest contiguous segment. This changes the modelling input, not the uploaded measurements.</p>}
   {!available&&<p className="mt-2 text-warning">{health?'Selected model unavailable. Install optional PyTorch dependencies for neural models.':'Python service unavailable.'}</p>}
  </div>}
  <div className="grid gap-4 lg:grid-cols-2">
   <Panel title={`Future ${p} error (${unit(p)})`}>
    {!!history.length?<ResponsiveContainer width="100%" height={260}><LineChart data={chart}><CartesianGrid stroke="var(--border)" vertical={false}/><XAxis dataKey="date" {...axis} minTickGap={40}/><YAxis {...axis} width={44}/><Tooltip {...chartTooltip}/><Legend/>
      <Line dataKey="actual" name={isDemo?'Historical (DEMO)':trained?.resample_seconds?'Regularised modelling observations':'Historical observations'} stroke="var(--chart-1)" dot={false} strokeWidth={2}/>{prediction&&<Line dataKey="predicted" name={`${model} forecast`} stroke="var(--chart-2)" strokeDasharray="6 4" dot={false} strokeWidth={2}/>}</LineChart></ResponsiveContainer>:<p className="py-20 text-center text-sm text-muted-foreground">No observations selected.</p>}
    <p className="mt-2 text-xs text-muted-foreground">{prediction?`${prediction.horizon} observations · ${duration(prediction.horizon*prediction.frequency_seconds)} · Generated ${prediction.generated_at}`:'No forecast generated.'}{trained&&` · Forecast origin: ${trained.training_end}`}</p>
   </Panel>
   <Panel title="Actual vs predicted · held-out test">
    {trained?<ResponsiveContainer width="100%" height={260}><LineChart data={trained.evaluation}><CartesianGrid stroke="var(--border)" vertical={false}/><XAxis dataKey="date" {...axis} minTickGap={40}/><YAxis {...axis} width={44}/><Tooltip {...chartTooltip}/><Legend/><Line dataKey="actual" name="Test observations" stroke="var(--chart-1)" dot={false} strokeWidth={2}/><Line dataKey="predicted" name="One-step test prediction" stroke="var(--chart-2)" dot={false} strokeWidth={2}/></LineChart></ResponsiveContainer>:<p className="py-24 text-center text-sm text-muted-foreground">No trained model for this selection.</p>}
   </Panel>
  </div>
  <Panel className="mt-4" title="Model performance · chronological test">
   <div className="grid gap-4 md:grid-cols-3">{scores.map(s=><div key={s.id} className={cn('rounded-xl border p-4',model===s.id?'border-primary bg-primary/5':'border-border')}>
    <Button variant="link" className="h-auto p-0 font-display font-semibold" onClick={()=>setModel(s.id)}>{s.name}</Button><p className="mt-1 text-xs text-muted-foreground">{s.desc}</p>
    <div className="mt-3 grid grid-cols-3 gap-2 font-mono text-sm">{(['mae','rmse','r2'] as const).map(k=><div key={k}><div className="flex items-center gap-1 text-[10px] text-muted-foreground">{k==='r2'?'R²':k.toUpperCase()}<Info aria-label={metricHelp[k]} className="h-3 w-3" tabIndex={0}><title>{metricHelp[k]}</title></Info></div>{fmt(s.result?.metrics[k])}</div>)}</div>
    <div className={cn('mt-2 text-[10px] uppercase tracking-wider',s.result?'text-success':'text-warning')}>{s.result?'Trained successfully':'Not trained'}</div>
    {s.result&&<p className="mt-2 text-xs text-muted-foreground">{s.result.train_observations} train · {s.result.validation_observations} validation · {s.result.test_observations} test</p>}
   </div>)}</div>
   {!!comparable.length&&<div className="mt-5"><ResponsiveContainer width="100%" height={180}><BarChart data={comparable}><CartesianGrid stroke="var(--border)" vertical={false}/><XAxis dataKey="name" {...axis}/><YAxis {...axis}/><Tooltip {...chartTooltip}/><Legend/><Bar dataKey="MAE" fill="var(--chart-1)"/><Bar dataKey="RMSE" fill="var(--chart-2)"/></BarChart></ResponsiveContainer></div>}
   {trained&&<div className="mt-3 space-y-1 text-xs text-muted-foreground"><p>{trained.evaluation_protocol}</p><p>{trained.preprocessing} · {trained.training_start} → {trained.training_end}</p><p>{trained.forecast_protocol}{seconds?` · Interval: ${duration(seconds)}`:''}</p></div>}
  </Panel>
 </>;
}
