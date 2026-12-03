import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { Download, FileSpreadsheet, FileText, Loader2 } from "lucide-react";
import { useApi } from "@/lib/api";
import { useData } from "@/context/DataContext";
import { ErrorNote, Loading, NoDataset, PageHeader, Panel, Pill } from "@/components/navai/ui";
import { LABELS, dt } from "@/lib/format";

function DownloadRow({ id, title, desc, path, file, icon: Icon = FileSpreadsheet, disabled = false }: any) {
  const api = useApi();
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try { await api.download(path, file); toast.success(`${title} downloaded`); } catch (e: any) { toast.error(`${title}: ${e.message}`); } finally { setBusy(false); }
  };
  return (
    <div className="flex items-center justify-between gap-4 border-b border-[#142247] py-3 last:border-0">
      <div className="flex items-start gap-3">
        <Icon className="mt-0.5 h-5 w-5 text-cyan-400" />
        <div><p className="text-sm text-slate-100">{title}</p><p className="text-xs text-slate-500">{desc}</p></div>
      </div>
      <button disabled={busy || disabled} onClick={go} data-testid={`download-${id}`}
        className="inline-flex items-center gap-1.5 rounded-md border border-cyan-500/30 bg-[#142247] px-3 py-1.5 text-xs text-cyan-300 transition-colors hover:bg-[#1C3063] disabled:opacity-40">
        {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" />} Download
      </button>
    </div>
  );
}

export default function Reports() {
  const api = useApi();
  const { selected, loading } = useData();
  const [models, setModels] = useState<any[]>([]);
  const [preds, setPreds] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!selected) return;
    Promise.all([api.get(`/models?dataset_id=${selected.id}`), api.get(`/predictions?dataset_id=${selected.id}`)])
      .then(([m, p]) => { setModels(m); setPreds(p); }).catch((e) => setError(e.message));
  }, [api, selected]);
  if (loading) return <Loading />;
  if (!selected) return <><PageHeader eyebrow="Reports" title="Reports & downloads" /><NoDataset /></>;
  const p = selected.meta.parameters;
  return (
    <div data-testid="page-reports">
      <PageHeader eyebrow="Reports" title="Reports & downloads" description={`Files are generated on demand by the Python backend for [${selected.meta.orbit_type}] ${selected.name}.`} />
      <ErrorNote message={error} />
      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="Dataset & analysis" testId="reports-dataset">
          <DownloadRow id="consolidated-report" title="Consolidated GEO + MEO report (PDF)" desc="All datasets: statistics side by side and every model's test metrics" icon={FileText}
            path="/reports/consolidated.pdf" file="navai_consolidated.pdf" />
          <DownloadRow id="demo-handout" title="Examiner demo handout (PDF, 1 page)" desc="Demo script with your latest real dataset, fair-comparison and live NTRIP metrics" icon={FileText}
            path="/reports/demo-handout.pdf" file="navai_demo_handout.pdf" />
          <DownloadRow id="pdf-report" title="Full PDF report" desc="Summary, clock & ephemeris statistics with charts, model metrics and forecasts" icon={FileText}
            path={`/reports/${selected.id}/report.pdf`} file="navai_report.pdf" />
          <DownloadRow id="dataset-summary" title="Dataset analysis summary (CSV)" desc="Validation counts, column mapping, statistics and warnings" path={`/reports/${selected.id}/summary.csv`} file="summary.csv" />
          <DownloadRow id="clock-analysis" title="Clock error analysis (CSV)" desc="Timestamped clock errors, rolling mean, statistics and trend" path={`/reports/${selected.id}/clock.csv`} file="clock.csv" disabled={!p.includes("clock")} />
          <DownloadRow id="ephemeris-analysis" title="Ephemeris error analysis (CSV)" desc="X/Y/Z errors, 3D position error and statistics" path={`/reports/${selected.id}/ephemeris.csv`} file="ephemeris.csv" disabled={!p.some((x: string) => ["x", "y", "z"].includes(x))} />
          <DownloadRow id="original-file" title="Original uploaded file" desc="Byte-for-byte copy of the uploaded CSV" path={`/datasets/${selected.id}/original`} file={selected.name} />
        </Panel>
        <Panel title="Models & predictions" testId="reports-models">
          <DownloadRow id="metrics" title="Model evaluation metrics (CSV)" desc={`MAE, RMSE, R² for each model and the baseline · ${models.length} model(s)`} path={`/reports/metrics.csv?dataset_id=${selected.id}`} file="metrics.csv" disabled={!models.length} />
          {models.map((m) => (
            <DownloadRow key={m.id} id={`evaluation-${m.id}`} title={`Test predictions · ${LABELS[m.parameter]} · ${(m.model_name || "Random Forest").split(" (")[0]}`} desc={`Trained ${dt(m.trained_at, true)} · actual vs RF vs baseline`}
              path={`/reports/models/${m.id}/evaluation.csv`} file="evaluation.csv" />
          ))}
          {preds.map((f) => (
            <DownloadRow key={f.id} id={`prediction-${f.id}`} title={`Forecast · ${LABELS[f.parameter]} (${f.horizon} steps)`} desc={`Generated ${dt(f.generated_at, true)} · model-generated`}
              path={`/reports/predictions/${f.id}.csv`} file="forecast.csv" />
          ))}
          {!models.length && <p className="pt-3 text-sm text-slate-500">Train a model to unlock evaluation and prediction downloads.</p>}
          <div className="pt-3"><Pill tone="amber">forecast files are model-generated</Pill></div>
          <p className="pt-2 text-xs text-slate-500">Charts: every time-series chart has an “SVG” button to download it as an image.</p>
        </Panel>
      </div>
    </div>
  );
}
