"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  CalendarCheck,
  CheckCircle2,
  CreditCard,
  Download,
  FileText,
  IndianRupee,
  Loader2,
  RefreshCw,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";
import { useDataStore } from "@/lib/use-store";
import { useAttendance } from "@/lib/use-attendance";
import { formatCurrency } from "@/lib/utils";
import { getBusinessLocalDateString } from "@/lib/attendance-utils";
import { triggerBlobDownload } from "@/components/exports/export-dialog";
import { ReportTable } from "@/components/reports/report-table";
import { PaymentRenewalAnalytics } from "@/components/business/payment-renewal-analytics";
import { DonutChart, MiniBarChart } from "@/components/ui/analytics-charts";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { MotionFadeIn } from "@/components/ui/motion-primitives";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const REPORTS = [
  {
    key: "members_combined",
    title: "Members Report",
    description: "Member details, current plan distribution, and full membership history.",
    icon: Users,
    iconBg: "bg-[#F3EFF7] text-[#581C87]",
    dateLabel: "Joining Date",
    dateHistoryLabel: "Membership Start Date",
  },
  {
    key: "renewals_combined",
    title: "Renewals Report",
    description: "Upcoming, expiring, grace-period, and expired memberships with renewal history.",
    icon: RefreshCw,
    iconBg: "bg-amber-50 text-amber-700",
    dateLabel: "Expiry Date",
    dateHistoryLabel: "Expiry Date",
  },
  {
    key: "payments_combined",
    title: "Payments Report",
    description: "Payment transactions, collection trends, and pending member balances.",
    icon: CreditCard,
    iconBg: "bg-emerald-50 text-emerald-700",
    dateLabel: "Payment Date",
    dateHistoryLabel: "Payment Date",
  },
  {
    key: "attendance_combined",
    title: "Attendance Report",
    description: "Member check-ins, attendance status, and QR or manual source breakdown.",
    icon: CalendarCheck,
    iconBg: "bg-blue-50 text-blue-700",
    dateLabel: "Attendance Date",
    dateHistoryLabel: "Attendance Date",
  },
  {
    key: "leads_combined",
    title: "Leads Report",
    description: "Prospect pipeline, sources, follow-up dates, and conversions.",
    icon: UserPlus,
    iconBg: "bg-indigo-50 text-indigo-700",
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

  const attendanceEnabled = currentBusiness?.attendance_enabled !== false;
  const leadsEnabled = currentBusiness?.leads_management_enabled !== false;
  const membershipPauseEnabled = currentBusiness?.membership_pause_enabled === true;
  const graceEnabled = currentBusiness?.grace_period_enabled === true;
  const currency = currentBusiness?.currency || "INR";
  const timezone = currentBusiness?.timezone || "Asia/Kolkata";
  const todayLocalDate = useMemo(
    () => getBusinessLocalDateString(new Date(), timezone),
    [timezone]
  );

  const attendanceData = useAttendance({
    date: todayLocalDate,
    enabled: attendanceEnabled && detailReportKey === "attendance_combined",
  });

  const localData = useMemo(
    () => ({
      businessName: currentBusiness?.name,
      timezone,
      members: businessMembers,
      memberships: businessMemberships,
      payments: businessPayments,
      leads: businessLeads,
    }),
    [
      currentBusiness?.name,
      timezone,
      businessMembers,
      businessMemberships,
      businessPayments,
      businessLeads,
    ]
  );

  const visibleReports = useMemo(
    () =>
      REPORTS.filter((report) => {
        if (report.key === "attendance_combined" && !attendanceEnabled) return false;
        if (report.key === "leads_combined" && !leadsEnabled) return false;
        return true;
      }),
    [attendanceEnabled, leadsEnabled]
  );

  const activeReport = visibleReports.find((report) => report.key === detailReportKey);

  // Hub KPI metrics & per-report counts
  const nonArchivedMembers = useMemo(
    () => businessMembers.filter((m) => m.lifecycle_status !== "archived"),
    [businessMembers]
  );

  const activeMembersCount = useMemo(
    () =>
      nonArchivedMembers.filter(
        (m) =>
          m.status === "active" ||
          m.status === "expiring_soon" ||
          (graceEnabled && m.status === "grace_period")
      ).length,
    [nonArchivedMembers, graceEnabled]
  );

  const totalCollected = useMemo(
    () =>
      businessPayments
        .filter((p) => p.status !== "refunded")
        .reduce((sum, p) => sum + (Number(p.amount) || 0), 0),
    [businessPayments]
  );

  const totalPendingDues = useMemo(
    () =>
      nonArchivedMembers.reduce(
        (sum, m) => sum + Math.max(0, Number(m.current_membership?.balance_amount) || 0),
        0
      ),
    [nonArchivedMembers]
  );

  const openLeadsCount = useMemo(
    () => businessLeads.filter((l) => l.status !== "converted" && l.status !== "dropped").length,
    [businessLeads]
  );

  const renewalsDueCount = useMemo(
    () =>
      nonArchivedMembers.filter(
        (m) =>
          m.status === "expiring_soon" ||
          m.status === "expired" ||
          (graceEnabled && m.status === "grace_period")
      ).length,
    [nonArchivedMembers, graceEnabled]
  );

  const reportCountBadge: Record<ReportKey, string> = {
    members_combined: `${nonArchivedMembers.length} ${nonArchivedMembers.length === 1 ? "member" : "members"}`,
    renewals_combined: `${renewalsDueCount} due / expired`,
    payments_combined: `${businessPayments.length} ${businessPayments.length === 1 ? "payment" : "payments"}`,
    attendance_combined: "Daily & historical logs",
    leads_combined: `${businessLeads.length} ${businessLeads.length === 1 ? "lead" : "leads"}`,
  };

  // Sub-page chart datasets
  const memberStatusDonut = useMemo(() => {
    const count = (status: string) => nonArchivedMembers.filter((m) => m.status === status).length;
    return [
      { label: "Active", value: count("active"), color: "#16A34A" },
      { label: "Expiring Soon", value: count("expiring_soon"), color: "#F97316" },
      ...(graceEnabled ? [{ label: "Grace Period", value: count("grace_period"), color: "#F59E0B" }] : []),
      ...(membershipPauseEnabled ? [{ label: "Paused", value: count("paused"), color: "#6366F1" }] : []),
      { label: "Expired", value: count("expired"), color: "#EF4444" },
    ];
  }, [nonArchivedMembers, graceEnabled, membershipPauseEnabled]);

  const membersByPlanBars = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of nonArchivedMembers) {
      const name = m.current_membership?.plan_name || "Unassigned";
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([label, value]) => ({
        label: label.length > 16 ? `${label.slice(0, 15)}…` : label,
        value,
      }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);
  }, [nonArchivedMembers]);

  const renewalsDonut = useMemo(() => {
    const count = (status: string) => nonArchivedMembers.filter((m) => m.status === status).length;
    return [
      { label: "Upcoming", value: count("upcoming"), color: "#3B82F6" },
      { label: "Expiring Soon", value: count("expiring_soon"), color: "#F97316" },
      ...(graceEnabled ? [{ label: "Grace Period", value: count("grace_period"), color: "#F59E0B" }] : []),
      { label: "Expired", value: count("expired"), color: "#EF4444" },
    ];
  }, [nonArchivedMembers, graceEnabled]);

  const leadsStageBars = useMemo(() => {
    const stages: Array<{ key: string; label: string }> = [
      { key: "new", label: "New" },
      { key: "follow_up", label: "Follow-up" },
      { key: "trial", label: "Trial" },
      { key: "converted", label: "Converted" },
      { key: "dropped", label: "Dropped" },
    ];
    return stages.map((s) => ({
      label: s.label,
      value: businessLeads.filter((l) => l.status === s.key).length,
    }));
  }, [businessLeads]);

  const leadsSourceDonut = useMemo(() => {
    const palette = ["#581C87", "#9333EA", "#16A34A", "#2563EB", "#F59E0B", "#64748B"];
    const counts = new Map<string, number>();
    for (const l of businessLeads) {
      const key = optionLabel(l.source || "walk_in");
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return Array.from(counts.entries()).map(([label, value], idx) => ({
      label,
      value,
      color: palette[idx % palette.length],
    }));
  }, [businessLeads]);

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
    setSortBy(
      key === "members_combined" || key === "leads_combined"
        ? "Name"
        : key === "payments_combined" || key === "attendance_combined"
          ? "Date"
          : "Member"
    );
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
      const fileName =
        response.headers.get("X-Export-File-Name") || `MEMSUBS_${activeReport.key}.${format}`;
      triggerBlobDownload(blob, fileName);
      setNotice(`Downloaded ${fileName}.`);
    } catch {
      setError("Network error while generating this report.");
    } finally {
      setBusyFormat(null);
    }
  };

  const filterSelectClass =
    "h-9 min-w-0 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#342A3E]";

  if (!activeReport) {
    return (
      <div className="space-y-6">
        <MotionFadeIn>
          <div className="space-y-3">
            <Link
              href="/business"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#581C87] hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Back to Dashboard
            </Link>
            <PageHeader
              icon={<BarChart3 className="w-5 h-5" />}
              title="Reports & Downloads"
              description="Explore visual insights and download filtered Excel or CSV reports for your centre."
            />
          </div>
        </MotionFadeIn>

        {/* 4-KPI Summary Strip */}
        <MotionFadeIn delay={0.04}>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Active Members"
              value={activeMembersCount}
              icon={<Users className="w-5 h-5" />}
              tone="brand"
              subtitle={`${nonArchivedMembers.length} total members`}
            />
            <StatCard
              label="Total Collected"
              value={formatCurrency(totalCollected, currency)}
              icon={<IndianRupee className="w-5 h-5" />}
              tone="emerald"
              subtitle={`${businessPayments.length} recorded payments`}
            />
            <StatCard
              label="Pending Balances"
              value={formatCurrency(totalPendingDues, currency)}
              icon={<Wallet className="w-5 h-5" />}
              tone={totalPendingDues > 0 ? "rose" : "emerald"}
              subtitle={`${renewalsDueCount} renewals due / expired`}
            />
            <StatCard
              label="Open Leads"
              value={leadsEnabled ? openLeadsCount : "—"}
              icon={<UserPlus className="w-5 h-5" />}
              tone="blue"
              subtitle={leadsEnabled ? `${businessLeads.length} total enquiries` : "Leads disabled"}
            />
          </div>
        </MotionFadeIn>

        {/* Report Directory Grid */}
        <MotionFadeIn delay={0.08}>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {visibleReports.map(({ key, title, description, icon: Icon, iconBg }) => (
              <Card
                key={key}
                className="flex flex-col justify-between border-[#EAE5EF] bg-white shadow-2xs transition-all duration-150 hover:border-[#D8C4EC] hover:shadow-sm"
              >
                <CardHeader className="p-5 pb-3">
                  <div className="flex items-start justify-between gap-3">
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${iconBg}`}
                    >
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <Badge
                      variant="secondary"
                      className="text-[10px] font-semibold bg-[#F3EFF7] text-[#581C87] border border-[#E5DAF1] tabular-nums"
                    >
                      {reportCountBadge[key]}
                    </Badge>
                  </div>
                  <CardTitle className="mt-3 text-[15px] font-bold text-[#18121F]">
                    {title}
                  </CardTitle>
                  <CardDescription className="text-xs leading-relaxed text-[#5F5768]">
                    {description}
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-5 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => openReport(key)}
                    className="h-9 w-full justify-between text-xs font-semibold border-[#EAE5EF] text-[#581C87] hover:border-[#D8C4EC] hover:bg-[#FAF7FC]"
                  >
                    <span className="inline-flex items-center gap-2">
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      Open Report &amp; Charts
                    </span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </MotionFadeIn>
      </div>
    );
  }

  const isMembers = activeReport.key === "members_combined";
  const isRenewals = activeReport.key === "renewals_combined";
  const isPayments = activeReport.key === "payments_combined";
  const isAttendance = activeReport.key === "attendance_combined";
  const isLeads = activeReport.key === "leads_combined";
  const graceStatusAvailable = graceEnabled || recordView === "history";
  const dateLabel =
    recordView === "history" && (isMembers || isRenewals)
      ? activeReport.dateHistoryLabel
      : isPayments && recordView === "balances"
        ? "Expiry Date"
        : activeReport.dateLabel;
  const statusOptions = isMembers
    ? [
        "active",
        "upcoming",
        "expiring_soon",
        ...(graceStatusAvailable ? ["grace_period"] : []),
        ...(membershipPauseEnabled ? ["paused"] : []),
        "expired",
        ...(recordView === "history" ? ["renewed"] : []),
        ...(recordView === "current" ? ["inactive"] : []),
      ]
    : isRenewals
      ? recordView === "history"
        ? [
            "active",
            "upcoming",
            "expiring_soon",
            ...(graceStatusAvailable ? ["grace_period"] : []),
            "expired",
            "renewed",
          ]
        : [
            "upcoming",
            "expiring_soon",
            ...(graceStatusAvailable ? ["grace_period"] : []),
            "expired",
          ]
      : isPayments
        ? recordView === "balances"
          ? [
              "active",
              "upcoming",
              "expiring_soon",
              ...(graceEnabled ? ["grace_period"] : []),
              "expired",
              "inactive",
            ]
          : ["paid", "partial", "refunded"]
        : isAttendance
          ? ["present", "late", "absent", "leave"]
          : ["new", "follow_up", "trial", "converted", "dropped"];

  const ActiveIcon = activeReport.icon;

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <button
          type="button"
          onClick={() => setDetailReportKey(null)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#581C87] hover:underline cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Back to Reports
        </button>

        <PageHeader
          icon={<ActiveIcon className="w-5 h-5" />}
          title={activeReport.title}
          description={activeReport.description}
          actions={
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleDownload("xlsx")}
                disabled={busyFormat !== null}
                className="h-9 gap-1.5 text-xs border-[#EAE5EF] text-[#18121F]"
              >
                {busyFormat === "xlsx" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5 text-[#581C87]" aria-hidden="true" />
                )}
                Download Excel
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleDownload("csv")}
                disabled={busyFormat !== null}
                className="h-9 gap-1.5 text-xs border-[#EAE5EF] text-[#18121F]"
              >
                {busyFormat === "csv" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5 text-[#581C87]" aria-hidden="true" />
                )}
                Download CSV
              </Button>
            </>
          }
        />
      </div>

      {(error || notice) && (
        <div
          role={error ? "alert" : "status"}
          className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
            error
              ? "border-rose-200 bg-rose-50 text-rose-700"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          {error ? (
            <span>{error}</span>
          ) : (
            <>
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
              <span>{notice}</span>
            </>
          )}
        </div>
      )}

      {/* Sub-Page Visual Charts */}
      {isMembers && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card className="border-[#EAE5EF] bg-white shadow-2xs">
            <CardHeader className="p-5 pb-2">
              <CardTitle className="text-sm font-bold text-[#18121F]">
                Member Status Breakdown
              </CardTitle>
              <CardDescription className="text-xs text-[#5F5768]">
                Current status across {nonArchivedMembers.length} members.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-5 pt-2">
              <DonutChart values={memberStatusDonut} />
            </CardContent>
          </Card>

          <Card className="border-[#EAE5EF] bg-white shadow-2xs">
            <CardHeader className="p-5 pb-2">
              <CardTitle className="text-sm font-bold text-[#18121F]">
                Members by Plan
              </CardTitle>
              <CardDescription className="text-xs text-[#5F5768]">
                Enrollment distribution across membership plans.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-5 pt-2">
              {membersByPlanBars.length > 0 ? (
                <MiniBarChart data={membersByPlanBars} prefix="" />
              ) : (
                <p className="py-10 text-center text-xs text-[#716879]">
                  No plan enrollment data yet.
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {isPayments && (
        <Card className="border-[#EAE5EF] bg-white shadow-2xs">
          <CardContent className="p-5">
            <PaymentRenewalAnalytics
              memberships={businessMemberships}
              payments={businessPayments}
              timezone={timezone}
            />
          </CardContent>
        </Card>
      )}

      {isRenewals && (
        <Card className="border-[#EAE5EF] bg-white shadow-2xs">
          <CardHeader className="p-5 pb-2">
            <CardTitle className="text-sm font-bold text-[#18121F]">
              Renewal Pipeline Breakdown
            </CardTitle>
            <CardDescription className="text-xs text-[#5F5768]">
              Members approaching expiry or needing renewal follow-up.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-5 pt-2">
            <DonutChart values={renewalsDonut} />
          </CardContent>
        </Card>
      )}

      {isLeads && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card className="border-[#EAE5EF] bg-white shadow-2xs">
            <CardHeader className="p-5 pb-2">
              <CardTitle className="text-sm font-bold text-[#18121F]">
                Leads Funnel by Stage
              </CardTitle>
              <CardDescription className="text-xs text-[#5F5768]">
                Distribution across all {businessLeads.length} enquiries.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-5 pt-2">
              <MiniBarChart data={leadsStageBars} prefix="" />
            </CardContent>
          </Card>

          <Card className="border-[#EAE5EF] bg-white shadow-2xs">
            <CardHeader className="p-5 pb-2">
              <CardTitle className="text-sm font-bold text-[#18121F]">
                Leads by Source
              </CardTitle>
              <CardDescription className="text-xs text-[#5F5768]">
                Where your prospective enquiries originate.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-5 pt-2">
              {leadsSourceDonut.length > 0 ? (
                <DonutChart values={leadsSourceDonut} />
              ) : (
                <p className="py-10 text-center text-xs text-[#716879]">
                  No lead source data yet.
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {isAttendance && (
        <Card className="border-[#EAE5EF] bg-white shadow-2xs">
          <CardHeader className="p-5 pb-2">
            <CardTitle className="text-sm font-bold text-[#18121F]">
              Today&apos;s Attendance Snapshot ({todayLocalDate})
            </CardTitle>
            <CardDescription className="text-xs text-[#5F5768]">
              Live status counts for today. Filter the table below for any date range.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-5 pt-2">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: "Present", value: attendanceData.todaySummary.present, dot: "bg-emerald-500" },
                { label: "Late", value: attendanceData.todaySummary.late, dot: "bg-amber-500" },
                { label: "Absent", value: attendanceData.todaySummary.absent, dot: "bg-rose-500" },
                { label: "Leave", value: attendanceData.todaySummary.leave, dot: "bg-blue-500" },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] px-3.5 py-3 flex items-center justify-between"
                >
                  <span className="inline-flex items-center gap-2 text-xs font-medium text-[#5F5768]">
                    <span className={`h-2 w-2 rounded-full ${stat.dot}`} aria-hidden="true" />
                    {stat.label}
                  </span>
                  <strong className="text-lg font-bold text-[#18121F] tabular-nums">
                    {stat.value}
                  </strong>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Filters & Detailed Report Table */}
      <section className="space-y-4 rounded-2xl border border-[#EAE5EF] bg-white p-4 shadow-2xs sm:p-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {(isMembers || isRenewals) && (
            <label className="space-y-1 text-xs font-medium text-[#716879]">
              Records
              <select
                value={recordView}
                onChange={(event) => changeRecordView(event.target.value)}
                className={`w-full ${filterSelectClass}`}
              >
                <option value="current">
                  {isMembers ? "Current members" : "Renewal pipeline"}
                </option>
                <option value="history">
                  {isMembers ? "Membership history" : "Renewal history"}
                </option>
              </select>
            </label>
          )}
          {isPayments && (
            <label className="space-y-1 text-xs font-medium text-[#716879]">
              Records
              <select
                value={recordView}
                onChange={(event) => changeRecordView(event.target.value)}
                className={`w-full ${filterSelectClass}`}
              >
                <option value="current">Payment transactions</option>
                <option value="balances">Pending balances</option>
              </select>
            </label>
          )}
          {(isMembers || isRenewals || isPayments) && (
            <label className="space-y-1 text-xs font-medium text-[#716879]">
              Membership plan
              <select
                value={planFilter}
                onChange={(event) => setPlanFilter(event.target.value)}
                className={`w-full ${filterSelectClass}`}
              >
                <option value="all">All plans</option>
                {planOptions.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {(isMembers || isRenewals || isLeads) && (
            <label className="space-y-1 text-xs font-medium text-[#716879]">
              {isLeads ? "Lead status" : isRenewals ? "Renewal status" : "Member status"}
              <select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
                className={`w-full ${filterSelectClass}`}
              >
                <option value="all">All statuses</option>
                {statusOptions.map((status) => (
                  <option key={status} value={status}>
                    {optionLabel(status)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {(isPayments || isAttendance) && (
            <label className="space-y-1 text-xs font-medium text-[#716879]">
              {isPayments
                ? recordView === "balances"
                  ? "Member status"
                  : "Payment status"
                : "Attendance status"}
              <select
                value={isPayments ? statusFilter : attendanceStatusFilter}
                onChange={(event) =>
                  isPayments
                    ? setStatusFilter(event.target.value)
                    : setAttendanceStatusFilter(event.target.value)
                }
                className={`w-full ${filterSelectClass}`}
              >
                <option value="all">All statuses</option>
                {(isPayments ? statusOptions : ["present", "late", "absent", "leave"]).map(
                  (status) => (
                    <option key={status} value={status}>
                      {optionLabel(status)}
                    </option>
                  )
                )}
              </select>
            </label>
          )}
          {isPayments && recordView !== "balances" && (
            <>
              <label className="space-y-1 text-xs font-medium text-[#716879]">
                Payment method
                <select
                  value={modeFilter}
                  onChange={(event) => setModeFilter(event.target.value)}
                  className={`w-full ${filterSelectClass}`}
                >
                  <option value="all">All methods</option>
                  {["upi", "cash"].map((method) => (
                    <option key={method} value={method}>
                      {method === "upi" ? "UPI / QR Code" : "Cash"}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs font-medium text-[#716879]">
                Transaction type
                <select
                  value={transactionTypeFilter}
                  onChange={(event) => setTransactionTypeFilter(event.target.value)}
                  className={`w-full ${filterSelectClass}`}
                >
                  <option value="all">All transaction types</option>
                  {transactionTypes.map((type) => (
                    <option key={type} value={type}>
                      {optionLabel(type)}
                    </option>
                  ))}
                  <option value="advance">Advance</option>
                </select>
              </label>
            </>
          )}
          {isPayments && (
            <label className="space-y-1 text-xs font-medium text-[#716879]">
              Member
              <select
                value={memberId}
                onChange={(event) => setMemberId(event.target.value)}
                className={`w-full ${filterSelectClass}`}
              >
                <option value="all">All members</option>
                {memberOptions.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.full_name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {isAttendance && (
            <>
              <label className="space-y-1 text-xs font-medium text-[#716879]">
                Member
                <select
                  value={memberId}
                  onChange={(event) => setMemberId(event.target.value)}
                  className={`w-full ${filterSelectClass}`}
                >
                  <option value="all">All members</option>
                  {memberOptions.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.full_name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs font-medium text-[#716879]">
                Check-in source
                <select
                  value={attendanceSourceFilter}
                  onChange={(event) => setAttendanceSourceFilter(event.target.value)}
                  className={`w-full ${filterSelectClass}`}
                >
                  <option value="all">QR and manual</option>
                  <option value="qr">QR</option>
                  <option value="manual">Manual</option>
                </select>
              </label>
            </>
          )}
          {isLeads && (
            <label className="space-y-1 text-xs font-medium text-[#716879]">
              Lead source
              <select
                value={leadSourceFilter}
                onChange={(event) => setLeadSourceFilter(event.target.value)}
                className={`w-full ${filterSelectClass}`}
              >
                <option value="all">All sources</option>
                {leadSources.map((source) => (
                  <option key={source} value={source}>
                    {optionLabel(source)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="space-y-1 text-xs font-medium text-[#716879]">
            {dateLabel} from
            <Input
              type="date"
              value={dateFrom}
              onChange={(event) => setDateFrom(event.target.value)}
              className="h-9 bg-white text-xs"
              aria-label={`${dateLabel} from`}
            />
          </label>
          <label className="space-y-1 text-xs font-medium text-[#716879]">
            {dateLabel} to
            <Input
              type="date"
              value={dateTo}
              onChange={(event) => setDateTo(event.target.value)}
              className="h-9 bg-white text-xs"
              aria-label={`${dateLabel} to`}
            />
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
