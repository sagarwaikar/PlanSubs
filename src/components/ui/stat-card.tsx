import * as React from "react";
import { cn } from "@/lib/utils";

export type StatCardTone = "brand" | "emerald" | "amber" | "rose";

export interface StatCardProps {
  label: string;
  value: React.ReactNode;
  subtitle?: React.ReactNode;
  icon: React.ReactNode;
  tone?: StatCardTone;
  progressPercent?: number;
  className?: string;
}

const TONE_STYLES: Record<
  StatCardTone,
  {
    card: string;
    iconWrap: string;
    value: string;
    bar: string;
  }
> = {
  brand: {
    card: "border-[#EAE5EF] bg-white hover:border-[#D8C9E8]",
    iconWrap: "bg-[#F3EFF7] text-[#581C87] ring-1 ring-[#E5DAF1]",
    value: "text-[#18121F]",
    bar: "bg-[#581C87]",
  },
  emerald: {
    card: "border-[#EAE5EF] bg-white hover:border-emerald-200",
    iconWrap: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70",
    value: "text-[#18121F]",
    bar: "bg-emerald-600",
  },
  amber: {
    card: "border-amber-200/80 bg-white hover:border-amber-300",
    iconWrap: "bg-amber-50 text-amber-700 ring-1 ring-amber-200/80",
    value: "text-amber-950",
    bar: "bg-amber-500",
  },
  rose: {
    card: "border-rose-200/80 bg-white hover:border-rose-300",
    iconWrap: "bg-rose-50 text-rose-700 ring-1 ring-rose-200/80",
    value: "text-rose-950",
    bar: "bg-rose-600",
  },
};

export function StatCard({
  label,
  value,
  subtitle,
  icon,
  tone = "brand",
  progressPercent,
  className,
}: StatCardProps) {
  const styles = TONE_STYLES[tone];
  const clampedProgress =
    typeof progressPercent === "number"
      ? Math.max(0, Math.min(100, Math.round(progressPercent)))
      : null;

  return (
    <div
      className={cn(
        "rounded-xl border p-4 shadow-[var(--memsubs-shadow-card)] transition-shadow duration-200 sm:p-5",
        styles.card,
        className
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#5F5768]">
            {label}
          </p>
          <div
            className={cn(
              "mt-2 text-2xl font-bold leading-tight tracking-[-0.04em] tabular-nums sm:text-[26px]",
              styles.value
            )}
          >
            {value}
          </div>
        </div>
        <div
          className={cn(
            "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl",
            styles.iconWrap
          )}
        >
          {icon}
        </div>
      </div>

      {subtitle && (
        <div className="mt-2.5 text-xs text-[#5F5768] leading-snug">{subtitle}</div>
      )}

      {clampedProgress !== null && (
        <div className="mt-3.5 h-1.5 w-full overflow-hidden rounded-full bg-[#F3EFF7]">
          <div
            className={cn("h-full rounded-full transition-all duration-300", styles.bar)}
            style={{ width: `${clampedProgress}%` }}
          />
        </div>
      )}
    </div>
  );
}
