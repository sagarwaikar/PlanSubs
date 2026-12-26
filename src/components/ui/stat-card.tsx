import * as React from "react";
import { cn } from "@/lib/utils";
import { AnimatedProgressBar } from "@/components/ui/motion-primitives";

export type StatCardTone = "brand" | "emerald" | "amber" | "rose" | "blue";

export interface StatCardProps {
  label: string;
  value: React.ReactNode;
  subtitle?: React.ReactNode;
  icon: React.ReactNode;
  tone?: StatCardTone;
  progressPercent?: number;
  highlight?: boolean;
  action?: React.ReactNode;
  className?: string;
}

const TONE_STYLES: Record<
  StatCardTone,
  {
    card: string;
    highlightCard: string;
    accentBar: string;
    iconWrap: string;
    value: string;
    bar: string;
    track: string;
  }
> = {
  brand: {
    card: "border-[#E6DDF0] bg-white hover:border-[#C9B0E3] hover:shadow-[var(--memsubs-shadow-card-hover)]",
    highlightCard:
      "border-[#C9B0E3] bg-[#FAF7FC] ring-1 ring-[#E5DAF1] hover:shadow-[var(--memsubs-shadow-card-hover)]",
    accentBar: "bg-[var(--brand-primary,#581C87)]",
    iconWrap:
      "bg-[var(--brand-soft,#F3EFF7)] text-[var(--brand-primary,#581C87)] ring-1 ring-[var(--brand-soft-border,#E5DAF1)]",
    value: "text-[#18121F]",
    bar: "bg-[var(--brand-primary,#581C87)]",
    track: "bg-[#F3EFF7]",
  },
  emerald: {
    card: "border-emerald-200/80 bg-white hover:border-emerald-300 hover:shadow-[var(--memsubs-shadow-card-hover)]",
    highlightCard:
      "border-emerald-300 bg-emerald-50/40 ring-1 ring-emerald-200 hover:shadow-[var(--memsubs-shadow-card-hover)]",
    accentBar: "bg-emerald-600",
    iconWrap: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",
    value: "text-[#18121F]",
    bar: "bg-emerald-600",
    track: "bg-emerald-100/70",
  },
  amber: {
    card: "border-amber-200/90 bg-white hover:border-amber-300 hover:shadow-[var(--memsubs-shadow-card-hover)]",
    highlightCard:
      "border-amber-300 bg-amber-50/45 ring-1 ring-amber-200 hover:shadow-[var(--memsubs-shadow-card-hover)]",
    accentBar: "bg-amber-500",
    iconWrap: "bg-amber-50 text-amber-700 ring-1 ring-amber-200",
    value: "text-amber-950",
    bar: "bg-amber-500",
    track: "bg-amber-100/70",
  },
  rose: {
    card: "border-rose-200/90 bg-white hover:border-rose-300 hover:shadow-[var(--memsubs-shadow-card-hover)]",
    highlightCard:
      "border-rose-300 bg-rose-50/45 ring-1 ring-rose-200 shadow-[0_8px_24px_-12px_rgba(225,29,72,0.22)] hover:shadow-[0_12px_28px_-12px_rgba(225,29,72,0.3)]",
    accentBar: "bg-rose-600",
    iconWrap: "bg-rose-100/80 text-rose-700 ring-1 ring-rose-200",
    value: "text-rose-950",
    bar: "bg-rose-600",
    track: "bg-rose-100/70",
  },
  blue: {
    card: "border-blue-200/80 bg-white hover:border-blue-300 hover:shadow-[var(--memsubs-shadow-card-hover)]",
    highlightCard:
      "border-blue-300 bg-blue-50/40 ring-1 ring-blue-200 hover:shadow-[var(--memsubs-shadow-card-hover)]",
    accentBar: "bg-blue-600",
    iconWrap: "bg-blue-50 text-blue-700 ring-1 ring-blue-200",
    value: "text-blue-950",
    bar: "bg-blue-600",
    track: "bg-blue-100/70",
  },
};

export function StatCard({
  label,
  value,
  subtitle,
  icon,
  tone = "brand",
  progressPercent,
  highlight = false,
  action,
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
        "relative flex flex-col justify-between overflow-hidden rounded-xl border p-4 shadow-[var(--memsubs-shadow-card)] transition-all duration-200 sm:p-5",
        highlight ? styles.highlightCard : styles.card,
        className
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "absolute inset-x-0 top-0",
          highlight ? "h-1" : "h-[3px]",
          styles.accentBar
        )}
      />

      <div>
        <div className="flex items-start justify-between gap-3 pt-0.5">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.07em] text-[#5F5768]">
              {label}
            </p>
            <div
              className={cn(
                "mt-2 text-2xl font-bold leading-tight tracking-[-0.03em] tabular-nums sm:text-[28px]",
                styles.value
              )}
            >
              {value}
            </div>
          </div>
          <div
            className={cn(
              "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl shadow-2xs",
              styles.iconWrap
            )}
          >
            {icon}
          </div>
        </div>

        {subtitle && (
          <div className="mt-2.5 text-xs font-medium text-[#5F5768] leading-snug">{subtitle}</div>
        )}
      </div>

      {(clampedProgress !== null || action) && (
        <div className="mt-3.5 space-y-2.5">
          {clampedProgress !== null && (
            <AnimatedProgressBar
              percent={clampedProgress}
              barClassName={styles.bar}
              trackClassName={styles.track}
            />
          )}
          {action && <div>{action}</div>}
        </div>
      )}
    </div>
  );
}
