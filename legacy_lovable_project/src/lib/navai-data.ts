export type ErrorRow = { date: string; x: number | null; y: number | null; z: number | null; clock: number | null; satellite?: string | null; orbit?: number | null };
export type Row3D = ErrorRow & { orbit: number | null };
export const orbit3D = (r: ErrorRow) => typeof r.x === 'number' && typeof r.y === 'number' && typeof r.z === 'number' ? Math.sqrt(r.x ** 2 + r.y ** 2 + r.z ** 2) : null;
export const withOrbit = (rows: ErrorRow[]): Row3D[] => rows.map(r => ({ ...r, orbit: r.orbit === undefined ? orbit3D(r) : r.orbit }));
function rng(seed: number) { return () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; }; }
/** Explicit demonstration observations only; never used for real model training. */
export function makeDemoData(): ErrorRow[] {
  const r = rng(42); const start = Date.UTC(2026, 4, 1);
  return Array.from({ length: 180 }, (_, i) => {
    const t = i / 180; const n = () => (r() - 0.5) * 2;
    return { date: new Date(start + i * 86400000).toISOString().slice(0, 10),
      x: +(0.4 + 1.2 * t + 0.35 * Math.sin(i / 7) + 0.15 * n()).toFixed(3),
      y: +(-0.3 + 0.8 * t + 0.3 * Math.cos(i / 9) + 0.15 * n()).toFixed(3),
      z: +(0.2 + 0.6 * t + 0.25 * Math.sin(i / 5) + 0.12 * n()).toFixed(3),
      clock: +(0.8 + 2.1 * t + 0.4 * Math.sin(i / 6) + 0.2 * n() + (i % 47 === 0 ? 1.4 : 0)).toFixed(3) };
  });
}
export const stats = (values: (number | null | undefined)[]) => {
  const v = values.filter((n): n is number => typeof n === 'number' && Number.isFinite(n));
  if (!v.length) return { avg: null, max: null, min: null, std: null };
  const avg = v.reduce((a, b) => a + b, 0) / v.length;
  return { avg, max: Math.max(...v), min: Math.min(...v), std: Math.sqrt(v.reduce((a, b) => a + (b - avg) ** 2, 0) / v.length) };
};
export const MODELS = [
  { id: 'rf', name: 'Random Forest', desc: 'Lag-feature ensemble; chronological validation selects tree depth.' },
  { id: 'lstm', name: 'LSTM', desc: 'Scaled sequential forecasting, trained from scratch.' },
  { id: 'patchtst', name: 'PatchTST-style', desc: 'Patch transformer trained from scratch; not a pretrained checkpoint.' },
] as const;
export type Severity = 'normal' | 'warning' | 'critical';
export type Thresholds = { clockWarn: number; clockCrit: number; orbitWarn: number; orbitCrit: number; xWarn: number; xCrit: number; yWarn: number; yCrit: number; zWarn: number; zCrit: number };
export const DEFAULT_THRESHOLDS: Thresholds = { clockWarn: 2.5, clockCrit: 3.2, orbitWarn: 2, orbitCrit: 2.4, xWarn: 2, xCrit: 3, yWarn: 2, yCrit: 3, zWarn: 2, zCrit: 3 };
export const validateThresholds = (t: Thresholds) => (['clock', 'orbit', 'x', 'y', 'z'] as const).every(p => Number.isFinite(t[`${p}Warn`]) && Number.isFinite(t[`${p}Crit`]) && t[`${p}Warn`] >= 0 && t[`${p}Crit`] > t[`${p}Warn`]);
export type Alert = { id: string; date: string; category: string; parameter: 'clock' | 'orbit' | 'x' | 'y' | 'z'; value: number; severity: 'warning' | 'critical'; source: 'actual' | 'predicted' };
export function detectAlerts(rows: ErrorRow[], t: Thresholds, scope = 'demo', source: Alert['source'] = 'actual'): Alert[] {
  const out: Alert[] = [];
  if (!validateThresholds(t)) return out;
  rows.forEach((r, i) => {
    for (const p of ['clock', 'orbit', 'x', 'y', 'z'] as const) {
      const value = p === 'orbit' ? (r.orbit === undefined ? orbit3D(r) : r.orbit) : r[p];
      if (value === null || value === undefined || Math.abs(value) < t[`${p}Warn`]) continue;
      out.push({ id: `${scope}-${source}-${p}-${r.date}-${i}`, date: r.date, category: p === 'clock' ? 'Clock' : p === 'orbit' ? '3D orbit' : `${p.toUpperCase()} position`, parameter: p, value, severity: Math.abs(value) >= t[`${p}Crit`] ? 'critical' : 'warning', source });
    }
  });
  return out.reverse();
}
export const fmt = (n: number | null | undefined, d = 3) => n === null || n === undefined || !Number.isFinite(n) ? '—' : n.toFixed(d);
