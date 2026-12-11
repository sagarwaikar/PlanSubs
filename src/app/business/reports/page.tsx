"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  BarChart3,
  CalendarCheck,
  CheckCircle2,
  CreditCard,
  Download,
  FileText,
  Loader2,
  RefreshCw,
  Users,
} from "lucide-react";
import { useDataStore } from "@/lib/use-store";
import { triggerBlobDownload } from "@/components/exports/export-dialog";
import { ReportTable } from "@/components/reports/report-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const REPORTS = [
  {
    key: "members_combined",
    title: "Members Report",
    description: "Member details, membership information, and membership history.",
    icon: Users,
    dateLabel: "Joining Date",
    dateHistoryLabel: "Membership Start Date",
  },
  {
    key: "renewals_combined",
    title: "Renewals Report",
    description: "Upcoming, expiring, grace-period, and expired memberships with renewal history.",
    icon: RefreshCw,
    dateLabel: "Expiry Date",
    dateHistoryLabel: "Expiry Date",
  },
  {
    key: "payments_combined",
    title: "Payments Report",
    description: "Payment transactions, collections, and member balances.",
    icon: CreditCard,
    dateLabel: "Payment Date",
    dateHistoryLabel: "Payment Date",
  },
  {
    key: "attendance_combined",
    title: "Attendance Report",
    description: "Member check-ins, attendance status, and QR or manual source.",
    icon: CalendarCheck,
    dateLabel: "Attendance Date",
    dateHistoryLabel: "Attendance Date",
  },
  {
    key: "leads_combined",
    title: "Leads Report",
    description: "Lead details, status, follow-up dates, and conversions.",
    icon: Users,
    dateLabel: "Follow-up Date",
    dateHistoryLabel: "Follow-up Date",
  },
] as const;

type ReportKey = (typeof REPORTS)[number]["key"];

function optionLabel(value: string) {
  return value.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export default function BusinessReportsPage() {
  const {
    currentBusiness,
    businessMembers,
    businessMemberships,
    businessPayments,
    businessLeads,
  } = useDataStore();
  const [detailReportKey, setDetailReportKey] = useState<ReportKey | null>(null);
  const [recordView, setRecordView] = useState("current");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [planFilter, setPlanFilter] = useState("all");
  const [modeFilter, setModeFilter] = useState("all");
  const [memberId, setMemberId] = useState("all");
  const [transactionTypeFilter, setTransactionTypeFilter] = useState("all");
  const [attendanceStatusFilter, setAttendanceStatusFilter] = useState("all");
  const [attendanceSourceFilter, setAttendanceSourceFilter] = useState("all");
  const [leadSourceFilter, setLeadSourceFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState("Name");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [busyFormat, setBusyFormat] = useState<"xlsx" | "csv" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const localData = useMemo(() => ({
    businessName: currentBusiness?.name,
    timezone: currentBusiness?.timezone || "Asia/Kolkata",
    members: businessMembers,
    memberships: businessMemberships,
    payments: businessPayments,
    leads: businessLeads,
  }), [
    currentBusiness?.name,
    currentBusiness?.timezone,
    businessMembers,
    businessMemberships,
    businessPayments,
    businessLeads,
  ]);

  const activeReport = REPORTS.find((report) => report.key === detailReportKey);
  const planOptions = useMemo(() => {
    const plans = new Map<string, string>();
    for (const membership of businessMemberships) {
      plans.set(membership.plan_id, membership.plan_name);
    }
    return Array.from(plans.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [businessMemberships]);
  const memberOptions = useMemo(
    () => businessMembers.slice().sort((a, b) => a.full_name.localeCompare(b.full_name)),
    [businessMembers]
  );
  const leadSources = useMemo(
    () => Array.from(new Set(businessLeads.map((lead) => lead.source))).sort(),
    [businessLeads]
  );
  const transactionTypes = useMemo(
    () => Array.from(new Set(businessMemberships.map((membership) => membership.action_type || "initial"))).sort(),
    [businessMemberships]
  );

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 4500);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  const openReport = (key: ReportKey) => {
    setDetailReportKey(key);
    setRecordView("current");
    setDateFrom("");
    setDateTo("");
    setStatusFilter("all");
    setPlanFilter("all");
    setModeFilter("all");
    setMemberId("all");
    setTransactionTypeFilter("all");
    setAttendanceStatusFilter("all");
    setAttendanceSourceFilter("all");
    setLeadSourceFilter("all");
    setSearch("");
    setSortBy(key === "members_combined" || key === "leads_combined" ? "Name" : key === "payments_combined" || key === "attendance_combined" ? "Date" : "Member");
    setSortDir("asc");
    setNotice(null);
    setError(null);
  };

  const changeRecordView = (value: string) => {
    setRecordView(value);
    setDateFrom("");
    setDateTo("");
    setStatusFilter("all");
    setModeFilter("all");
    setTransactionTypeFilter("all");
  };

  const handleDownload = async (format: "xlsx" | "csv") => {
    if (!activeReport) return;
    setBusyFormat(format);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch("/api/business/exports/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          module: "business_reports",
          reportKey: activeReport.key,
          format,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          statusFilter,
          modeFilter,
          planFilter,
          memberId: memberId === "all" ? undefined : memberId,
          transactionTypeFilter,
          attendanceStatusFilter,
          attendanceSourceFilter,
          leadSourceFilter,
          recordView,
          search,
          sortBy,
          sortDir,
          localData,
        }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        setError(body?.error || "Could not generate this report.");
        return;
      }
      const blob = await response.blob();
      const fileName = response.headers.get("X-Export-File-Name") ||
        `WAIKORA_${activeReport.key}.${format}`;
      triggerBlobDownload(blob, fileName);
      setNotice(`Downloaded ${fileName}.`);
    } catch {
      setError("Network error while generating this report.");
    } finally {
      setBusyFormat(null);
    }
  };

  const filterSelectClass = "h-9 min-w-0 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#342A3E]";

  if (!activeReport) {
    return (
      <div className="space-y-6">
        <div>
          <Link href="/business" className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#581C87] hover:underline">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Dashboard
          </Link>
          <div className="mt-3 flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#F3EFF7] text-[#581C87]">
              <BarChart3 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-[#18121F]">Reports &amp; Downloads</h1>
              <p className="text-sm text-[#716879]">Choose a report to view and download detailed records.</p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {REPORTS.map(({ key, title, description, icon: Icon }) => (
            <article key={key} className="flex min-h-40 flex-col justify-between rounded-2xl bg-white p-5 shadow-[0_1px_3px_rgba(24,18,31,0.06)]">
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#F8F4FB] text-[#581C87]">
                  <Icon className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-[#18121F]">{title}</h2>
                  <p className="mt-1 text-xs leading-relaxed text-[#716879]">{description}</p>
                </div>
              </div>
              <Button type="button" onClick={() => openReport(key)} className="mt-5 h-9 w-full gap-2 text-xs">
                <FileText className="h-3.5 w-3.5" /> View Report
              </Button>
            </article>
          ))}
        </div>
      </div>
    );
  }

  const isMembers = activeReport.key === "members_combined";
  const isRenewals = activeReport.key === "renewals_combined";
  const isPayments = activeReport.key === "payments_combined";
  const isAttendance = activeReport.key === "attendance_combined";
  const isLeads = activeReport.key === "leads_combined";
  const graceStatusAvailable =
    currentBusiness?.grace_period_enabled === true || recordView === "history";
  const dateLabel = recordView === "history" && (isMembers || isRenewals)
    ? activeReport.dateHistoryLabel
    : isPayments && recordView === "balances" ? "Expiry Date" : activeReport.dateLabel;
  const statusOptions = isMembers
    ? ["active", "upcoming", "expiring_soon", ...(graceStatusAvailable ? ["grace_period"] : []), "expired", ...(recordView === "history" ? ["renewed"] : []), ...(recordView === "current" ? ["inactive"] : [])]
    : isRenewals
      ? recordView === "history"
        ? ["active", "upcoming", "expiring_soon", ...(graceStatusAvailable ? ["grace_period"] : []), "expired", "renewed"]
        : ["upcoming", "expiring_soon", ...(graceStatusAvailable ? ["grace_period"] : []), "expired"]
    : isPayments
      ? recordView === "balances"
        ? ["active", "upcoming", "expiring_soon", ...(currentBusiness?.grace_period_enabled === true ? ["grace_period"] : []), "expired", "inactive"]
        : ["paid", "partial", "refunded"]
      : isAttendance
        ? ["present", "late", "absent", "leave"]
        : ["new", "follow_up", "trial", "converted", "dropped"];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <button type="button" onClick={() => setDetailReportKey(null)} className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#581C87] hover:underline">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Reports
          </button>
          <h1 className="mt-3 text-2xl font-bold tracking-tight text-[#18121F]">{activeReport.title}</h1>
          <p className="mt-1 text-sm text-[#716879]">{activeReport.description}</p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => void handleDownload("xlsx")} disabled={busyFormat !== null} className="h-9 gap-1.5 text-xs">
            {busyFormat === "xlsx" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            Excel
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => void handleDownload("csv")} disabled={busyFormat !== null} className="h-9 gap-1.5 text-xs">
            {busyFormat === "csv" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            CSV
          </Button>
        </div>
      </div>

      {(error || notice) && (
        <div role={error ? "alert" : "status"} className={`flex items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-medium ${error ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-800"}`}>
          {error ? <span>{error}</span> : <><CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" /><span>{notice}</span></>}
        </div>
      )}

      <section className="space-y-4 rounded-2xl bg-white p-4 shadow-[0_1px_3px_rgba(24,18,31,0.06)] sm:p-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {(isMembers || isRenewals) && (
            <label className="space-y-1 text-xs font-medium text-[#716879]">
              Records
              <select value={recordView} onChange={(event) => changeRecordView(event.target.value)} className={`w-full ${filterSelectClass}`}>
                <option value="current">{isMembers ? "Current members" : "Renewal pipeline"}</option>
                <option value="history">{isMembers ? "Membership history" : "Renewal history"}</option>
              </select>
            </label>
          )}
          {isPayments && (
            <label className="space-y-1 text-xs font-medium text-[#716879]">
              Records
              <select value={recordView} onChange={(event) => changeRecordView(event.target.value)} className={`w-full ${filterSelectClass}`}>
                <option value="current">Payment transactions</option>
                <option value="balances">Pending balances</option>
              </select>
            </label>
          )}
          {(isMembers || isRenewals || isPayments) && (
            <label className="space-y-1 text-xs font-medium text-[#716879]">
              Membership plan
              <select value={planFilter} onChange={(event) => setPlanFilter(event.target.value)} className={`w-full ${filterSelectClass}`}>
                <option value="all">All plans</option>
                {planOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            </label>
          )}
          {(isMembers || isRenewals || isLeads) && (
            <label className="space-y-1 text-xs font-medium text-[#716879]">
              {isLeads ? "Lead status" : isRenewals ? "Renewal status" : "Member status"}
              <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className={`w-full ${filterSelectClass}`}>
                <option value="all">All statuses</option>
                {statusOptions.map((status) => <option key={status} value={status}>{optionLabel(status)}</option>)}
              </select>
            </label>
          )}
          {(isPayments || isAttendance) && (
            <label className="space-y-1 text-xs font-medium text-[#716879]">
              {isPayments ? recordView === "balances" ? "Member status" : "Payment status" : "Attendance status"}
              <select value={isPayments ? statusFilter : attendanceStatusFilter} onChange={(event) => isPayments ? setStatusFilter(event.target.value) : setAttendanceStatusFilter(event.target.value)} className={`w-full ${filterSelectClass}`}>
                <option value="all">All statuses</option>
                {(isPayments ? statusOptions : ["present", "late", "absent", "leave"]).map((status) => <option key={status} value={status}>{optionLabel(status)}</option>)}
              </select>
            </label>
          )}
          {isPayments && recordView !== "balances" && (
            <>
              <label className="space-y-1 text-xs font-medium text-[#716879]">
                Payment method
                <select value={modeFilter} onChange={(event) => setModeFilter(event.target.value)} className={`w-full ${filterSelectClass}`}>
                  <option value="all">All methods</option>
                  {["cash", "upi", "manual", "razorpay"].map((method) => <option key={method} value={method}>{method === "manual" ? "Bank transfer / card" : optionLabel(method)}</option>)}
                </select>
              </label>
              <label className="space-y-1 text-xs font-medium text-[#716879]">
                Transaction type
                <select value={transactionTypeFilter} onChange={(event) => setTransactionTypeFilter(event.target.value)} className={`w-full ${filterSelectClass}`}>
                  <option value="all">All transaction types</option>
                  {transactionTypes.map((type) => <option key={type} value={type}>{optionLabel(type)}</option>)}
                  <option value="advance">Advance</option>
                </select>
              </label>
            </>
          )}
          {isPayments && (
            <label className="space-y-1 text-xs font-medium text-[#716879]">
              Member
              <select value={memberId} onChange={(event) => setMemberId(event.target.value)} className={`w-full ${filterSelectClass}`}>
                <option value="all">All members</option>
                {memberOptions.map((member) => <option key={member.id} value={member.id}>{member.full_name}</option>)}
              </select>
            </label>
          )}
          {isAttendance && (
            <>
              <label className="space-y-1 text-xs font-medium text-[#716879]">
                Member
                <select value={memberId} onChange={(event) => setMemberId(event.target.value)} className={`w-full ${filterSelectClass}`}>
                  <option value="all">All members</option>
                  {memberOptions.map((member) => <option key={member.id} value={member.id}>{member.full_name}</option>)}
                </select>
              </label>
              <label className="space-y-1 text-xs font-medium text-[#716879]">
                Check-in source
                <select value={attendanceSourceFilter} onChange={(event) => setAttendanceSourceFilter(event.target.value)} className={`w-full ${filterSelectClass}`}>
                  <option value="all">QR and manual</option>
                  <option value="qr">QR</option>
                  <option value="manual">Manual</option>
                </select>
              </label>
            </>
          )}
          {isLeads && (
            <>
              <label className="space-y-1 text-xs font-medium text-[#716879]">
                Lead source
                <select value={leadSourceFilter} onChange={(event) => setLeadSourceFilter(event.target.value)} className={`w-full ${filterSelectClass}`}>
                  <option value="all">All sources</option>
                  {leadSources.map((source) => <option key={source} value={source}>{optionLabel(source)}</option>)}
                </select>
              </label>
            </>
          )}
          <label className="space-y-1 text-xs font-medium text-[#716879]">
            {dateLabel} from
            <Input type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} className="h-9 bg-white text-xs" aria-label={`${dateLabel} from`} />
          </label>
          <label className="space-y-1 text-xs font-medium text-[#716879]">
            {dateLabel} to
            <Input type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} className="h-9 bg-white text-xs" aria-label={`${dateLabel} to`} />
          </label>
        </div>

        <ReportTable
          reportKey={activeReport.key}
          localData={localData}
          dateFrom={dateFrom}
          dateTo={dateTo}
          statusFilter={statusFilter}
          modeFilter={modeFilter}
          planFilter={planFilter}
          memberId={memberId === "all" ? "" : memberId}
          transactionTypeFilter={transactionTypeFilter}
          attendanceStatusFilter={attendanceStatusFilter}
          attendanceSourceFilter={attendanceSourceFilter}
          leadSourceFilter={leadSourceFilter}
          recordView={recordView}
          search={search}
          onSearchChange={setSearch}
          sortBy={sortBy}
          sortDir={sortDir}
          onSortChange={(column, direction) => {
            setSortBy(column);
            setSortDir(direction);
          }}
        />
      </section>
    </div>
  );
}
