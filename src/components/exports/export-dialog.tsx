"use client";

import React, { useState } from "react";
import { CheckCircle2, Download, FileSpreadsheet, Loader2, ShieldCheck } from "lucide-react";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ExportFormat, ExportModule, ExportScope } from "@/types";

export interface ExportPresetOption {
  value: string;
  label: string;
  description?: string;
  moduleOverride?: ExportModule;
  statusFilterOverride?: string;
}

interface ExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scope: ExportScope;
  module: ExportModule;
  title: string;
  description?: string;
  totalCount: number;
  filteredCount: number;
  selectedIds?: string[];
  enableDateRange?: boolean;
  enableSourceFilter?: boolean;
  sourceOptions?: Array<{ value: string; label: string }>;
  presets?: ExportPresetOption[];
  buildPayload: (options: {
    recordScope: "all" | "filtered" | "selected";
    format: ExportFormat;
    dateFrom: string;
    dateTo: string;
    preset: string;
    sourceFilter: string;
    selectedPreset?: ExportPresetOption;
  }) => Record<string, unknown>;
}

export function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

export function ExportDialog({
  open,
  onOpenChange,
  scope,
  module,
  title,
  description,
  totalCount,
  filteredCount,
  selectedIds = [],
  enableDateRange = false,
  enableSourceFilter = false,
  sourceOptions,
  presets,
  buildPayload,
}: ExportDialogProps) {
  const hasSelection = selectedIds.length > 0;
  const hasFilterDiff = filteredCount !== totalCount;

  const [recordScope, setRecordScope] = useState<"all" | "filtered" | "selected">(() =>
    hasSelection ? "selected" : hasFilterDiff ? "filtered" : "all"
  );
  const [format, setFormat] = useState<ExportFormat>("xlsx");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [preset, setPreset] = useState(presets?.[0]?.value || "default");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const effectiveScope =
    recordScope === "selected" && !hasSelection ? "all" : recordScope;

  const handleDownload = async () => {
    setError(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      const selectedPreset = presets?.find((p) => p.value === preset);
      const payload = buildPayload({
        recordScope: effectiveScope,
        format,
        dateFrom,
        dateTo,
        preset,
        sourceFilter,
        selectedPreset,
      });

      const endpoint =
        scope === "platform"
          ? "/api/admin/exports/generate"
          : "/api/business/exports/generate";

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          module: selectedPreset?.moduleOverride || module,
          format,
          ...payload,
        }),
      });

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        setError(errBody?.error || "Export failed. Please try again.");
        return;
      }

      const blob = await res.blob();
      const fileName =
        res.headers.get("X-Export-File-Name") ||
        `MEMSUBS_${module}_${new Date().toISOString().slice(0, 10)}.${format}`;
      const exportedCount = res.headers.get("X-Export-Record-Count") || "0";

      triggerBlobDownload(blob, fileName);
      setSuccessMsg(`Downloaded ${fileName} (${exportedCount} record(s)). Logged in Export History.`);
    } catch {
      setError("Network error while generating export.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange} className="max-w-xl">
      <DialogHeader className="mb-4">
        <DialogTitle className="text-[#18121F] flex items-center gap-2">
          <FileSpreadsheet
            className="w-5 h-5"
            style={{ color: "var(--brand-primary, #581C87)" }}
          />
          {title}
        </DialogTitle>
        <DialogDescription className="text-xs text-[#716879]">
          {description ||
            "Choose scope, format, and filters. Sensitive credentials and tokens are never included."}
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-4 text-xs">
        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700 font-medium">
            {error}
          </div>
        )}
        {successMsg && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-800 font-medium flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Preset Selector (e.g. Full Directory vs Contact List, or Renewals vs Payments) */}
        {presets && presets.length > 0 && (
          <div className="space-y-1.5">
            <label className="font-semibold text-[#18121F]">Dataset / Export View</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {presets.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => setPreset(p.value)}
                  className={`rounded-xl border p-2.5 text-left transition cursor-pointer ${
                    preset === p.value
                      ? "border-[var(--brand-primary,#581C87)] bg-[var(--brand-soft,#FAF7FC)]"
                      : "border-[#EAE5EF] bg-white hover:bg-[#FAFAFC]"
                  }`}
                >
                  <div className="font-semibold text-[#18121F]">{p.label}</div>
                  {p.description && (
                    <div className="text-[11px] text-[#716879] mt-0.5">{p.description}</div>
                  )}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Scope Selector: All / Filtered / Selected */}
        <div className="space-y-1.5">
          <label className="font-semibold text-[#18121F]">Records to Export</label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setRecordScope("all")}
              className={`rounded-xl border px-3 py-2.5 text-left transition cursor-pointer ${
                effectiveScope === "all"
                  ? "border-[var(--brand-primary,#581C87)] bg-[var(--brand-soft,#FAF7FC)]"
                  : "border-[#EAE5EF] bg-white hover:bg-[#FAFAFC]"
              }`}
            >
              <div className="font-semibold text-[#18121F]">All Records</div>
              <div className="text-[11px] text-[#716879]">{totalCount} total</div>
            </button>

            <button
              type="button"
              onClick={() => setRecordScope("filtered")}
              className={`rounded-xl border px-3 py-2.5 text-left transition cursor-pointer ${
                effectiveScope === "filtered"
                  ? "border-[var(--brand-primary,#581C87)] bg-[var(--brand-soft,#FAF7FC)]"
                  : "border-[#EAE5EF] bg-white hover:bg-[#FAFAFC]"
              }`}
            >
              <div className="font-semibold text-[#18121F]">Current View</div>
              <div className="text-[11px] text-[#716879]">{filteredCount} filtered</div>
            </button>

            <button
              type="button"
              disabled={!hasSelection}
              onClick={() => setRecordScope("selected")}
              className={`rounded-xl border px-3 py-2.5 text-left transition ${
                !hasSelection
                  ? "border-[#EAE5EF] bg-[#FAFAFC] opacity-55 cursor-not-allowed"
                  : effectiveScope === "selected"
                    ? "border-[var(--brand-primary,#581C87)] bg-[var(--brand-soft,#FAF7FC)] cursor-pointer"
                    : "border-[#EAE5EF] bg-white hover:bg-[#FAFAFC] cursor-pointer"
              }`}
            >
              <div className="font-semibold text-[#18121F]">Selected Rows</div>
              <div className="text-[11px] text-[#716879]">
                {hasSelection ? `${selectedIds.length} selected` : "None selected"}
              </div>
            </button>
          </div>
        </div>

        {/* Optional Date Range */}
        {enableDateRange && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-semibold text-[#18121F]">From Date (Optional)</label>
              <Input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="h-9 text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-[#18121F]">To Date (Optional)</label>
              <Input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="h-9 text-xs"
              />
            </div>
          </div>
        )}

        {/* Optional Source Filter (e.g. Manual vs QR Attendance or Live vs Imported Payments) */}
        {enableSourceFilter && sourceOptions && sourceOptions.length > 0 && (
          <div className="space-y-1">
            <label className="font-semibold text-[#18121F]">Source Filter</label>
            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
            >
              {sourceOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* File Format Selector */}
        <div className="space-y-1.5">
          <label className="font-semibold text-[#18121F]">File Format</label>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setFormat("xlsx")}
              className={`rounded-xl border px-3 py-2.5 text-left transition cursor-pointer ${
                format === "xlsx"
                  ? "border-[var(--brand-primary,#581C87)] bg-[var(--brand-soft,#FAF7FC)]"
                  : "border-[#EAE5EF] bg-white hover:bg-[#FAFAFC]"
              }`}
            >
              <div className="font-semibold text-[#18121F]">Excel Workbook (.xlsx)</div>
              <div className="text-[11px] text-[#716879]">Styled headers &amp; summary sheets</div>
            </button>

            <button
              type="button"
              onClick={() => setFormat("csv")}
              className={`rounded-xl border px-3 py-2.5 text-left transition cursor-pointer ${
                format === "csv"
                  ? "border-[var(--brand-primary,#581C87)] bg-[var(--brand-soft,#FAF7FC)]"
                  : "border-[#EAE5EF] bg-white hover:bg-[#FAFAFC]"
              }`}
            >
              <div className="font-semibold text-[#18121F]">CSV File (.csv)</div>
              <div className="text-[11px] text-[#716879]">UTF-8 safe spreadsheet format</div>
            </button>
          </div>
        </div>

        <div className="rounded-lg border border-[#EAE5EF] bg-[#FAFAFC] px-3 py-2 text-[11px] text-[#716879] flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-600" />
          <span>
            Formula-injection protected. Passwords, QR security tokens, PINs, and internal auth IDs
            are automatically excluded.
          </span>
        </div>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)} disabled={busy}>
          Close
        </Button>
        <Button type="button" size="sm" onClick={() => void handleDownload()} disabled={busy} className="gap-1.5">
          {busy ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Generating…
            </>
          ) : (
            <>
              <Download className="w-3.5 h-3.5" /> Download {format.toUpperCase()}
            </>
          )}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
