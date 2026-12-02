import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DEFAULT_THRESHOLDS, makeDemoData, validateThresholds, type ErrorRow, type Thresholds } from './navai-data';
import { api, type Analysis, type Dataset, type Health, type Prediction, type TrainedModel } from './navai-api';

type Ctx = {
  rows: ErrorRow[]; isDemo: boolean; dataset: Dataset | null; datasets: Dataset[]; analysis: Analysis | null;
  health: Health | null; connection: 'checking' | 'online' | 'offline'; busy: string | null; error: string | null;
  success: string | null; models: TrainedModel[]; predictions: Prediction[]; satellite: string | null;
  thresholds: Thresholds; setThresholds: (t: Thresholds) => void; acknowledged: Set<string>; toggleAck: (id: string) => void;
  refresh: () => Promise<void>; selectDataset: (d: Dataset, satellite?: string | null) => Promise<void>;
  removeDataset: (id: string) => Promise<void>; demoMode: () => void;
  trainModel: (options: { model: string; parameter: string; lags: number; epochs: number; resample_seconds: number | null }) => Promise<void>;
  predictModel: (model: string, horizon: number) => Promise<void>; setError: (message: string | null) => void;
  setBusy: (message: string | null) => void; unit: (parameter: string) => string;
};
const C = createContext<Ctx | null>(null);
const message = (error: unknown) => error instanceof Error ? error.message : 'Operation failed.';
export function NavAIProvider({ children }: { children: ReactNode }) {
  const [demo] = useState(makeDemoData); const [isDemo, setDemo] = useState(true);
  const [dataset, setDataset] = useState<Dataset | null>(null); const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [analysis, setAnalysis] = useState<Analysis | null>(null); const [health, setHealth] = useState<Health | null>(null);
  const [connection, setConnection] = useState<Ctx['connection']>('checking'); const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null); const [success, setSuccess] = useState<string | null>(null);
  const [models, setModels] = useState<TrainedModel[]>([]); const [predictions, setPredictions] = useState<Prediction[]>([]);
  const [satellite, setSatellite] = useState<string | null>(null); const [thresholds, setT] = useState(DEFAULT_THRESHOLDS);
  const [acknowledged, setAck] = useState<Set<string>>(new Set()); const generation = useRef(0);
  const selectDataset = async (d: Dataset, selected: string | null = d.satellites[0] ?? null) => {
    const version = ++generation.current;
    setDemo(false); setDataset(d); setSatellite(selected); setAnalysis(null); setModels([]); setPredictions([]);
    setAck(new Set()); setT(DEFAULT_THRESHOLDS); setBusy('Analyzing dataset'); setError(null); setSuccess(null);
    try {
      const [a, r, prefs] = await Promise.all([api.analyze(d.id, selected), api.results(d.id), api.preferences(d.id)]);
      if (version !== generation.current) return;
      setAnalysis(a); setModels(r.models); setPredictions(r.predictions);
      if (prefs) { setT(prefs.thresholds); setAck(new Set(prefs.acknowledged)); }
      setConnection('online'); setSuccess('Dataset analysis complete.');
    } catch (e) { if (version === generation.current) setError(message(e)); }
    finally { if (version === generation.current) setBusy(null); }
  };
  const refresh = async () => {
    setConnection('checking');
    try { const h = await api.health(); setHealth(h); setConnection('online'); const d = await api.datasets(); setDatasets(d.datasets); setError(null); }
    catch (e) { setConnection('offline'); setError(message(e)); }
  };
  useEffect(() => { let live = true;
    void (async () => {
      try { const h = await api.health(); const d = await api.datasets(); if (!live) return; setHealth(h); setConnection('online'); setDatasets(d.datasets);
        const latest = d.datasets.find(x => x.id === d.active_id) ?? d.datasets.sort((a,b) => b.uploaded_at.localeCompare(a.uploaded_at))[0]; if (latest) await selectDataset(latest, d.active_id === latest.id ? d.active_satellite : latest.satellites[0] ?? null);
      } catch (e) { if (live) { setConnection('offline'); setError(message(e)); } }
    })(); return () => { live = false; };
  }, []);
  const savePrefs = (t: Thresholds, ack: Set<string>) => { if (dataset && !isDemo) void api.savePreferences(dataset.id, { thresholds: t, acknowledged: [...ack] }).catch(e => setError(message(e))); };
  const setThresholds = (t: Thresholds) => { if (!validateThresholds(t)) { setError('Thresholds must be finite and non-negative, with critical above warning.'); return; } setError(null); setT(t); savePrefs(t, acknowledged); };
  const toggleAck = (id: string) => { const next = new Set(acknowledged); if (next.has(id)) next.delete(id); else next.add(id); setAck(next); savePrefs(thresholds, next); };
  const removeDataset = async (id: string) => {
    setBusy('Removing dataset'); setError(null);
    try { await api.remove(id); const d = await api.datasets(); setDatasets(d.datasets);
      if (dataset?.id === id) { generation.current++; setDataset(null); setAnalysis(null); setModels([]); setPredictions([]); setDemo(false); setAck(new Set()); }
      setSuccess('Dataset, models and results removed.');
    } catch (e) { setError(message(e)); } finally { setBusy(null); }
  };
  const trainModel: Ctx['trainModel'] = async options => {
    if (!dataset || isDemo) { setError('Upload and select a real dataset before training.'); return; }
    setBusy('Training model'); setError(null); setSuccess(null); const version = generation.current;
    try { const job = await api.train({ dataset_id: dataset.id, satellite, ...options });
      for (let i = 0; i < 600; i++) {
        await new Promise(resolve => setTimeout(resolve, 1000)); const status = await api.job(job.id, dataset.id);
        if (version !== generation.current) return;
        if (status.status === 'failed') throw new Error(status.error ?? 'Training failed.');
        if (status.status === 'trained' && status.result) { const r = await api.results(dataset.id); setModels(r.models); setSuccess('Model trained and genuine test metrics saved.'); return; }
      } throw new Error('Training is still running. Refresh results later; the model is not labelled trained yet.');
    } catch (e) { setError(message(e)); } finally { if (version === generation.current) setBusy(null); }
  };
  const predictModel: Ctx['predictModel'] = async (id, horizon) => {
    if (!dataset || isDemo) return;
    setBusy('Generating forecast'); setError(null); const version = generation.current;
    try { const prediction = await api.predict(dataset.id, id, horizon); if (version !== generation.current) return;
      setPredictions(p => [...p.filter(x => x.model_id !== id), prediction]); setSuccess('Forecast generated and saved.');
    } catch (e) { setError(message(e)); } finally { if (version === generation.current) setBusy(null); }
  };
  const value: Ctx = { rows: isDemo ? demo : (analysis?.rows ?? []).map(r => ({ ...r, clock: r.clock ?? null, x: r.x ?? null, y: r.y ?? null, z: r.z ?? null, orbit: r.orbit ?? null })),
    isDemo, dataset, datasets, analysis, health, connection, busy, error, success, models, predictions, satellite,
    thresholds, setThresholds, acknowledged, toggleAck, refresh, selectDataset, removeDataset,
    demoMode: () => { generation.current++; setDemo(true); setDataset(null); setAnalysis(null); setModels([]); setPredictions([]); setAck(new Set()); setT(DEFAULT_THRESHOLDS); setBusy(null); setError(null); setSuccess(null); },
    trainModel, predictModel, setError, setBusy, unit: p => isDemo ? 'm' : dataset?.units[p as keyof Dataset['units']] ?? 'unit unknown' };
  const memoized = useMemo(() => value, [isDemo, dataset, datasets, analysis, health, connection, busy, error, success, models, predictions, satellite, thresholds, acknowledged]);
  return <C.Provider value={memoized}>{children}</C.Provider>;
}
export function useNavAI() { const c = useContext(C); if (!c) throw new Error('useNavAI outside provider'); return c; }
