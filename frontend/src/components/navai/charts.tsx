import React, { useRef } from "react";
import { Download } from "lucide-react";
import { Brush, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, ReferenceLine } from "recharts";
import { dt } from "@/lib/format";

export const axis = { stroke: "#334155", tick: { fill: "#94A3B8", fontSize: 11, fontFamily: "JetBrains Mono, monospace" } };
export const tooltipStyle = {
  contentStyle: { backgroundColor: "#0B132B", borderColor: "#1E2C4F", borderRadius: 6, color: "#F1F5F9", fontFamily: "JetBrains Mono, monospace", fontSize: 12 },
  labelStyle: { color: "#94A3B8" },
};

type LineDef = { key: string; name: string; color: string; dashed?: boolean; width?: number; dots?: boolean };

export function downloadSvg(container: HTMLElement | null, name: string) {
  // Skip legend icons (also svg.recharts-surface); export the main chart surface.
  const svg = (Array.from(container?.querySelectorAll("svg.recharts-surface") || []) as SVGSVGElement[])
    .find((s) => !s.closest(".recharts-legend-wrapper")) || null;
  if (!svg) return;
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  const bg = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  bg.setAttribute("width", "100%"); bg.setAttribute("height", "100%"); bg.setAttribute("fill", "#0B132B");
  clone.insertBefore(bg, clone.firstChild);
  const url = URL.createObjectURL(new Blob([clone.outerHTML], { type: "image/svg+xml" }));
  const a = document.createElement("a");
  a.href = url; a.download = `${name}.svg`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function TimeChart({ data, lines, unit, height = 320, brush = false, testId, refX }: { data: any[]; lines: LineDef[]; unit?: string; height?: number; brush?: boolean; testId?: string; refX?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div className="relative" ref={ref}>
    <button onClick={() => downloadSvg(ref.current, `navai_${testId || "chart"}`)} title="Download chart as SVG" data-testid={`${testId || "chart"}-svg-download`}
      className="absolute right-1 top-0 z-10 inline-flex items-center gap-1 rounded border border-slate-700 bg-[#0B132B]/80 px-1.5 py-0.5 font-data text-[10px] text-slate-400 transition-colors hover:text-cyan-300">
      <Download className="h-3 w-3" /> SVG
    </button>
    <div style={{ width: "100%", height }} data-testid={testId}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 16, left: 4, bottom: 4 }}>
          <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" />
          <XAxis dataKey="date" {...axis} tickFormatter={(v) => dt(v)} minTickGap={40} />
          <YAxis {...axis} domain={["auto", "auto"]} width={64} tickFormatter={(v) => Number(v).toPrecision(3)}
            label={unit ? { value: unit, angle: -90, position: "insideLeft", fill: "#64748B", fontSize: 11 } : undefined} />
          <Tooltip {...tooltipStyle} labelFormatter={(v) => dt(v as string, true)} formatter={(v: any, n: any) => [v === null || v === undefined ? "—" : `${Number(v).toPrecision(6)} ${unit || ""}`, n]} />
          <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8, color: "#94A3B8" }} />
          {refX && <ReferenceLine x={refX} stroke="#F59E0B" strokeDasharray="4 4" label={{ value: "forecast →", fill: "#F59E0B", fontSize: 11, position: "insideTopRight" }} />}
          {lines.map((l) => (
            <Line key={l.key} type="monotone" dataKey={l.key} name={l.name} stroke={l.color} strokeWidth={l.width || 1.6}
              strokeDasharray={l.dashed ? "5 4" : undefined} dot={l.dots ? { r: 2 } : false} connectNulls isAnimationActive={data.length < 400} animationDuration={600} />
          ))}
          {brush && <Brush dataKey="date" height={22} stroke="#00F0FF" fill="#0B132B" travellerWidth={8} tickFormatter={(v) => dt(v)} />}
        </LineChart>
      </ResponsiveContainer>
    </div>
    </div>
  );
}
