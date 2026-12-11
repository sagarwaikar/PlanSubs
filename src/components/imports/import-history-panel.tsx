"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Download, FileSpreadsheet, History, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { ImportJobRecord, ImportType } from "@/types";

interface ImportHistoryPanelProps {
  type?: ImportType;
  refreshKey?: number;
  compact?: boolean;
}

export function ImportHistoryPanel({ type, refreshKey = 0, compact = false }: ImportHistoryPanelProps) {
  const [jobs, setJobs] = useState<ImportJobRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = type ? `?type=${encodeURIComponent(type)}` : "";
      const res = await fetch(`/api/business/imports/history${qs}`, { cache: "no-store" });
      if (!res.ok) {
        setError("Could not load import history.");
        return;
      }
      const data = await res.json();
      setJobs(Array.isArray(data?.jobs) ? data.jobs : []);
    } catch {
      setError("Network error while loading import history.");
    } finally {
      setLoading(false);
    }
  }, [type]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadHistory();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadHistory, refreshKey]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#18121F]">
          <History className="w-4 h-4" style={{ color: "var(--brand-primary, #581C87)" }} />
          <span>
            {type
              ? `Recent ${
                  type === "members"
                    ? "Member"
                    : type === "member_payments"
                      ? "Historical Payment"
                      : "Lead"
                } Imports`
              : "Import History (Members, Leads & Payments)"}
          </span>
        </div>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => void loadHistory()}
          className="h-7 px-2 text-xs gap-1"
          disabled={loading}
        >
          <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} /> Refresh
        </Button>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-8 text-xs text-[#716879] gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading import history…
        </div>
      ) : jobs.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#EAE5EF] bg-[#FAFAFC] py-8 px-4 text-center">
          <FileSpreadsheet className="w-7 h-7 mx-auto text-[#C4B5D4] mb-1.5" />
          <p className="text-xs font-semibold text-[#18121F]">No imports recorded yet</p>
          <p className="text-[11px] text-[#716879] mt-0.5">
            Completed Excel and CSV imports will appear here with downloadable error reports.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#EAE5EF]">
          <Table>
            <TableHeader>
              <TableRow className="bg-[#FAFAFC]">
                {!type && <TableHead className="text-[11px]">Type</TableHead>}
                <TableHead className="text-[11px]">File & Date</TableHead>
                <TableHead className="text-[11px]">Imported By</TableHead>
                <TableHead className="text-[11px] text-center">Total</TableHead>
                <TableHead className="text-[11px] text-center">Imported</TableHead>
                <TableHead className="text-[11px] text-center">Skipped</TableHead>
                <TableHead className="text-[11px] text-center">Failed</TableHead>
                <TableHead className="text-[11px] text-right">Error Report</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {jobs.slice(0, compact ? 10 : 30).map((job) => {
                const hasIssues = (job.error_report?.length || 0) > 0 || job.failed_rows > 0 || job.skipped_rows > 0;
                return (
                  <TableRow key={job.id}>
                    {!type && (
                      <TableCell>
                        <Badge variant="secondary" className="text-[10px] capitalize">
                          {job.import_type}
                        </Badge>
                      </TableCell>
                    )}
                    <TableCell>
                      <div className="text-xs font-semibold text-[#18121F] max-w-[200px] truncate" title={job.file_name}>
                        {job.file_name}
                      </div>
                      <div className="text-[11px] text-[#716879]">
                        {new Date(job.created_at).toLocaleString("en-IN", {
                          dateStyle: "medium",
                          timeStyle: "short",
                        })}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs text-[#18121F] whitespace-nowrap">
                      {job.imported_by_name}
                    </TableCell>
                    <TableCell className="text-xs text-center font-medium">{job.total_rows}</TableCell>
                    <TableCell className="text-xs text-center font-semibold text-emerald-700">
                      {job.imported_rows}
                      {job.updated_rows > 0 && (
                        <span className="text-[10px] text-blue-700 ml-1">(+{job.updated_rows} upd)</span>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-center font-medium text-amber-700">
                      {job.skipped_rows}
                    </TableCell>
                    <TableCell className="text-xs text-center font-medium text-rose-700">
                      {job.failed_rows}
                    </TableCell>
                    <TableCell className="text-right">
                      {hasIssues ? (
                        <a
                          href={`/api/business/imports/${encodeURIComponent(job.id)}/error-report?format=xlsx`}
                          download
                        >
                          <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-[11px] gap-1">
                            <Download className="w-3 h-3" /> Report
                          </Button>
                        </a>
                      ) : (
                        <Badge variant="success" className="text-[10px]">
                          Clean
                        </Badge>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
