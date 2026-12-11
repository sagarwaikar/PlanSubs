"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Download, History, Loader2, RefreshCw } from "lucide-react";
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
import type { ExportLogRecord, ExportScope } from "@/types";

interface ExportHistoryPanelProps {
  scope: ExportScope;
  refreshKey?: number;
}

export function ExportHistoryPanel({ scope, refreshKey = 0 }: ExportHistoryPanelProps) {
  const [logs, setLogs] = useState<ExportLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const endpoint =
        scope === "platform"
          ? "/api/admin/exports/history"
          : "/api/business/exports/history";
      const res = await fetch(endpoint, { cache: "no-store" });
      if (!res.ok) {
        setError("Could not load export history.");
        return;
      }
      const data = await res.json();
      setLogs(Array.isArray(data?.logs) ? data.logs : []);
    } catch {
      setError("Network error while loading export history.");
    } finally {
      setLoading(false);
    }
  }, [scope]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadLogs();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadLogs, refreshKey]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#18121F]">
          <History className="w-4 h-4" style={{ color: "var(--brand-primary, #581C87)" }} />
          <span>
            {scope === "platform" ? "Platform Export Audit Log" : "Recent Export History"}
          </span>
        </div>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => void loadLogs()}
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
          <Loader2 className="w-4 h-4 animate-spin" /> Loading export history…
        </div>
      ) : logs.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#EAE5EF] bg-[#FAFAFC] py-8 px-4 text-center">
          <Download className="w-7 h-7 mx-auto text-[#C4B5D4] mb-1.5" />
          <p className="text-xs font-semibold text-[#18121F]">No exports recorded yet</p>
          <p className="text-[11px] text-[#716879] mt-0.5">
            Every Excel or CSV export generated in this workspace is logged here automatically.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#EAE5EF]">
          <Table>
            <TableHeader>
              <TableRow className="bg-[#FAFAFC]">
                <TableHead className="text-[11px]">Report / Module</TableHead>
                <TableHead className="text-[11px]">File Name</TableHead>
                <TableHead className="text-[11px] text-center">Format</TableHead>
                <TableHead className="text-[11px] text-center">Rows</TableHead>
                <TableHead className="text-[11px]">Exported By</TableHead>
                <TableHead className="text-[11px] text-right">Date &amp; Time</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {logs.slice(0, 20).map((log) => (
                <TableRow key={log.id}>
                  <TableCell>
                    <div className="text-xs font-semibold text-[#18121F]">{log.report_name}</div>
                    <div className="text-[10px] uppercase tracking-wider text-[#716879]">
                      {log.module.replace(/_/g, " ")}
                    </div>
                  </TableCell>
                  <TableCell className="text-xs font-mono text-[#716879] max-w-[200px] truncate" title={log.file_name}>
                    {log.file_name}
                  </TableCell>
                  <TableCell className="text-center">
                    <Badge variant="secondary" className="text-[10px] uppercase">
                      .{log.file_format}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs text-center font-semibold text-[#18121F]">
                    {log.record_count}
                  </TableCell>
                  <TableCell className="text-xs text-[#18121F] whitespace-nowrap">
                    {log.exported_by_name}
                  </TableCell>
                  <TableCell className="text-right text-[11px] text-[#716879] whitespace-nowrap">
                    {new Date(log.created_at).toLocaleString("en-IN", {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
