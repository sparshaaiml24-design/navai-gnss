import React from "react";

export function OrbitDiagram({ size = 260 }: { size?: number }) {
  return (
    <svg viewBox="0 0 260 260" width={size} height={size} role="img" aria-label="Earth with MEO and GEO orbits" data-testid="orbit-diagram">
      <defs>
        <radialGradient id="earth" cx="40%" cy="35%"><stop offset="0%" stopColor="#38BDF8" /><stop offset="100%" stopColor="#0B3B66" /></radialGradient>
      </defs>
      <circle cx="130" cy="130" r="124" fill="none" stroke="#1E2C4F" strokeDasharray="3 5" />
      <circle cx="130" cy="130" r="74" fill="none" stroke="#1E2C4F" strokeDasharray="3 5" />
      <circle cx="130" cy="130" r="30" fill="url(#earth)" />
      <g className="nv-orbit" style={{ animationDuration: "14s" }}>
        <circle cx="130" cy="56" r="5" fill="#00F0FF" /><circle cx="130" cy="56" r="10" fill="none" stroke="#00F0FF" strokeOpacity="0.3" />
      </g>
      <g className="nv-orbit" style={{ animationDuration: "60s" }}>
        <rect x="125" y="2" width="10" height="10" fill="#F59E0B" />
      </g>
      <text x="168" y="62" fill="#00F0FF" fontSize="10" fontFamily="JetBrains Mono">MEO ~20 000 km</text>
      <text x="150" y="252" fill="#F59E0B" fontSize="10" fontFamily="JetBrains Mono">GEO 35 786 km</text>
      <text x="113" y="134" fill="#E2E8F0" fontSize="9" fontFamily="JetBrains Mono">Earth</text>
    </svg>
  );
}

export function XYZDiagram() {
  return (
    <svg viewBox="0 0 300 200" width="100%" height="200" role="img" aria-label="True and broadcast satellite positions with X Y Z error components">
      <line x1="40" y1="170" x2="280" y2="170" stroke="#38BDF8" /><text x="282" y="174" fill="#38BDF8" fontSize="11">X</text>
      <line x1="40" y1="170" x2="40" y2="20" stroke="#818CF8" /><text x="32" y="16" fill="#818CF8" fontSize="11">Z</text>
      <line x1="40" y1="170" x2="140" y2="110" stroke="#A78BFA" /><text x="143" y="108" fill="#A78BFA" fontSize="11">Y</text>
      <circle cx="190" cy="70" r="6" fill="#00F0FF" /><text x="200" y="66" fill="#00F0FF" fontSize="10">true position (precise orbit)</text>
      <circle cx="220" cy="95" r="6" fill="#F59E0B" /><text x="160" y="118" fill="#F59E0B" fontSize="10">broadcast position</text>
      <line x1="190" y1="70" x2="220" y2="95" stroke="#F43F5E" strokeWidth="2" strokeDasharray="4 3" />
      <text x="212" y="80" fill="#F43F5E" fontSize="10">3D error</text>
    </svg>
  );
}

export function FlowDiagram({ steps }: { steps: string[] }) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="img" aria-label={steps.join(" to ")}>
      {steps.map((s, i) => (
        <React.Fragment key={s}>
          <div className="rounded-md border border-cyan-500/30 bg-[#0B132B] px-3 py-2 font-data text-xs text-cyan-200">{s}</div>
          {i < steps.length - 1 && <span className="text-cyan-500">→</span>}
        </React.Fragment>
      ))}
    </div>
  );
}

export function RtcmFrameDiagram() {
  const parts = [["Preamble", "0xD3 · 8 bit", "#00F0FF"], ["Reserved + Length", "6 + 10 bit", "#38BDF8"], ["Payload", "msg number (12 bit) + data, 0–1023 bytes", "#818CF8"], ["CRC-24Q", "24 bit check", "#F43F5E"]];
  return (
    <div className="flex flex-wrap gap-1" role="img" aria-label="RTCM 3 frame structure">
      {parts.map(([n, d, c], i) => (
        <div key={n} className="rounded border px-3 py-2" style={{ borderColor: c, flexGrow: i === 2 ? 3 : 1 }}>
          <div className="font-data text-xs" style={{ color: c }}>{n}</div><div className="text-[11px] text-slate-400">{d}</div>
        </div>
      ))}
    </div>
  );
}
