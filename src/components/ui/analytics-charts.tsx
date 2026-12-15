import * as React from "react";

type Point = { label: string; value: number };

export function MiniBarChart({
  data,
  color = "#581C87",
  prefix = "₹",
}: {
  data: Point[];
  color?: string;
  prefix?: string;
}) {
  const max = Math.max(...data.map((item) => item.value), 1);

  return (
    <div className="space-y-3" aria-label="Bar chart">
      <div className="relative flex h-48 items-end gap-2.5 border-b border-[#EAE5EF] px-2 pt-6">
        {/* Subtle horizontal reference gridlines */}
        <div className="pointer-events-none absolute inset-x-0 top-6 bottom-0 flex flex-col justify-between">
          <div className="border-t border-dashed border-[#EAE5EF]/80" />
          <div className="border-t border-dashed border-[#EAE5EF]/80" />
          <div className="border-t border-dashed border-[#EAE5EF]/80" />
          <div />
        </div>

        {data.map((item, idx) => {
          const pct = Math.max((item.value / max) * 100, item.value > 0 ? 10 : 4);
          return (
            <div
              key={`${item.label}-${idx}`}
              className="group relative z-10 flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-2"
            >
              <span className="rounded-md bg-[#FAFAFC] px-1.5 py-0.5 text-[10px] font-semibold text-[#5F5768] tabular-nums transition-colors group-hover:bg-[#F3EFF7] group-hover:text-[#581C87]">
                {prefix}
                {item.value.toLocaleString("en-IN")}
              </span>
              <div
                className="w-full max-w-11 overflow-hidden rounded-t-xl bg-[#F3EFF7] transition-transform duration-200 group-hover:-translate-y-0.5"
                style={{ height: `${pct}%` }}
              >
                <div
                  className="h-full w-full rounded-t-xl transition-opacity duration-200 group-hover:opacity-90"
                  style={{
                    background: `linear-gradient(180deg, #9333EA 0%, ${color} 100%)`,
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex gap-2.5 px-2">
        {data.map((item, idx) => (
          <span
            key={`${item.label}-${idx}`}
            className="min-w-0 flex-1 truncate text-center text-[11px] font-medium text-[#5F5768]"
          >
            {item.label}
          </span>
        ))}
      </div>
    </div>
  );
}

export function MiniLineChart({
  data,
  color = "#581C87",
  prefix = "₹",
}: {
  data: Point[];
  color?: string;
  prefix?: string;
}) {
  const max = Math.max(...data.map((item) => item.value), 1);
  const points = data
    .map(
      (item, index) =>
        `${(index / Math.max(data.length - 1, 1)) * 100},${100 - (item.value / max) * 78 - 10}`
    )
    .join(" ");

  return (
    <div className="space-y-3" aria-label="Line chart">
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="h-44 w-full overflow-visible rounded-xl bg-[#FCFAFD]"
      >
        <line x1="0" y1="90" x2="100" y2="90" stroke="#EAE5EF" strokeWidth="0.7" />
        <line
          x1="0"
          y1="50"
          x2="100"
          y2="50"
          stroke="#EAE5EF"
          strokeWidth="0.7"
          strokeDasharray="2 2"
        />
        <polyline
          points={points}
          fill="none"
          stroke={color}
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {data.map((item, index) => {
          const [x, y] = points.split(" ")[index].split(",");
          return (
            <circle
              key={`${item.label}-${index}`}
              cx={x}
              cy={y}
              r="2"
              fill="white"
              stroke={color}
              strokeWidth="1.3"
              aria-label={`${item.label}: ${prefix}${item.value.toLocaleString("en-IN")}`}
            />
          );
        })}
      </svg>
      <div className="flex gap-2">
        {data.map((item, idx) => (
          <span
            key={`${item.label}-${idx}`}
            className="min-w-0 flex-1 truncate text-center text-[11px] font-medium text-[#5F5768]"
          >
            {item.label}
          </span>
        ))}
      </div>
    </div>
  );
}

export function DonutChart({
  values,
}: {
  values: Array<{ label: string; value: number; color: string }>;
}) {
  const rawTotal = values.reduce((sum, item) => sum + item.value, 0);
  const safeTotal = Math.max(rawTotal, 1);
  const { segments } = values.reduce<{ offset: number; segments: string[] }>(
    (acc, item) => {
      const start = acc.offset;
      const end = start + (item.value / safeTotal) * 360;
      acc.segments.push(`${item.color} ${start}deg ${end}deg`);
      return { offset: end, segments: acc.segments };
    },
    { offset: 0, segments: [] }
  );

  return (
    <div className="flex flex-col sm:flex-row items-center gap-5">
      <div
        className="relative h-32 w-32 shrink-0 rounded-full shadow-inner"
        style={{
          background:
            rawTotal > 0 ? `conic-gradient(${segments.join(", ")})` : "#EAE5EF",
        }}
      >
        <div className="absolute inset-[18px] flex flex-col items-center justify-center rounded-full bg-white text-center shadow-xs">
          <span className="text-xl font-bold leading-none text-[#18121F] tabular-nums">
            {rawTotal}
          </span>
          <span className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-[#5F5768]">
            Total
          </span>
        </div>
      </div>

      <div className="w-full flex-1 space-y-2">
        {values.map((item) => {
          const share = rawTotal > 0 ? Math.round((item.value / rawTotal) * 100) : 0;
          return (
            <div
              key={item.label}
              className="flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-xs transition-colors hover:bg-[#FAFAFC]"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: item.color }}
                />
                <span className="truncate font-medium text-[#5F5768]">{item.label}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0 tabular-nums">
                <strong className="text-[#18121F]">{item.value}</strong>
                <span className="w-8 text-right text-[11px] text-[#5F5768]">{share}%</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
