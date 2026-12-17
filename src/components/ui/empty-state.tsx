import React from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  actionHref?: string;
  secondaryLabel?: string;
  onSecondaryAction?: () => void;
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondaryAction,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--memsubs-border,#EAE5EF)] bg-[#FAFAFC] px-6 py-10 text-center",
        className
      )}
    >
      {icon && (
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--brand-soft-border,#E5DAF1)] bg-[var(--brand-soft,#F3EFF7)] text-[var(--brand-primary,#581C87)]">
          {icon}
        </div>
      )}
      <h3 className="text-sm font-semibold text-[#18121F]">{title}</h3>
      <p className="mt-1 max-w-sm text-xs leading-relaxed text-[#5F5768]">{description}</p>
      {(actionLabel || secondaryLabel) && (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
          {actionLabel && onAction && (
            <Button type="button" size="sm" onClick={onAction} className="min-h-11 sm:min-h-9">
              {actionLabel}
            </Button>
          )}
          {secondaryLabel && onSecondaryAction && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onSecondaryAction}
              className="min-h-11 sm:min-h-9"
            >
              {secondaryLabel}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
