import type { ErrorRow, Thresholds } from './navai-data';

export type Parameter = 'clock' | 'x' | 'y' | 'z' | 'orbit';
export type Dataset = {
  id: string; name: string; size: number; orbit_type: 'GEO' | 'MEO'; columns: string[];
  parameters: Parameter[]; units: Partial<Record<Parameter, string | null>>;
  provenance: Partial<Record<Parameter, string>>; mapping: Record<string, string>;
  total_rows: number; valid_rows: number; missing: number; invalid_values: number;
  invalid_timestamps: number; duplicates: number; dropped: number; warnings: string[];
  satellites: string[]; satellite_count: number | null; uploaded_at: string; date_order: string;
};
export type Summary = { count: number; avg: number; min: number; max: number; std: number };
export type Analysis = { dataset_id: string; satellite: string | null; rows: ErrorRow[];
  statistics: Partial<Record<Parameter, Summary | null>>; frequency_seconds: number | null; regular: boolean; warnings: string[] };
export type TrainedModel = { id: string; dataset_id: string; model: string; parameter: Parameter; satellite: string | null;
  status: 'trained'; trained_at: string; lags: number; train_observations: number; train_windows: number;
  validation_observations: number; test_observations: number; test_start: string;
  metrics: { mae: number; rmse: number; r2: number | null }; evaluation: { date: string; actual: number; predicted: number }[];
  evaluation_protocol: string; forecast_protocol: string; preprocessing: string;
  training_start: string; training_end: string; resample_seconds: number | null;
  history: { date: string; value: number }[];
};
export type Prediction = { dataset_id: string; model_id: string; model: string; parameter: Parameter;
  satellite: string | null; horizon: number; frequency_seconds: number; generated_at: string; rows: { date: string; value: number }[] };
export type Inspection = { columns: string[]; mapping: Record<string, string>; total_rows: number; preview: Record<string, unknown>[] };
export type Health = { status: string; models: { id: string; name: string; available: boolean }[] };
export type Results = { dataset: Dataset; analysis: Analysis | null; models: TrainedModel[]; predictions: Prediction[] };
export type Preferences = { thresholds: Thresholds; acknowledged: string[] };

function baseURL() {
  const configured: unknown = import.meta.env['VITE_API_BASE_URL'];
  if (typeof configured === 'string' && configured.trim()) return configured.replace(/\/$/, '');
  if (import.meta.env.DEV) return '/api/ml';
  throw new Error('Python service URL is not configured. Set VITE_API_BASE_URL to the hosted service’s /api URL.');
}
export async function requestAPI<T>(path: string, init: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch(`${baseURL()}${path}`, { ...init, credentials: 'include', signal: controller.signal });
    const content: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const message = content && typeof content === 'object' && 'error' in content && typeof content.error === 'string' ? content.error : 'Python service returned an error.';
      throw new Error(message);
    }
    if (!content) throw new Error('Python service returned an invalid response.');
    return content as T;
  } catch (error) {
    if (error instanceof TypeError || (error instanceof Error && error.name === 'AbortError')) throw new Error('Python service is offline or unreachable. Your data has not been replaced with demo data.');
    throw error;
  } finally { clearTimeout(timer); }
}
const post = <T,>(path: string, data: unknown) => requestAPI<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
const fileForm = (file: File, options?: unknown) => { const form = new FormData(); form.set('file', file); if (options) form.set('options', JSON.stringify(options)); return form; };
export const api = {
  health: () => requestAPI<Health>('/health'),
  datasets: () => requestAPI<{ datasets: Dataset[]; active_id: string | null; active_satellite: string | null }>('/datasets'),
  inspect: (file: File) => requestAPI<Inspection>('/inspect', { method: 'POST', body: fileForm(file) }),
  upload: (file: File, options: unknown) => requestAPI<{ dataset: Dataset }>('/upload', { method: 'POST', body: fileForm(file, options) }),
  remove: (id: string) => requestAPI<{ status: string }>(`/datasets/${id}`, { method: 'DELETE' }),
  analyze: (id: string, satellite: string | null) => post<Analysis>('/analyze', { dataset_id: id, satellite }),
  results: (id: string) => requestAPI<Results>(`/results?dataset_id=${id}`),
  train: (data: unknown) => post<{ id: string; status: string }>('/train', data),
  job: (id: string, dataset: string) => requestAPI<{ status: string; error?: string; result?: TrainedModel }>(`/jobs/${id}?dataset_id=${dataset}`),
  predict: (dataset: string, model: string, horizon: number) => post<Prediction>('/predict', { dataset_id: dataset, model_id: model, horizon }),
  preferences: (dataset: string) => requestAPI<Preferences | null>(`/preferences?dataset_id=${dataset}`),
  savePreferences: (dataset: string, data: Preferences) => post<{ status: string }>('/preferences', { dataset_id: dataset, ...data }),
};
export const duration = (seconds: number) => seconds % 86400 === 0 ? `${seconds / 86400} days` : seconds % 3600 === 0 ? `${seconds / 3600} hours` : `${seconds / 60} minutes`;
