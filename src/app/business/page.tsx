"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDataStore } from "@/lib/use-store";
import { useAttendance } from "@/lib/use-attendance";
import { formatCurrency, formatDate, buildWhatsAppLink } from "@/lib/utils";
import {
  DEFAULT_BUSINESS_TIMEZONE,
  formatAttendanceDateLabel,
  getBusinessLocalDateString,
} from "@/lib/attendance-utils";
import {
  Users,
  RefreshCw,
  AlertTriangle,
  MessageSquare,
  Phone,
  Plus,
  UserPlus,
  CreditCard,
  ArrowUpRight,
  CheckCircle2,
  UserCheck,
  QrCode,
  Activity,
  Clock,
  BarChart3,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { MiniBarChart, DonutChart } from "@/components/ui/analytics-charts";
import { BusinessBrandMark } from "@/components/layout/business-brand-mark";
import { QrAttendancePosterCard } from "@/components/business/qr-attendance-poster-card";
import { MemberCapacityBanner } from "@/components/business/member-capacity-banner";
import { MemberStatusBadge } from "@/components/members/member-status-badge";
import type { Lead } from "@/types";

export default function BusinessDashboardPage() {
  const router = useRouter();
  const {
    currentBusiness,
    businessMembers,
    businessPlans,
    businessMemberships,
    businessPayments,
    businessLeads,
    businessTemplates,
    businessLogs,
    memberCapacity,
    addLead,
    recordPayment,
  } = useDataStore();

  const attendanceEnabled = currentBusiness?.attendance_enabled !== false;
  const gracePeriodEnabled = currentBusiness?.grace_period_enabled === true;
  const qrAttendanceEnabled =
    attendanceEnabled &&
    Boolean(currentBusiness?.qr_attendance_enabled) &&
    Boolean(currentBusiness?.attendance_qr_token);
  const businessTimezone = currentBusiness?.timezone || DEFAULT_BUSINESS_TIMEZONE;
  const todayLocalDate = useMemo(
    () => getBusinessLocalDateString(new Date(), businessTimezone),
    [businessTimezone]
  );

  const todayAttendance = useAttendance({
    date: todayLocalDate,
    enabled: attendanceEnabled,
  });

  // Merge server-stored Public Enquiry leads into Dashboard Leads to Call
  const [publicLeads, setPublicLeads] = useState<Lead[]>([]);
  useEffect(() => {
    let active = true;
    fetch("/api/business/public-enquiry/leads", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && Array.isArray(data?.leads)) {
          setPublicLeads(data.leads);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const mergedLeads = useMemo(() => {
    const combined = [
      ...publicLeads,
      ...businessLeads.filter((l) => !publicLeads.some((p) => p.id === l.id)),
    ];
    return combined.filter((l) => l.status !== "converted" && l.status !== "dropped");
  }, [publicLeads, businessLeads]);

  const [chartView, setChartView] = useState<"revenue" | "growth">("revenue");
  const [deskQrOpen, setDeskQrOpen] = useState(false);

  // Modals state
  const [newLeadOpen, setNewLeadOpen] = useState(false);
  const [collectPaymentOpen, setCollectPaymentOpen] = useState(false);
  const [savingPayment, setSavingPayment] = useState(false);

  const [paymentError, setPaymentError] = useState<string | null>(null);

  const [leadForm, setLeadForm] = useState({
    fullName: "",
    phone: "",
    email: "",
    source: "walk_in" as "walk_in" | "instagram" | "referral" | "google" | "flyer" | "other",
    interestedPlanId: businessPlans[0]?.id || "",
    nextFollowupDate: "",
    notes: "",
  });

  const [paymentForm, setPaymentForm] = useState({
    membershipId: "",
    amount: 0,
    paymentMode: "upi" as "cash" | "upi" | "manual" | "razorpay",
    transactionRef: "",
    notes: "",
  });

  // Real Metrics (exclude archived members from active directory totals)
  const nonArchivedMembers = useMemo(
    () => businessMembers.filter((m) => m.lifecycle_status !== "archived"),
    [businessMembers]
  );
  const activeMembers = nonArchivedMembers.filter((m) => m.status === "active");
  const expiringSoon = nonArchivedMembers.filter((m) => m.status === "expiring_soon");
  const inGracePeriod = gracePeriodEnabled
    ? nonArchivedMembers.filter((m) => m.status === "grace_period")
    : [];
  const expiredMembers = nonArchivedMembers.filter((m) => m.status === "expired");

  const totalOutstandingBalance = nonArchivedMembers.reduce((acc, m) => {
    return acc + (m.current_membership?.balance_amount || 0);
  }, 0);

  const totalCollection = businessPayments.reduce((acc, p) => acc + p.amount, 0);

  const urgentRenewals = nonArchivedMembers.filter(
    (m) =>
      m.status === "expiring_soon" ||
      (gracePeriodEnabled && m.status === "grace_period")
  );

  const membersWithBalance = nonArchivedMembers.filter(
    (m) => (m.current_membership?.balance_amount || 0) > 0
  );

  const paymentTrend = businessPayments
    .slice()
    .reverse()
    .slice(-6)
    .map((payment) => ({
      label: formatDate(payment.paid_at).replace(/\s+20\d\d$/, ""),
      value: payment.amount,
    }));

  // Real Membership Growth by join month
  const growthTrend = useMemo(() => {
    const countsByMonth = new Map<string, number>();
    for (const m of nonArchivedMembers) {
      if (!m.join_date) continue;
      const dt = new Date(m.join_date);
      if (Number.isNaN(dt.getTime())) continue;
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
      countsByMonth.set(key, (countsByMonth.get(key) || 0) + 1);
    }
    return Array.from(countsByMonth.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-6)
      .map(([key, count]) => {
        const [year, month] = key.split("-");
        const label = new Intl.DateTimeFormat("en-IN", { month: "short" }).format(
          new Date(Number(year), Number(month) - 1, 1)
        );
        return { label, value: count };
      });
  }, [nonArchivedMembers]);

  const memberMix = [
    { label: "Active", value: activeMembers.length, color: "#16A34A" },
    { label: "Expiring Soon", value: expiringSoon.length, color: "#F97316" },
    ...(gracePeriodEnabled
      ? [{ label: "Grace", value: inGracePeriod.length, color: "#F59E0B" }]
      : []),
    { label: "Expired", value: expiredMembers.length, color: "#EF4444" },
  ];

  const todayAttendedCount =
    todayAttendance.todaySummary.present + todayAttendance.todaySummary.late;
  const activePoolCount = Math.max(
    1,
    activeMembers.length + expiringSoon.length + (gracePeriodEnabled ? inGracePeriod.length : 0)
  );
  const attendanceRatio = Math.min(100, Math.round((todayAttendedCount / activePoolCount) * 100));

  const handleSendReminder = (member: (typeof businessMembers)[0]) => {
    const tmpl =
      businessTemplates.find((t) =>
        member.status === "grace_period"
          ? t.template_key === "grace_alert"
          : t.template_key === "renewal_reminder"
      ) || businessTemplates[0];

    const message = (
      tmpl?.content || "Hi {member_name}, your membership is expiring soon. Please renew."
    )
      .replace("{member_name}", member.full_name)
      .replace("{plan_name}", member.current_membership?.plan_name || "Membership")
      .replace("{business_name}", currentBusiness?.name || "our centre")
      .replace("{expiry_date}", formatDate(member.current_membership?.end_date))
      .replace(
        "{pending_amount}",
        formatCurrency(
          member.current_membership?.balance_amount || member.current_membership?.plan_fee || 0
        )
      )
      .replace("{upi_id}", currentBusiness?.upi_id || "");

    window.open(buildWhatsAppLink(member.phone, message), "_blank");
  };

  const handleCreateLead = (e: React.FormEvent) => {
    e.preventDefault();
    if (!leadForm.fullName || !leadForm.phone) {
      alert("Please fill in Name and Phone.");
      return;
    }
    addLead(leadForm);
    setNewLeadOpen(false);
    setLeadForm({
      fullName: "",
      phone: "",
      email: "",
      source: "walk_in",
      interestedPlanId: businessPlans[0]?.id || "",
      nextFollowupDate: "",
      notes: "",
    });
  };

  const handleCollectPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentForm.membershipId || paymentForm.amount <= 0) {
      alert("Please select a member with balance and specify a valid amount.");
      return;
    }
    setPaymentError(null);
    setSavingPayment(true);
    try {
      const payment = await recordPayment(paymentForm);
      if (!payment) {
        setPaymentError("Payment was saved, but its details could not be loaded. Refresh before continuing.");
        return;
      }
      setCollectPaymentOpen(false);
      setPaymentForm({
        membershipId: "",
        amount: 0,
        paymentMode: "upi",
        transactionRef: "",
        notes: "",
      });
    } catch (error) {
      setPaymentError(error instanceof Error ? error.message : "Could not record payment.");
    } finally {
      setSavingPayment(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Branded Workspace Header & Quick Actions */}
      <div className="rounded-2xl border border-[#EAE5EF] bg-white p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 shadow-[0_1px_2px_rgba(24,18,31,0.03)]">
        <div className="flex items-center gap-3.5 min-w-0">
          <BusinessBrandMark
            name={currentBusiness?.name}
            logoUrl={currentBusiness?.logo_url}
            size="lg"
          />
          <div className="min-w-0">
            <h1 className="!text-xl sm:!text-2xl font-bold tracking-tight text-[#18121F] truncate">
              {currentBusiness?.name || "Business"} Dashboard
            </h1>
            <p className="text-xs sm:text-sm text-[#716879] mt-0.5">
              {formatAttendanceDateLabel(todayLocalDate)} • Live overview of members, collections, and renewals.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            size="sm"
            variant="outline"
            onClick={() => router.push("/business/reports")}
            className="text-xs gap-1.5 h-9"
          >
            <BarChart3 className="w-3.5 h-3.5" style={{ color: "var(--brand-primary, #581C87)" }} />{" "}
            Reports
          </Button>

          <Button
            size="sm"
            variant="outline"
            onClick={() => setNewLeadOpen(true)}
            className="text-xs gap-1.5 h-9"
          >
            <UserPlus className="w-3.5 h-3.5" style={{ color: "var(--brand-primary, #581C87)" }} />{" "}
            Add Lead
          </Button>

          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              if (membersWithBalance.length > 0) {
                setPaymentForm((prev) => ({
                  ...prev,
                  membershipId: membersWithBalance[0].current_membership?.id || "",
                  amount: membersWithBalance[0].current_membership?.balance_amount || 0,
                }));
              }
              setPaymentError(null);
              setCollectPaymentOpen(true);
            }}
            className="text-xs gap-1.5 h-9"
          >
            <CreditCard className="w-3.5 h-3.5 text-emerald-600" /> Collect Balance
          </Button>

          <Button
            size="sm"
            onClick={() => router.push("/business/members/new")}
            disabled={memberCapacity !== null && !memberCapacity.can_add_members}
            title={
              memberCapacity && !memberCapacity.can_add_members
                ? "Member capacity reached. Contact platform administrator to upgrade."
                : "Add a new member"
            }
            className="text-xs gap-1.5 h-9"
          >
            <Plus className="w-3.5 h-3.5" /> New Member
          </Button>
        </div>
      </div>

      <MemberCapacityBanner capacity={memberCapacity} />

      {/* 4 Core KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Active & Total Members */}
        <Card className="border-[#EAE5EF] bg-white hover:border-[var(--brand-soft-border,#D8C9EC)] transition overflow-hidden">
          <div className="h-1 w-full" style={{ backgroundColor: "var(--brand-primary, #581C87)" }} />
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#716879] uppercase tracking-wider">
                Active Members
              </span>
              <div
                style={{
                  backgroundColor: "var(--brand-soft, #F3EFF7)",
                  color: "var(--brand-primary, #581C87)",
                }}
                className="h-8 w-8 rounded-lg flex items-center justify-center"
              >
                <Users className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2.5 text-2xl font-bold text-[#18121F]">
              {activeMembers.length}
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-xs text-[#716879] flex-wrap">
              <span className="font-semibold text-[#18121F]">{nonArchivedMembers.length} total</span>
              <span>•</span>
              <span className={expiredMembers.length > 0 ? "text-rose-600 font-medium" : ""}>
                {expiredMembers.length} expired
              </span>
            </div>
            {memberCapacity && memberCapacity.status !== "unavailable" && memberCapacity.member_count !== null && (
              <div className="mt-2.5 pt-2.5 border-t border-[#EAE5EF] space-y-1">
                <div className="flex items-center justify-between text-[11px] font-medium text-[#18121F] tabular-nums">
                  <span>
                    {memberCapacity.is_unlimited || memberCapacity.member_limit === null
                      ? `${memberCapacity.member_count} / Unlimited`
                      : `${memberCapacity.member_count} / ${memberCapacity.member_limit} Members`}
                  </span>
                  {!memberCapacity.is_unlimited && memberCapacity.usage_percent !== null && (
                    <span
                      className={
                        memberCapacity.status === "exceeded" || memberCapacity.status === "limit_reached"
                          ? "text-rose-600 font-semibold"
                          : memberCapacity.status === "upgrade_90" || memberCapacity.status === "warning_80"
                            ? "text-amber-700 font-semibold"
                            : "text-[#716879]"
                      }
                    >
                      {memberCapacity.usage_percent}% Used
                    </span>
                  )}
                </div>
                {!memberCapacity.is_unlimited && memberCapacity.member_limit !== null && (
                  <div className="text-[11px] text-[#716879]">
                    {memberCapacity.remaining} Remaining
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Renewals Due */}
        <Card className="border-[#EAE5EF] bg-white hover:border-amber-300 transition overflow-hidden">
          <div className="h-1 w-full bg-amber-500" />
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#716879] uppercase tracking-wider">
                Renewals Due
              </span>
              <div className="h-8 w-8 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center">
                <RefreshCw className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2.5 text-2xl font-bold text-[#18121F]">
              {urgentRenewals.length}
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-xs text-[#716879]">
              <span className="text-amber-700 font-medium">{expiringSoon.length} expiring</span>
              {gracePeriodEnabled && (
                <>
                  <span>•</span>
                  <span>{inGracePeriod.length} in grace</span>
                </>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Pending Balance */}
        <Card className="border-[#EAE5EF] bg-white hover:border-rose-200 transition overflow-hidden">
          <div className="h-1 w-full bg-rose-500" />
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#716879] uppercase tracking-wider">
                Pending Balance
              </span>
              <div className="h-8 w-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center">
                <AlertTriangle className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2.5 text-2xl font-bold text-rose-700">
              {formatCurrency(totalOutstandingBalance)}
            </div>
            <div className="mt-1 text-xs text-[#716879]">
              From {membersWithBalance.length}{" "}
              {membersWithBalance.length === 1 ? "member" : "members"} with dues
            </div>
          </CardContent>
        </Card>

        {/* Total Collection */}
        <Card className="border-[#EAE5EF] bg-white hover:border-emerald-200 transition overflow-hidden">
          <div className="h-1 w-full bg-emerald-600" />
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#716879] uppercase tracking-wider">
                Total Collection
              </span>
              <div className="h-8 w-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
                <ArrowUpRight className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2.5 text-2xl font-bold text-[#18121F]">
              {formatCurrency(totalCollection)}
            </div>
            <div className="mt-1 text-xs text-[#716879]">
              {businessPayments.length}{" "}
              {businessPayments.length === 1 ? "payment" : "payments"} recorded
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Compact Today's Attendance Summary */}
      {attendanceEnabled && (
        <Card className="border-[#EAE5EF] bg-white">
          <CardContent className="p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div
                  style={{
                    backgroundColor: "var(--brand-soft, #F3EFF7)",
                    color: "var(--brand-primary, #581C87)",
                  }}
                  className="h-8 w-8 rounded-lg flex items-center justify-center shrink-0"
                >
                  <UserCheck className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-[#18121F]">
                    Today&apos;s Attendance Summary
                  </h2>
                  <p className="text-[11px] text-[#716879]">
                    {formatAttendanceDateLabel(todayAttendance.todayDate || todayLocalDate)} •{" "}
                    {todayAttendedCount} checked in ({attendanceRatio}% of active members)
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {qrAttendanceEnabled && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => setDeskQrOpen(true)}
                    className="text-xs gap-1.5 h-8"
                  >
                    <QrCode className="w-3.5 h-3.5" /> Show Desk QR
                  </Button>
                )}
                <Link href="/business/members">
                  <Button size="sm" variant="outline" className="text-xs gap-1.5 h-8">
                    <UserCheck
                      className="w-3.5 h-3.5"
                      style={{ color: "var(--brand-primary, #581C87)" }}
                    />{" "}
                    Quick Check-In
                  </Button>
                </Link>
              </div>
            </div>

            {/* Subtle visual check-in ratio bar */}
            <div className="h-1.5 w-full rounded-full bg-[#F3EFF7] overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${Math.max(todayAttendedCount > 0 ? 4 : 0, attendanceRatio)}%`,
                  backgroundColor: "var(--brand-primary, #581C87)",
                }}
              />
            </div>

            {todayAttendance.loading ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-14 rounded-xl bg-[#FAFAFC] animate-pulse" />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] px-3.5 py-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                    <span className="text-xs font-medium text-[#716879]">Present</span>
                  </div>
                  <span className="text-lg font-bold text-[#18121F]">
                    {todayAttendance.todaySummary.present}
                  </span>
                </div>
                <div className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] px-3.5 py-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-amber-500" />
                    <span className="text-xs font-medium text-[#716879]">Late</span>
                  </div>
                  <span className="text-lg font-bold text-[#18121F]">
                    {todayAttendance.todaySummary.late}
                  </span>
                </div>
                <div className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] px-3.5 py-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-rose-500" />
                    <span className="text-xs font-medium text-[#716879]">Absent</span>
                  </div>
                  <span className="text-lg font-bold text-[#18121F]">
                    {todayAttendance.todaySummary.absent}
                  </span>
                </div>
                <div className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] px-3.5 py-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-blue-500" />
                    <span className="text-xs font-medium text-[#716879]">Leave</span>
                  </div>
                  <span className="text-lg font-bold text-[#18121F]">
                    {todayAttendance.todaySummary.leave}
                  </span>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Charts Row: Revenue & Membership Growth + Member Health */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2 border-[#EAE5EF] bg-white">
          <CardHeader className="p-5 pb-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <CardTitle className="text-sm font-semibold text-[#18121F]">
                {chartView === "revenue" ? "Collections Snapshot" : "Membership Growth"}
              </CardTitle>
              <CardDescription className="text-xs text-[#716879]">
                {chartView === "revenue"
                  ? "Recent recorded member payments."
                  : "New members joined per month from stored records."}
              </CardDescription>
            </div>
            <div className="inline-flex rounded-lg border border-[#EAE5EF] bg-[#FAFAFC] p-0.5 text-xs self-start">
              <button
                type="button"
                onClick={() => setChartView("revenue")}
                className={`px-2.5 py-1 rounded-md font-medium transition cursor-pointer ${
                  chartView === "revenue"
                    ? "bg-white text-[var(--brand-primary,#581C87)] shadow-2xs font-semibold"
                    : "text-[#716879]"
                }`}
              >
                Revenue
              </button>
              <button
                type="button"
                onClick={() => setChartView("growth")}
                className={`px-2.5 py-1 rounded-md font-medium transition cursor-pointer ${
                  chartView === "growth"
                    ? "bg-white text-[var(--brand-primary,#581C87)] shadow-2xs font-semibold"
                    : "text-[#716879]"
                }`}
              >
                Growth
              </button>
            </div>
          </CardHeader>
          <CardContent className="p-5 pt-2">
            {chartView === "revenue" ? (
              paymentTrend.length > 0 ? (
                <MiniBarChart data={paymentTrend} color="var(--brand-primary, #581C87)" />
              ) : (
                <p className="py-12 text-center text-xs text-[#716879]">No payment history yet.</p>
              )
            ) : growthTrend.length > 0 ? (
              <MiniBarChart
                data={growthTrend}
                color="var(--brand-secondary, #9333EA)"
                prefix=""
              />
            ) : (
              <p className="py-12 text-center text-xs text-[#716879]">No member join records yet.</p>
            )}
          </CardContent>
        </Card>

        <Card className="border-[#EAE5EF] bg-white">
          <CardHeader className="p-5 pb-2">
            <CardTitle className="text-sm font-semibold text-[#18121F]">Member Health</CardTitle>
            <CardDescription className="text-xs text-[#716879]">
              Current membership status breakdown.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-5 pt-3">
            <DonutChart values={memberMix} />
          </CardContent>
        </Card>
      </div>

      {/* Action Queues & Live Feeds */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Cols: Expiring Members + Recent Collections */}
        <div className="lg:col-span-2 space-y-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-bold text-[#18121F]">
                  {gracePeriodEnabled ? "Upcoming Renewals & Grace Period" : "Upcoming Renewals"}
                </h2>
                <Badge variant="warning" className="text-[11px]">
                  {urgentRenewals.length} Due
                </Badge>
              </div>
              <Link
                href="/business/renewals-payments"
                style={{ color: "var(--brand-primary, #581C87)" }}
                className="text-xs font-semibold hover:underline"
              >
                View Pipeline →
              </Link>
            </div>

            {urgentRenewals.length === 0 ? (
              <Card className="p-6 text-center border-[#EAE5EF]">
                <CheckCircle2 className="w-8 h-8 mx-auto text-emerald-500 mb-2" />
                <p className="text-sm font-medium text-[#18121F]">
                  All memberships are up to date!
                </p>
                <p className="text-xs text-[#716879] mt-1">
                  No members are currently expiring soon or in grace period.
                </p>
              </Card>
            ) : (
              <div className="space-y-2.5">
                {urgentRenewals.slice(0, 5).map((member) => {
                  const mship = member.current_membership;

                  return (
                    <div
                      key={member.id}
                      className="p-4 rounded-xl border border-[#EAE5EF] bg-white hover:border-[#D8C9EC] transition flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Link
                            href={`/business/members/${member.id}`}
                            className="font-semibold text-[#18121F] hover:text-[var(--brand-primary,#581C87)] text-sm"
                          >
                            {member.full_name}
                          </Link>
                          <MemberStatusBadge
                            status={member.status}
                            className="text-[10px]"
                          />
                          <span className="text-xs text-[#716879] font-mono">
                            {member.member_code}
                          </span>
                        </div>

                        <div className="mt-1 flex flex-wrap items-center gap-2.5 text-xs text-[#716879]">
                          <span>{mship?.plan_name}</span>
                          <span>•</span>
                          <span>
                            Ends{" "}
                            <strong className="text-[#18121F]">
                              {formatDate(mship?.end_date)}
                            </strong>
                          </span>
                          {mship?.balance_amount ? (
                            <>
                              <span>•</span>
                              <span className="text-rose-600 font-semibold">
                                Due: {formatCurrency(mship.balance_amount)}
                              </span>
                            </>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <Button
                          size="sm"
                          variant="whatsapp"
                          onClick={() => handleSendReminder(member)}
                          className="text-xs gap-1.5 h-8"
                        >
                          <MessageSquare className="w-3.5 h-3.5" /> WhatsApp
                        </Button>

                        <a href={`tel:${member.phone}`}>
                          <Button size="sm" variant="outline" className="h-8 w-8 p-0">
                            <Phone className="w-3.5 h-3.5 text-[#716879]" />
                          </Button>
                        </a>

                        <Link href="/business/renewals-payments">
                          <Button size="sm" className="text-xs h-8">
                            Renew
                          </Button>
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Recent Collections */}
          <Card className="border-[#EAE5EF] bg-white">
            <CardHeader className="p-5 pb-3 flex flex-row items-center justify-between">
              <CardTitle className="text-sm font-bold text-[#18121F]">
                Recent Collections
              </CardTitle>
              <Link
                href="/business/renewals-payments"
                style={{ color: "var(--brand-primary, #581C87)" }}
                className="text-xs font-semibold hover:underline"
              >
                All Transactions →
              </Link>
            </CardHeader>
            <CardContent className="p-5 pt-0 space-y-2">
              {businessPayments.length === 0 ? (
                <p className="text-xs text-[#716879] py-4 text-center">No payments recorded yet.</p>
              ) : (
                businessPayments.slice(0, 4).map((pay) => (
                  <div
                    key={pay.id}
                    className="p-3 rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] flex items-center justify-between text-xs gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="h-8 w-8 rounded-full bg-emerald-50 text-emerald-700 flex items-center justify-center font-bold text-[10px] uppercase shrink-0">
                        {pay.payment_mode === "cash" ? "Cash" : "UPI"}
                      </div>
                      <div className="min-w-0">
                        <Link
                          href={`/business/members/${pay.member_id}`}
                          className="font-semibold text-[#18121F] hover:text-[var(--brand-primary,#581C87)] truncate block"
                        >
                          {pay.member_name}
                        </Link>
                        <div className="text-[11px] text-[#716879] truncate">
                          {pay.plan_name} • {formatDate(pay.paid_at)}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="font-bold text-emerald-700">
                        +{formatCurrency(pay.amount)}
                      </div>
                      <span className="text-[10px] text-[#716879] font-mono">
                        {pay.transaction_ref}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right 1 Col: Leads to Call (Live + Public) & Recent Activity */}
        <div className="space-y-5">
          <Card className="border-[#EAE5EF] bg-white">
            <CardHeader className="p-4 pb-2 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-sm font-bold text-[#18121F]">Leads to Call</CardTitle>
                <CardDescription className="text-xs text-[#716879]">
                  {mergedLeads.length} active {mergedLeads.length === 1 ? "inquiry" : "inquiries"}
                </CardDescription>
              </div>
              <Link
                href="/business/leads"
                style={{ color: "var(--brand-primary, #581C87)" }}
                className="text-xs font-semibold hover:underline"
              >
                View Leads
              </Link>
            </CardHeader>
            <CardContent className="p-4 pt-2 space-y-2">
              {mergedLeads.length === 0 ? (
                <p className="text-xs text-[#716879] py-4 text-center">
                  No open leads awaiting follow-up.
                </p>
              ) : (
                mergedLeads.slice(0, 4).map((lead) => (
                  <div
                    key={lead.id}
                    className="p-2.5 rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[#18121F] truncate">{lead.full_name}</div>
                      <div className="text-[11px] text-[#716879] capitalize truncate">
                        {lead.source.replace(/_/g, " ")}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <a
                        href={buildWhatsAppLink(
                          lead.phone,
                          `Hi ${lead.full_name}, following up from ${currentBusiness?.name}!`
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-8 w-8 inline-flex items-center justify-center rounded-lg bg-[#25D366] text-white hover:bg-[#20ba5a]"
                        title="WhatsApp Lead"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                      </a>
                      <a
                        href={`tel:${lead.phone}`}
                        className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-[#EAE5EF] bg-white text-[#716879] hover:text-[#18121F]"
                        title="Call Lead"
                      >
                        <Phone className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          {/* Recent Activity (Latest 5) */}
          <Card className="border-[#EAE5EF] bg-white">
            <CardHeader className="p-4 pb-2 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-sm font-bold text-[#18121F] flex items-center gap-1.5">
                  <Activity
                    className="w-4 h-4"
                    style={{ color: "var(--brand-primary, #581C87)" }}
                  />
                  Recent Activity
                </CardTitle>
                <CardDescription className="text-xs text-[#716879]">
                  Latest 5 workspace events
                </CardDescription>
              </div>
              <Link
                href="/business/settings"
                style={{ color: "var(--brand-primary, #581C87)" }}
                className="text-xs font-semibold hover:underline"
              >
                Logs
              </Link>
            </CardHeader>
            <CardContent className="p-4 pt-2 space-y-2">
              {businessLogs.length === 0 ? (
                <p className="text-xs text-[#716879] py-4 text-center">No activity logged yet.</p>
              ) : (
                businessLogs.slice(0, 5).map((log) => (
                  <div
                    key={log.id}
                    className="rounded-lg border border-[#EAE5EF] bg-[#FAFAFC] px-3 py-2 text-xs space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#18121F] truncate">{log.action}</span>
                      <span className="text-[10px] text-[#716879] whitespace-nowrap inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" /> {formatDate(log.created_at)}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#716879] line-clamp-2">{log.description}</p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Desk QR Modal (Read-Only when QR enabled by Super Admin) */}
      <Dialog open={deskQrOpen} onOpenChange={setDeskQrOpen} className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Business QR Attendance Poster</DialogTitle>
          <DialogDescription>
            Display or print this code at reception for active member check-ins.
          </DialogDescription>
        </DialogHeader>
        {currentBusiness?.attendance_qr_token && (
          <QrAttendancePosterCard
            businessName={currentBusiness.name}
            qrToken={currentBusiness.attendance_qr_token}
            variant="modal"
          />
        )}
      </Dialog>

      {/* MODAL 1: ADD LEAD */}
      <Dialog open={newLeadOpen} onOpenChange={setNewLeadOpen}>
        <DialogHeader>
          <DialogTitle>Add Walk-In / Inquiry Lead</DialogTitle>
          <DialogDescription>
            Log a prospective customer to follow up and convert later.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleCreateLead} className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#18121F]">Full Name *</label>
            <Input
              required
              placeholder="e.g. Aditya Nair"
              value={leadForm.fullName}
              onChange={(e) => setLeadForm({ ...leadForm, fullName: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Phone Number *</label>
              <Input
                required
                placeholder="e.g. 9876543210"
                value={leadForm.phone}
                onChange={(e) => setLeadForm({ ...leadForm, phone: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Source</label>
              <select
                className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
                value={leadForm.source}
                onChange={(e) =>
                  setLeadForm({
                    ...leadForm,
                    source: e.target.value as typeof leadForm.source,
                  })
                }
              >
                <option value="walk_in">Walk-in</option>
                <option value="instagram">Instagram</option>
                <option value="referral">Referral</option>
                <option value="google">Google</option>
                <option value="flyer">Flyer</option>
                <option value="other">Other</option>
              </select>
            </div>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#18121F]">Notes</label>
            <Input
              placeholder="Preferred timing or plan interest..."
              value={leadForm.notes}
              onChange={(e) => setLeadForm({ ...leadForm, notes: e.target.value })}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setNewLeadOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Lead</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* MODAL 3: COLLECT BALANCE */}
      <Dialog open={collectPaymentOpen} onOpenChange={setCollectPaymentOpen}>
        <DialogHeader>
          <DialogTitle>Collect Pending Balance</DialogTitle>
          <DialogDescription>
            Record a full or partial payment against an existing due balance.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleCollectPayment} className="space-y-4">
          {membersWithBalance.length === 0 ? (
            <p className="text-xs text-[#716879] py-4 text-center">
              All member balances are currently cleared!
            </p>
          ) : (
            <>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#18121F]">Member *</label>
                <select
                  className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
                  value={paymentForm.membershipId}
                  onChange={(e) => {
                    const m = membersWithBalance.find(
                      (item) => item.current_membership?.id === e.target.value
                    );
                    setPaymentForm({
                      ...paymentForm,
                      membershipId: e.target.value,
                      amount: m?.current_membership?.balance_amount || 0,
                    });
                  }}
                >
                  {membersWithBalance.map((m) => (
                    <option key={m.id} value={m.current_membership?.id || ""}>
                      {m.full_name} — Due {formatCurrency(m.current_membership?.balance_amount || 0)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#18121F]">Amount (₹) *</label>
                  <Input
                    type="number"
                    min={1}
                    required
                    value={paymentForm.amount}
                    onChange={(e) =>
                      setPaymentForm({ ...paymentForm, amount: Number(e.target.value) })
                    }
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#18121F]">Mode</label>
                  <select
                    className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
                    value={paymentForm.paymentMode}
                    onChange={(e) =>
                      setPaymentForm({
                        ...paymentForm,
                        paymentMode: e.target.value as typeof paymentForm.paymentMode,
                      })
                    }
                  >
                    <option value="upi">UPI / QR</option>
                    <option value="cash">Cash</option>
                    <option value="manual">Bank Transfer</option>
                  </select>
                </div>
              </div>
            </>
          )}
          {paymentError && (
            <p role="alert" className="text-sm font-medium text-rose-700">
              {paymentError}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setCollectPaymentOpen(false)}>
              Cancel
            </Button>
            {membersWithBalance.length > 0 && (
              <Button type="submit" disabled={savingPayment}>
                {savingPayment ? "Saving..." : "Record Payment"}
              </Button>
            )}
          </DialogFooter>
        </form>
      </Dialog>
    </div>
  );
}
