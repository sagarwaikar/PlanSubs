"use client";

import React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface PaginationBarProps {
  page: number;
  pageSize: number;
  totalItems: number;
  onPageChange: (nextPage: number) => void;
  itemLabel?: string;
}

export function PaginationBar({
  page,
  pageSize,
  totalItems,
  onPageChange,
  itemLabel = "records",
}: PaginationBarProps) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (totalItems <= pageSize) return null;

  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize + 1;
  const end = Math.min(totalItems, safePage * pageSize);

  return (
    <div className="flex flex-col gap-2.5 border-t border-[var(--memsubs-border,#EAE5EF)] bg-[#FAFAFC] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-xs text-[#5F5768]">
        Showing <span className="font-semibold text-[#18121F]">{start}–{end}</span> of{" "}
        <span className="font-semibold text-[#18121F]">{totalItems}</span> {itemLabel}
      </p>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={safePage <= 1}
          onClick={() => onPageChange(safePage - 1)}
          aria-label="Previous page"
          className="min-h-11 sm:min-h-8 gap-1"
        >
          <ChevronLeft className="h-4 w-4" /> Prev
        </Button>
        <span className="px-2 text-xs font-semibold text-[#18121F]" aria-live="polite">
          Page {safePage} / {totalPages}
        </span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(safePage + 1)}
          aria-label="Next page"
          className="min-h-11 sm:min-h-8 gap-1"
        >
          Next <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
