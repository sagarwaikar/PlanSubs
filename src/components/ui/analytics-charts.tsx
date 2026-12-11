import * as React from "react";

type Point = { label: string; value: number };

export function MiniBarChart({ data, color = "#9333EA", prefix = "₹" }: { data: Point[]; color?: string; prefix?: string }) {
  const max = Math.max(...data.map((item) => item.value), 1);
  return (
    <div className="space-y-3" aria-label="Bar chart">
      <div className="flex h-40 items-end gap-2 border-b border-[#EAE5EF] px-1">
        {data.map((item, idx) => (
          <div key={`${item.label}-${idx}`} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-2 h-full">
            <span className="text-[10px] font-medium text-[#716879]">{prefix}{item.value.toLocaleString("en-IN")}</span>
            <div className="w-full max-w-10 rounded-t-md bg-[#F3EFF7]" style={{ height: `${Math.max((item.value / max) * 100, 8)}%` }}>
              <div className="h-full w-full rounded-t-md" style={{ backgroundColor: color }} />
            </div>
          </div>
        ))}
      </div>
      <div className="flex gap-2 px-1">
        {data.map((item, idx) => <span key={`${item.label}-${idx}`} className="min-w-0 flex-1 truncate text-center text-[10px] text-[#9b93a3]">{item.label}</span>)}
      </div>
    </div>
  );
}

export function MiniLineChart({ data, color = "#581C87", prefix = "₹" }: { data: Point[]; color?: string; prefix?: string }) {
  const max = Math.max(...data.map((item) => item.value), 1);
  const points = data.map((item, index) => `${(index / Math.max(data.length - 1, 1)) * 100},${100 - (item.value / max) * 78 - 10}`).join(" ");
  return (
    <div className="space-y-3" aria-label="Line chart">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="h-40 w-full overflow-visible rounded-lg bg-[#FCFAFD]">
        <line x1="0" y1="90" x2="100" y2="90" stroke="#EAE5EF" strokeWidth="0.7" />
        <line x1="0" y1="50" x2="100" y2="50" stroke="#EAE5EF" strokeWidth="0.7" strokeDasharray="2 2" />
        <polyline points={points} fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        {data.map((item, index) => { const [x, y] = points.split(" ")[index].split(","); return <circle key={`${item.label}-${index}`} cx={x} cy={y} r="1.8" fill="white" stroke={color} strokeWidth="1.2" aria-label={`${item.label}: ${prefix}${item.value.toLocaleString("en-IN")}`} />; })}
      </svg>
      <div className="flex gap-2">
        {data.map((item, idx) => <span key={`${item.label}-${idx}`} className="min-w-0 flex-1 truncate text-center text-[10px] text-[#9b93a3]">{item.label}</span>)}
      </div>
    </div>
  );
}

export function DonutChart({ values }: { values: Array<{ label: string; value: number; color: string }> }) {
  const total = Math.max(values.reduce((sum, item) => sum + item.value, 0), 1);
  const { segments } = values.reduce<{ offset: number; segments: string[] }>(
    (acc, item) => {
      const start = acc.offset;
      const end = start + (item.value / total) * 360;
      acc.segments.push(`${item.color} ${start}deg ${end}deg`);
      return { offset: end, segments: acc.segments };
    },
    { offset: 0, segments: [] }
  );
  return (
    <div className="flex flex-wrap items-center gap-5">
      <div className="relative h-28 w-28 shrink-0 rounded-full" style={{ background: `conic-gradient(${segments.join(", ")})` }}>
        <div className="absolute inset-4 flex items-center justify-center rounded-full bg-white text-center"><span className="text-lg font-semibold text-[#18121F]">{total}</span></div>
      </div>
      <div className="space-y-2">{values.map((item) => <div key={item.label} className="flex items-center gap-2 text-xs text-[#716879]"><span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: item.color }} />{item.label}<strong className="text-[#18121F]">{item.value}</strong></div>)}</div>
    </div>
  );
}
