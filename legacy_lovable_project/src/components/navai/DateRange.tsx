import { useMemo, useState } from "react";
import type { ErrorRow } from "@/lib/navai-data";
import { Button } from '@/components/ui/button';

export function useDateRange(rows: ErrorRow[]) {
  const first = rows[0]?.date.slice(0,10) ?? "";
  const last = rows[rows.length - 1]?.date.slice(0,10) ?? "";
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const f = from && from >= first && from <= last ? from : first;
  const t = to && to >= first && to <= last ? to : last;
  const filtered = useMemo(() => rows.filter((r) => r.date.slice(0,10) >= f && r.date.slice(0,10) <= t), [rows, f, t]);
  const control = (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <label className="text-muted-foreground">From</label>
      <input type="date" value={f} min={first} max={last} onChange={(e) => setFrom(e.target.value)} className="rounded-md border border-input bg-secondary px-2 py-1 text-foreground" />
      <label className="text-muted-foreground">To</label>
      <input type="date" value={t} min={first} max={last} onChange={(e) => setTo(e.target.value)} className="rounded-md border border-input bg-secondary px-2 py-1 text-foreground" />
      <Button variant="outline" size="sm" onClick={() => { setFrom(""); setTo(""); }}>Reset</Button>
    </div>
  );
  return { filtered, control };
}
