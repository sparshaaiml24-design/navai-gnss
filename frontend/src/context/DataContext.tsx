import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useApi } from "@/lib/api";

type Ctx = {
  datasets: any[];
  selected: any | null;
  selectedId: string | null;
  select: (id: string) => void;
  refresh: () => Promise<void>;
  loading: boolean;
  error: string | null;
};

const DataContext = createContext<Ctx | null>(null);
const KEY = "navai.selectedDataset";

export function DataProvider({ children }: { children: React.ReactNode }) {
  const api = useApi();
  const [datasets, setDatasets] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(localStorage.getItem(KEY));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const list = await api.get("/datasets");
      setDatasets(list);
      setError(null);
      setSelectedId((cur) => (cur && list.some((d: any) => d.id === cur) ? cur : list[0]?.id || null));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => { if (selectedId) localStorage.setItem(KEY, selectedId); else localStorage.removeItem(KEY); }, [selectedId]);

  const selected = datasets.find((d) => d.id === selectedId) || null;
  return (
    <DataContext.Provider value={{ datasets, selected, selectedId, select: setSelectedId, refresh, loading, error }}>
      {children}
    </DataContext.Provider>
  );
}

export const useData = () => useContext(DataContext) as Ctx;
