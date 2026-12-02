import { useEffect, useState } from "react";
import { useApi } from "@/lib/api";

export function useAnalysis(datasetId: string | null, kind: "clock" | "ephemeris") {
  const api = useApi();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!datasetId) return;
    setLoading(true); setError(null);
    api.get(`/analysis/${datasetId}/${kind}`).then(setData).catch((e) => { setError(e.message); setData(null); }).finally(() => setLoading(false));
  }, [api, datasetId, kind]);
  return { data, error, loading };
}

export function withTrend(rows: any[], key: string, trend: any) {
  if (!trend || !rows.length) return rows;
  const t0 = new Date(rows[0].date).getTime();
  return rows.map((r) => ({ ...r, [`${key}_trend`]: trend.intercept + trend.slope_per_hour * ((new Date(r.date).getTime() - t0) / 3600000) }));
}
