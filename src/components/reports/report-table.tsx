"use client";

import React, { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Loader2, Search } from "lucide-react";
import { Input } from "@/components/ui/input";

interface ReportTableProps {
  reportKey: string;
  localData: Record<string, unknown>;
  dateFrom: string;
  dateTo: string;
  statusFilter: string;
  modeFilter: string;
  planFilter: string;
  memberId: string;
  transactionTypeFilter: string;
  attendanceStatusFilter: string;
  attendanceSourceFilter: string;
  leadSourceFilter: string;
  recordView: string;
  search: string;
  onSearchChange: (value: string) => void;
  sortBy: string;
  sortDir: "asc" | "desc";
  onSortChange: (column: string, direction: "asc" | "desc") => void;
}

interface ReportResult {
  columns: string[];
  rows: Array<Record<string, unknown>>;
  total: number;
  pageSize: number;
  possibleTruncation: boolean;
  summary?: { amount: number; count: number; liveAmount: number; importedAmount: number };
}

export function ReportTable({
  reportKey,
  localData,
  dateFrom,
  dateTo,
  statusFilter,
  modeFilter,
  planFilter,
  memberId,
  transactionTypeFilter,
  attendanceStatusFilter,
  attendanceSourceFilter,
  leadSourceFilter,
  recordView,
  search,
  onSearchChange,
  sortBy,
  sortDir,
  onSortChange,
}: ReportTableProps) {
  const filterKey = JSON.stringify([
    reportKey,
    dateFrom,
    dateTo,
    statusFilter,
    modeFilter,
    planFilter,
    memberId,
    transactionTypeFilter,
    attendanceStatusFilter,
    attendanceSourceFilter,
    leadSourceFilter,
    recordView,
    search,
  ]);
  const [pagination, setPagination] = useState({ filterKey: "", page: 1 });
  const page = pagination.filterKey === filterKey ? pagination.page : 1;
  const requestKey = `${filterKey}:${page}`;
  const [resultState, setResultState] = useState<{ requestKey: string; data: ReportResult } | null>(null);
  const [errorState, setErrorState] = useState<{ requestKey: string; message: string } | null>(null);
  const result = resultState?.requestKey === requestKey ? resultState.data : null;
  const error = errorState?.requestKey === requestKey ? errorState.message : null;
  const loading = !result && !error;

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetch("/api/business/reports/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          reportKey,
          localData,
          page,
          pageSize: 25,
          search,
          sortBy,
          sortDir,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          statusFilter,
          modeFilter,
          planFilter,
          memberId,
          transactionTypeFilter,
          attendanceStatusFilter,
          attendanceSourceFilter,
          leadSourceFilter,
          recordView,
        }),
      })
        .then(async (response) => {
          if (!response.ok) throw new Error("Could not load report data.");
          return response.json() as Promise<ReportResult>;
        })
        .then((data) => {
          if (!controller.signal.aborted) {
            setErrorState(null);
            setResultState({ requestKey, data });
          }
        })
        .catch((reason: unknown) => {
          if (controller.signal.aborted || (reason instanceof DOMException && reason.name === "AbortError")) {
            return;
          }
          setErrorState({
            requestKey,
            message: reason instanceof Error ? reason.message : "Could not load report data.",
          });
        });
    }, search.trim() ? 250 : 0);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    requestKey,
    reportKey,
    localData,
    page,
    search,
    sortBy,
    sortDir,
    dateFrom,
    dateTo,
    statusFilter,
    modeFilter,
    planFilter,
    memberId,
    transactionTypeFilter,
    attendanceStatusFilter,
    attendanceSourceFilter,
    leadSourceFilter,
    recordView,
  ]);

  const pageCount = useMemo(
    () => Math.max(1, Math.ceil((result?.total || 0) / (result?.pageSize || 25))),
    [result]
  );

  const toggleSort = (column: string) => {
    onSortChange(column, sortBy === column && sortDir === "asc" ? "desc" : "asc");
  };

  return (
    <div className="space-y-3">
      {result?.summary && (
        <div className="flex flex-wrap gap-x-6 gap-y-1 rounded-xl bg-[#F8F4FB] px-4 py-3 text-sm text-[#342A3E]">
          <span><strong>{result.summary.count.toLocaleString()}</strong> matching transactions</span>
          <span>Total amount: <strong>₹{result.summary.amount.toLocaleString("en-IN")}</strong></span>
          <span>WAIKORA live: <strong>₹{result.summary.liveAmount.toLocaleString("en-IN")}</strong></span>
          <span>Imported history: <strong>₹{result.summary.importedAmount.toLocaleString("en-IN")}</strong></span>
        </div>
      )}
      {result?.possibleTruncation && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800" role="status">
          This data source reached the 10,000-record safety limit. Narrow the filters; older matching records may not be included.
        </p>
      )}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9B93A3]" />
          <Input
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Search records"
            className="h-9 bg-white pl-8 text-xs"
            aria-label="Search report records"
          />
        </div>
        <span className="text-xs text-[#716879]">
          {result?.total.toLocaleString() ?? 0} matching record{result?.total === 1 ? "" : "s"}
        </span>
      </div>
      {loading ? (
        <div className="flex items-center justify-center gap-2 py-10 text-xs text-[#716879]">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading report data…
        </div>
      ) : error ? (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</div>
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border border-[#EAE5EF] bg-white">
            <table className="min-w-full text-left text-xs">
              <thead className="bg-[#F8F4FB] text-[10px] uppercase tracking-wide text-[#716879]">
                <tr>
                  {(result?.columns || []).map((column) => (
                    <th key={column} className="whitespace-nowrap px-3 py-2 font-semibold">
                      <button
                        type="button"
                        onClick={() => toggleSort(column)}
                        className="inline-flex items-center gap-1 hover:text-[#581C87]"
                      >
                        {column}
                        {sortBy === column && (sortDir === "asc"
                          ? <ArrowUp className="h-3 w-3" />
                          : <ArrowDown className="h-3 w-3" />)}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(result?.rows || []).map((row, index) => (
                  <tr key={`${reportKey}-${String(row["Payment ID"] || row["Lead ID"] || row["Member ID"] || index)}`} className="border-t border-[#F0ECF4]">
                    {(result?.columns || []).map((column) => (
                      <td key={column} className="max-w-[260px] whitespace-nowrap px-3 py-2 text-[#342A3E]">
                        {String(row[column] ?? "—")}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {!result?.rows?.length && (
              <div className="px-3 py-8 text-center text-xs text-[#716879]">No records match the selected filters.</div>
            )}
          </div>
          <div className="flex items-center justify-between text-xs text-[#716879]">
            <span>Page {page} of {pageCount}</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPagination({ filterKey, page: page - 1 })}
                aria-label="Previous page"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#EAE5EF] bg-white disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={page >= pageCount}
                onClick={() => setPagination({ filterKey, page: page + 1 })}
                aria-label="Next page"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#EAE5EF] bg-white disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
