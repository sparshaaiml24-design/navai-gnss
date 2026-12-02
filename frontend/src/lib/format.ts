export const LABELS: Record<string, string> = {
  clock: "Satellite clock error",
  x: "X-axis ephemeris error",
  y: "Y-axis ephemeris error",
  z: "Z-axis ephemeris error",
  orbit: "3D position error",
};
export const SHORT: Record<string, string> = { clock: "Clock", x: "X", y: "Y", z: "Z", orbit: "3D" };
export const COLORS: Record<string, string> = {
  clock: "#00F0FF", x: "#38BDF8", y: "#818CF8", z: "#A78BFA", orbit: "#F43F5E",
  predicted: "#F59E0B", actual: "#00F0FF", baseline: "#94A3B8", forecast: "#F59E0B",
};

export function num(v: any, digits = 4) {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  const a = Math.abs(v);
  if (a !== 0 && (a < 1e-3 || a >= 1e5)) return v.toExponential(2);
  return Number(v).toFixed(digits);
}

export const unitOf = (u: any) => (u ? u : "unknown unit");

export function dt(iso: string, withYear = false) {
  if (!iso) return "—";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  const base = `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  return withYear ? `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC` : base;
}

export function duration(seconds: number | null) {
  if (!seconds && seconds !== 0) return "—";
  if (seconds >= 86400) return `${(seconds / 86400).toFixed(1)} d`;
  if (seconds >= 3600) return `${Math.floor(seconds / 3600)} h ${Math.round((seconds % 3600) / 60)} min`;
  if (seconds >= 60) return `${Math.round(seconds / 60)} min`;
  return `${seconds} s`;
}
