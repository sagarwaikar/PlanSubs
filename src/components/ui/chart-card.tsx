import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface ChartCardProps {
  title: string;
  description?: React.ReactNode;
  icon?: LucideIcon;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}

/**
 * Consistent section/chart container: title, optional icon + description, right-side action link,
 * and a padded body. Presentation only.
 */
export function ChartCard({
  title,
  description,
  icon: Icon,
  action,
  children,
  className,
  bodyClassName,
}: ChartCardProps) {
  return (
    <section
      className={cn(
        "flex flex-col rounded-2xl border border-[#EAE5EF] bg-white shadow-[var(--memsubs-shadow-card)]",
        className
      )}
    >
      <header className="flex items-start justify-between gap-3 px-5 pt-5 pb-3 sm:px-6">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-[#18121F]">
            {Icon && <Icon className="h-4 w-4 shrink-0 text-[var(--brand-secondary,#9333EA)]" />}
            <span className="truncate">{title}</span>
          </h2>
          {description && (
            <p className="mt-0.5 text-xs leading-relaxed text-[var(--memsubs-muted,#5F5768)]">
              {description}
            </p>
          )}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </header>
      <div className={cn("flex-1 px-5 pb-5 sm:px-6 sm:pb-6", bodyClassName)}>{children}</div>
    </section>
  );
}
