import React, { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useApi } from "@/lib/api";
import { useData } from "@/context/DataContext";
import { ErrorNote, Field, Loading, PageHeader, Panel, Pill } from "@/components/navai/ui";
import { axis, tooltipStyle } from "@/components/navai/charts";
import { LABELS, SHORT, duration, num } from "@/lib/format";

export default function Compare() {
  const api = useApi();
  const { datasets, loading } = useData();
  const geos = datasets.filter((d) => d.meta.orbit_type === "GEO");
  const meos = datasets.filter((d) => d.meta.orbit_type === "MEO");
  const [geo, setGeo] = useState("");
  const [meo, setMeo] = useState("");
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (!geo && geos[0]) setGeo(geos[0].id); if (!meo && meos[0]) setMeo(meos[0].id); }, [geos, meos, geo, meo]);
  useEffect(() => {
    if (!geo || !meo) return;
    setData(null); setError(null);
    api.get(`/compare?geo=${geo}&meo=${meo}`).then(setData).catch((e) => setError(e.message));
  }, [api, geo, meo]);
  const chart = useMemo(() => (data ? data.common_parameters.map((p: string) => ({ name: SHORT[p], geo_rms: data.geo.statistics[p].rms, meo_rms: data.meo.statistics[p].rms, geo_std: data.geo.statistics[p].std, meo_std: data.meo.statistics[p].std })) : []), [data]);

  if (loading) return <Loading />;
  return (
    <div data-testid="page-compare">
      <PageHeader eyebrow="GEO vs MEO" title="Orbit comparison" description="Side-by-side statistics of two uploaded datasets. Datasets may cover different periods, satellites and sampling rates, so the comparison is descriptive." />
      {(!geos.length || !meos.length) ? (
        <Panel testId="compare-missing"><p className="text-sm text-slate-400">Upload at least one GEO and one MEO dataset to compare. Currently: {geos.length} GEO, {meos.length} MEO.</p></Panel>
      ) : (
        <div className="space-y-6">
          <Panel>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="GEO dataset"><select className="nv-input" value={geo} onChange={(e) => setGeo(e.target.value)} data-testid="compare-geo-select">{geos.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
              <Field label="MEO dataset"><select className="nv-input" value={meo} onChange={(e) => setMeo(e.target.value)} data-testid="compare-meo-select">{meos.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
            </div>
          </Panel>
          <ErrorNote message={error} />
          {!data && !error && <Loading />}
          {data && (
            <>
              <Panel title="Error statistics" testId="compare-stats">
                <div className="overflow-x-auto nv-scroll"><table className="nv-table">
                  <thead><tr><th>Parameter</th><th>Unit</th><th>GEO mean</th><th>MEO mean</th><th>GEO std</th><th>MEO std</th><th>GEO RMS</th><th>MEO RMS</th><th>GEO max |v|</th><th>MEO max |v|</th></tr></thead>
                  <tbody>{data.common_parameters.map((p: string) => {
                    const g = data.geo.statistics[p], m = data.meo.statistics[p];
                    return (<tr key={p} data-testid={`compare-row-${p}`}><td className="text-slate-100">{LABELS[p]}</td><td>{data.geo.units[p] || "?"}{data.geo.units[p] !== data.meo.units[p] ? ` / ${data.meo.units[p]}` : ""}</td>
                      <td>{num(g.mean)}</td><td>{num(m.mean)}</td><td>{num(g.std)}</td><td>{num(m.std)}</td><td className="text-amber-300">{num(g.rms)}</td><td className="text-cyan-300">{num(m.rms)}</td>
                      <td>{num(Math.max(Math.abs(g.min), Math.abs(g.max)))}</td><td>{num(Math.max(Math.abs(m.min), Math.abs(m.max)))}</td></tr>);
                  })}</tbody>
                </table></div>
                <div className="mt-3 flex flex-wrap gap-2 text-xs text-slate-400">
                  <Pill>GEO: {data.geo.valid_rows} obs · median step {duration(data.geo.median_interval)}</Pill><Pill>MEO: {data.meo.valid_rows} obs · median step {duration(data.meo.median_interval)}</Pill>
                </div>
              </Panel>
              <Panel title="RMS and standard deviation by parameter" subtitle="Same units (m) for all parameters in the uploaded files" testId="compare-chart">
                <div style={{ height: 300 }}>
                  <ResponsiveContainer>
                    <BarChart data={chart}><CartesianGrid stroke="#1E293B" strokeDasharray="3 3" /><XAxis dataKey="name" {...axis} /><YAxis {...axis} width={50} />
                      <Tooltip {...tooltipStyle} formatter={(v: any) => Number(v).toPrecision(5)} cursor={{ fill: "rgba(30,44,79,0.4)" }} /><Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar dataKey="geo_rms" name="GEO RMS" fill="#F59E0B" radius={[3, 3, 0, 0]} /><Bar dataKey="meo_rms" name="MEO RMS" fill="#00F0FF" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="geo_std" name="GEO std" fill="#B45309" radius={[3, 3, 0, 0]} /><Bar dataKey="meo_std" name="MEO std" fill="#007AFF" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Panel>
              <Panel title="Model results by orbit" subtitle="Test-block metrics of models trained on each dataset" testId="compare-models">
                <div className="overflow-x-auto nv-scroll"><table className="nv-table">
                  <thead><tr><th>Orbit</th><th>Target</th><th>Model</th><th>Lags</th><th>Test N</th><th>MAE</th><th>RMSE</th><th>R²</th><th>Baseline RMSE</th><th>Result</th></tr></thead>
                  <tbody>{["geo", "meo"].flatMap((k) => data[k].models.map((m: any) => (
                    <tr key={m.id}><td>{k.toUpperCase()}</td><td>{LABELS[m.parameter]}</td><td>{(m.model_name || "Random Forest").split(" (")[0]}</td><td>{m.lags}</td><td>{m.split.test.observations}</td>
                      <td>{num(m.metrics.model.mae)}</td><td>{num(m.metrics.model.rmse)}</td><td>{num(m.metrics.model.r2, 3)}</td><td>{num(m.metrics.baseline.rmse)}</td>
                      <td>{m.rf_better_than_baseline ? <Pill tone="green">beats baseline</Pill> : <Pill tone="amber">worse</Pill>}</td></tr>)))}
                  </tbody>
                </table></div>
                {!data.geo.models.length && !data.meo.models.length && <p className="mt-2 text-sm text-slate-500">No models trained on these datasets yet.</p>}
              </Panel>
            </>
          )}
        </div>
      )}
    </div>
  );
}
