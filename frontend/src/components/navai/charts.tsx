import React from "react";
import { Brush, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, ReferenceLine } from "recharts";
import { dt } from "@/lib/format";

export const axis = { stroke: "#334155", tick: { fill: "#94A3B8", fontSize: 11, fontFamily: "JetBrains Mono, monospace" } };
export const tooltipStyle = {
  contentStyle: { backgroundColor: "#0B132B", borderColor: "#1E2C4F", borderRadius: 6, color: "#F1F5F9", fontFamily: "JetBrains Mono, monospace", fontSize: 12 },
  labelStyle: { color: "#94A3B8" },
};

type LineDef = { key: string; name: string; color: string; dashed?: boolean; width?: number; dots?: boolean };

export function TimeChart({ data, lines, unit, height = 320, brush = false, testId, refX }: { data: any[]; lines: LineDef[]; unit?: string; height?: number; brush?: boolean; testId?: string; refX?: string }) {
  return (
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
              strokeDasharray={l.dashed ? "5 4" : undefined} dot={l.dots ? { r: 2 } : false} connectNulls isAnimationActive={false} />
          ))}
          {brush && <Brush dataKey="date" height={22} stroke="#00F0FF" fill="#0B132B" travellerWidth={8} tickFormatter={(v) => dt(v)} />}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
