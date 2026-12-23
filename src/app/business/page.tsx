"use client";

import React, { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDataStore } from "@/lib/use-store";
import { useAttendance } from "@/lib/use-attendance";
import { formatCurrency, formatDate, buildWhatsAppLink, getDaysRemaining } from "@/lib/utils";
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
  Activity,
  Clock,
  BarChart3,
  X,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/empty-state";
import { StatCard } from "@/components/ui/stat-card";
import { useToast } from "@/components/ui/toast";
import { toast as sonnerToast } from "sonner";
import { AnimatedNumber, MotionFadeIn } from "@/components/ui/motion-primitives";
import { celebratePayment } from "@/lib/celebrate";
import { MiniBarChart, DonutChart } from "@/components/ui/analytics-charts";
import { BusinessBrandMark } from "@/components/layout/business-brand-mark";
import { MemberCapacityBanner } from "@/components/business/member-capacity-banner";
import { MemberStatusBadge } from "@/components/members/member-status-badge";
import { QuickAttendanceBar } from "@/components/members/quick-attendance-bar";
import type { Lead } from "@/types";

export default function BusinessDashboardPage() {
  const router = useRouter();
  const toast = useToast();
  const {
    currentBusiness,
    businessMembers,
    businessPlans,
    businessPayments,
    businessLeads,
    businessTemplates,
    businessLogs,
    memberCapacity,
    addLead,
    recordPayment,
  } = useDataStore();

  const attendanceEnabled = currentBusiness?.attendance_enabled !== false;
  const manualAttendanceEnabled =
    attendanceEnabled && currentBusiness?.manual_attendance_enabled !== false;
  const gracePeriodEnabled = currentBusiness?.grace_period_enabled === true;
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
  const [actionBucket, setActionBucket] = useState<"today" | "week" | "overdue">("week");
  const [onboardingDismissedLocal, setOnboardingDismissedLocal] = useState(false);
  const [firstReminderSentLocal, setFirstReminderSentLocal] = useState(false);

  const isClientHydrated = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );

  const onboardingDismissed =
    onboardingDismissedLocal ||
    (isClientHydrated &&
      Boolean(currentBusiness?.id) &&
      (() => {
        try {
          return (
            window.localStorage.getItem(`memsubs-onboarding-dismissed-${currentBusiness?.id}`) ===
            "1"
          );
        } catch {
          return false;
        }
      })());

  const firstReminderSent =
    firstReminderSentLocal ||
    (isClientHydrated &&
      Boolean(currentBusiness?.id) &&
      (() => {
        try {
          return (
            window.localStorage.getItem(`memsubs-first-reminder-${currentBusiness?.id}`) === "1"
          );
        } catch {
          return false;
        }
      })());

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

  const activePoolMembers = useMemo(
    () => [
      ...activeMembers,
      ...expiringSoon,
      ...(gracePeriodEnabled ? inGracePeriod : []),
    ],
    [activeMembers, expiringSoon, gracePeriodEnabled, inGracePeriod]
  );
  const activePoolCount = activePoolMembers.length;
  const activePoolMemberIds = useMemo(
    () => new Set(activePoolMembers.map((m) => m.id)),
    [activePoolMembers]
  );
  const todayAttendedCount =
    todayAttendance.todaySummary.present + todayAttendance.todaySummary.late;
  const activeAttendedTodayCount = useMemo(
    () =>
      todayAttendance.records.filter(
        (r) =>
          (r.status === "present" || r.status === "late") &&
          activePoolMemberIds.has(r.member_id)
      ).length,
    [todayAttendance.records, activePoolMemberIds]
  );
  const attendanceRatio =
    activePoolCount > 0
      ? Math.min(100, Math.round((activeAttendedTodayCount / activePoolCount) * 100))
      : 0;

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
    setFirstReminderSentLocal(true);
    if (currentBusiness?.id && typeof window !== "undefined") {
      try {
        window.localStorage.setItem(`memsubs-first-reminder-${currentBusiness.id}`, "1");
      } catch {
        // Ignore storage errors
      }
    }
    toast.success("WhatsApp reminder opened", `Pre-filled reminder ready for ${member.full_name}.`);
  };

  const handleCreateLead = (e: React.FormEvent) => {
    e.preventDefault();
    if (!leadForm.fullName || !leadForm.phone) {
      toast.error("Missing details", "Please enter both Name and Phone.");
      return;
    }
    addLead(leadForm);
    toast.success("Lead added", `${leadForm.fullName} added to your follow-up list.`);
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
      toast.error("Invalid payment", "Please select a member with balance and specify a valid amount.");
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
      celebratePayment();
      sonnerToast.success("Payment saved ✅", {
        description: `${formatCurrency(paymentForm.amount)} recorded successfully.`,
      });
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

  const timeGreeting = useMemo(() => {
    if (!isClientHydrated) return { label: "Welcome back", emoji: "👋" };
    const hour = new Date().getHours();
    if (hour < 12) return { label: "Good morning", emoji: "👋" };
    if (hour < 17) return { label: "Good afternoon", emoji: "☀️" };
    return { label: "Good evening", emoji: "🌙" };
  }, [isClientHydrated]);

  const openCollectModal = () => {
    if (membersWithBalance.length > 0) {
      setPaymentForm((prev) => ({
        ...prev,
        membershipId: membersWithBalance[0].current_membership?.id || "",
        amount: membersWithBalance[0].current_membership?.balance_amount || 0,
      }));
    }
    setPaymentError(null);
    setCollectPaymentOpen(true);
  };

  return (
    <div className="space-y-6">
      {/* Branded Workspace Greeting & Quick Actions */}
      <MotionFadeIn>
        <div className="rounded-2xl border border-[#E6DDF0] bg-white p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 shadow-[var(--memsubs-shadow-card)]">
          <div className="flex items-start sm:items-center gap-3.5 min-w-0">
            <BusinessBrandMark
              name={currentBusiness?.name}
              logoUrl={currentBusiness?.logo_url}
              size="lg"
            />
            <div className="min-w-0">
              <h1 className="!text-xl sm:!text-2xl font-bold tracking-tight text-[#18121F] break-words leading-snug">
                {timeGreeting.label} {timeGreeting.emoji}
              </h1>
              <p className="text-xs sm:text-sm text-[#5F5768] mt-0.5 break-words">
                <span className="font-semibold text-[#18121F]">
                  {currentBusiness?.name || "Your Workspace"}
                </span>{" "}
                · {formatAttendanceDateLabel(todayLocalDate)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => router.push("/business/reports")}
              className="text-xs gap-1.5 h-9 text-[#5F5768] hover:text-[#581C87]"
            >
              <BarChart3 className="w-4 h-4" /> Reports
            </Button>

            <Button
              size="sm"
              variant="ghost"
              onClick={() => setNewLeadOpen(true)}
              className="text-xs gap-1.5 h-9 text-[#5F5768] hover:text-[#581C87]"
            >
              <UserPlus className="w-4 h-4" /> Add Lead
            </Button>

            <Button
              size="sm"
              variant="outline"
              onClick={openCollectModal}
              className="text-xs gap-1.5 h-9 border-[#E5DAF1] text-[#18121F]"
            >
              <CreditCard className="w-4 h-4 text-emerald-600" /> Collect Balance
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
              className="text-xs gap-1.5 h-9 shadow-sm"
            >
              <Plus className="w-4 h-4" /> New Member
            </Button>
          </div>
        </div>
      </MotionFadeIn>

      <MemberCapacityBanner capacity={memberCapacity} />

      {/* First-Run Onboarding Checklist (auto-hides once complete or dismissed) */}
      {(() => {
        const hasPlan = businessPlans.length > 0;
        const hasMember = nonArchivedMembers.length > 0;
        const completedCount = [hasPlan, hasMember, firstReminderSent].filter(Boolean).length;
        if (onboardingDismissed || completedCount === 3) return null;
        return (
          <Card className="border-[var(--brand-soft-border,#E5DAF1)] bg-gradient-to-r from-white to-[var(--brand-soft,#F3EFF7)]/55">
            <CardContent className="p-4 sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-bold text-[#18121F]">Quick Setup Checklist</h2>
                    <Badge variant="secondary" className="text-xs">
                      {completedCount} / 3 done
                    </Badge>
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--memsubs-muted,#5F5768)]">
                    Complete these 3 steps to get your daily operations running smoothly.
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Dismiss setup checklist"
                  onClick={() => {
                    setOnboardingDismissedLocal(true);
                    if (currentBusiness?.id && typeof window !== "undefined") {
                      try {
                        window.localStorage.setItem(
                          `memsubs-onboarding-dismissed-${currentBusiness.id}`,
                          "1"
                        );
                      } catch {
                        // Ignore
                      }
                    }
                  }}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--memsubs-muted,#5F5768)] hover:bg-white hover:text-[#18121F] transition"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-3.5 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {[
                  {
                    label: "1. Add a membership plan",
                    done: hasPlan,
                    href: "/business/settings?tab=plans",
                    cta: "Add Plan",
                  },
                  {
                    label: "2. Add your first member",
                    done: hasMember,
                    href: "/business/members/new",
                    cta: "Add Member",
                  },
                  {
                    label: "3. Send your first reminder",
                    done: firstReminderSent,
                    href: "/business/renewals-payments",
                    cta: "Send Reminder",
                  },
                ].map((step) => (
                  <div
                    key={step.label}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                      step.done
                        ? "border-emerald-200 bg-emerald-50/60 text-emerald-800"
                        : "border-[var(--memsubs-border,#EAE5EF)] bg-white text-[#18121F]"
                    }`}
                  >
                    <span className="flex items-center gap-2 font-medium min-w-0">
                      <CheckCircle2
                        className={`h-4 w-4 shrink-0 ${
                          step.done ? "text-emerald-600" : "text-[#C4B5D4]"
                        }`}
                      />
                      <span className={step.done ? "line-through opacity-80 truncate" : "truncate"}>
                        {step.label}
                      </span>
                    </span>
                    {!step.done && (
                      <Link
                        href={step.href}
                        className="shrink-0 font-semibold text-[var(--brand-primary,#581C87)] hover:underline"
                      >
                        {step.cta} →
                      </Link>
                    )}
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        );
      })()}

      {/* 4 Core KPI Cards */}
      <MotionFadeIn delay={0.05}>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
          <StatCard
            label="Active Members"
            value={<AnimatedNumber value={activeMembers.length} />}
            icon={<Users className="w-5 h-5" />}
            tone="brand"
            progressPercent={
              memberCapacity && !memberCapacity.is_unlimited && memberCapacity.usage_percent !== null
                ? memberCapacity.usage_percent
                : undefined
            }
            subtitle={
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-semibold text-[#18121F]">
                    {nonArchivedMembers.length} total
                  </span>
                  <span>•</span>
                  <span className={expiredMembers.length > 0 ? "text-rose-600 font-medium" : ""}>
                    {expiredMembers.length} expired
                  </span>
                </div>
                {memberCapacity &&
                  memberCapacity.status !== "unavailable" &&
                  memberCapacity.member_count !== null && (
                    <div className="pt-1.5 border-t border-[#F1ECF5] flex items-center justify-between text-[11px] font-medium text-[#18121F] tabular-nums gap-2">
                      <span>
                        {memberCapacity.is_unlimited || memberCapacity.member_limit === null
                          ? `${memberCapacity.member_count} members (Unlimited)`
                          : `${memberCapacity.member_count} / ${memberCapacity.member_limit} members used`}
                      </span>
                      {!memberCapacity.is_unlimited && memberCapacity.usage_percent !== null && (
                        <span
                          className={
                            memberCapacity.status === "exceeded" ||
                            memberCapacity.status === "limit_reached"
                              ? "text-rose-600 font-semibold"
                              : memberCapacity.status === "upgrade_90" ||
                                  memberCapacity.status === "warning_80"
                                ? "text-amber-700 font-semibold"
                                : "text-[#5F5768]"
                          }
                        >
                          {memberCapacity.usage_percent}%
                        </span>
                      )}
                    </div>
                  )}
              </div>
            }
          />

          <StatCard
            label="Renewals Due"
            value={<AnimatedNumber value={urgentRenewals.length} />}
            icon={<RefreshCw className="w-5 h-5" />}
            tone={urgentRenewals.length > 0 ? "amber" : "emerald"}
            subtitle={
              <div className="flex items-center gap-1.5">
                <span className="text-amber-700 font-medium">{expiringSoon.length} expiring</span>
                {gracePeriodEnabled && (
                  <>
                    <span>•</span>
                    <span>{inGracePeriod.length} in grace</span>
                  </>
                )}
              </div>
            }
          />

          <StatCard
            label="Pending Balance"
            highlight={totalOutstandingBalance > 0}
            value={
              <AnimatedNumber
                value={totalOutstandingBalance}
                formatter={formatCurrency}
                className={totalOutstandingBalance > 0 ? "text-rose-700" : "text-[#18121F]"}
              />
            }
            icon={<AlertTriangle className="w-5 h-5" />}
            tone={totalOutstandingBalance > 0 ? "rose" : "emerald"}
            subtitle={
              totalOutstandingBalance > 0
                ? `From ${membersWithBalance.length} ${
                    membersWithBalance.length === 1 ? "member" : "members"
                  } with dues`
                : "All dues cleared!"
            }
            action={
              totalOutstandingBalance > 0 ? (
                <Button
                  size="sm"
                  onClick={openCollectModal}
                  className="w-full h-9 text-xs gap-1.5 bg-rose-600 hover:bg-rose-700 text-white shadow-xs"
                >
                  <CreditCard className="w-3.5 h-3.5" /> Collect
                </Button>
              ) : undefined
            }
          />

          <StatCard
            label="Total Collection"
            value={<AnimatedNumber value={totalCollection} formatter={formatCurrency} />}
            icon={<ArrowUpRight className="w-5 h-5" />}
            tone="emerald"
            subtitle={`${businessPayments.length} ${
              businessPayments.length === 1 ? "payment" : "payments"
            } recorded`}
          />
        </div>
      </MotionFadeIn>

      {/* Unified Today's Attendance Summary & Quick Check-In */}
      {attendanceEnabled && (
        <Card className="border-[#EAE5EF] bg-white shadow-2xs overflow-visible">
          <CardContent className="p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex items-center gap-3">
                <div
                  style={{
                    backgroundColor: "var(--brand-soft, #F3EFF7)",
                    color: "var(--brand-primary, #581C87)",
                  }}
                  className="h-9 w-9 rounded-xl flex items-center justify-center shrink-0 ring-1 ring-[var(--brand-soft-border,#E5DAF1)]"
                >
                  <UserCheck className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-bold text-[#18121F]">
                      Today&apos;s Attendance Summary
                    </h2>
                    <Badge
                      variant="secondary"
                      className="text-[10px] font-semibold bg-[#F3EFF7] text-[#581C87] border border-[#E5DAF1] tabular-nums"
                    >
                      {attendanceRatio}% check-in rate
                    </Badge>
                  </div>
                  <p className="text-xs text-[#5F5768] mt-0.5 tabular-nums">
                    {formatAttendanceDateLabel(todayAttendance.todayDate || todayLocalDate)} •{" "}
                    {activePoolCount > 0
                      ? `${activeAttendedTodayCount} of ${activePoolCount} active members checked in`
                      : `${todayAttendedCount} checked in today`}
                    {activePoolCount > 0 && todayAttendedCount > activeAttendedTodayCount
                      ? ` (${todayAttendedCount} total)`
                      : ""}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Link href="/business/members">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-9 px-3 text-xs font-medium gap-1.5 border-[#EAE5EF] hover:border-[#D8C4EC] hover:bg-[#FAF7FC]"
                  >
                    View Members <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Button>
                </Link>
              </div>
            </div>

            {/* Subtle visual check-in ratio bar */}
            <div
              role="progressbar"
              aria-label="Today's member attendance rate"
              aria-valuenow={attendanceRatio}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-1.5 w-full rounded-full bg-[#F3EFF7] overflow-hidden"
            >
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${Math.max(activeAttendedTodayCount > 0 ? 4 : 0, attendanceRatio)}%`,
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
                <div
                  className={`rounded-xl border px-3.5 py-3 flex items-center justify-between transition-colors ${
                    todayAttendance.todaySummary.present > 0
                      ? "border-emerald-200/80 bg-emerald-50/50"
                      : "border-[#EAE5EF] bg-[#FAFAFC]"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
                    <span className="text-xs font-medium text-[#5F5768]">Present</span>
                  </div>
                  <div className="flex items-baseline gap-1 tabular-nums">
                    <span className="text-lg font-bold text-[#18121F]">
                      {todayAttendance.todaySummary.present}
                    </span>
                    {activePoolCount > 0 && (
                      <span className="text-xs font-medium text-[#716879]">
                        / {activePoolCount}
                      </span>
                    )}
                  </div>
                </div>
                <div
                  className={`rounded-xl border px-3.5 py-3 flex items-center justify-between transition-colors ${
                    todayAttendance.todaySummary.late > 0
                      ? "border-amber-200/80 bg-amber-50/50"
                      : "border-[#EAE5EF] bg-[#FAFAFC]"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />
                    <span className="text-xs font-medium text-[#5F5768]">Late</span>
                  </div>
                  <span className="text-lg font-bold text-[#18121F] tabular-nums">
                    {todayAttendance.todaySummary.late}
                  </span>
                </div>
                <div
                  className={`rounded-xl border px-3.5 py-3 flex items-center justify-between transition-colors ${
                    todayAttendance.todaySummary.absent > 0
                      ? "border-rose-200/80 bg-rose-50/50"
                      : "border-[#EAE5EF] bg-[#FAFAFC]"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-rose-500" aria-hidden="true" />
                    <span className="text-xs font-medium text-[#5F5768]">Absent</span>
                  </div>
                  <span className="text-lg font-bold text-[#18121F] tabular-nums">
                    {todayAttendance.todaySummary.absent}
                  </span>
                </div>
                <div
                  className={`rounded-xl border px-3.5 py-3 flex items-center justify-between transition-colors ${
                    todayAttendance.todaySummary.leave > 0
                      ? "border-blue-200/80 bg-blue-50/50"
                      : "border-[#EAE5EF] bg-[#FAFAFC]"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-blue-500" aria-hidden="true" />
                    <span className="text-xs font-medium text-[#5F5768]">Leave</span>
                  </div>
                  <span className="text-lg font-bold text-[#18121F] tabular-nums">
                    {todayAttendance.todaySummary.leave}
                  </span>
                </div>
              </div>
            )}

            {manualAttendanceEnabled && (
              <QuickAttendanceBar
                embedded
                members={activePoolMembers}
                todayRecords={todayAttendance.records}
                todayDate={todayAttendance.todayDate || todayLocalDate}
                businessTimezone={businessTimezone}
                loading={todayAttendance.loading}
                onCheckIn={todayAttendance.checkIn}
                onCheckOut={todayAttendance.checkOut}
              />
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
              <CardDescription className="text-xs text-[#5F5768]">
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
                    : "text-[#5F5768]"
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
                    : "text-[#5F5768]"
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
                <p className="py-12 text-center text-xs text-[#5F5768]">No payment history yet.</p>
              )
            ) : growthTrend.length > 0 ? (
              <MiniBarChart
                data={growthTrend}
                color="var(--brand-secondary, #9333EA)"
                prefix=""
              />
            ) : (
              <p className="py-12 text-center text-xs text-[#5F5768]">No member join records yet.</p>
            )}
          </CardContent>
        </Card>

        <Card className="border-[#EAE5EF] bg-white">
          <CardHeader className="p-5 pb-2">
            <CardTitle className="text-sm font-semibold text-[#18121F]">Member Health</CardTitle>
            <CardDescription className="text-xs text-[#5F5768]">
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
          {/* Needs Action Today — Action Center */}
          {(() => {
            const expiringToday = nonArchivedMembers.filter((m) => {
              const end = m.current_membership?.end_date;
              return end ? getDaysRemaining(end) === 0 : false;
            });
            const expiringWeek = nonArchivedMembers.filter((m) => {
              const end = m.current_membership?.end_date;
              if (!end) return false;
              const d = getDaysRemaining(end);
              return d >= 1 && d <= 7;
            });
            const overdueList = nonArchivedMembers.filter((m) => {
              const end = m.current_membership?.end_date;
              const d = end ? getDaysRemaining(end) : 0;
              return (
                m.status === "expired" ||
                m.status === "grace_period" ||
                (Boolean(end) && d < 0)
              );
            });
            const activeList =
              actionBucket === "today"
                ? expiringToday
                : actionBucket === "week"
                  ? expiringWeek
                  : overdueList;

            return (
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-base font-bold text-[#18121F]">Needs Action Today</h2>
                    <Badge variant="warning" className="text-xs">
                      {expiringToday.length + expiringWeek.length + overdueList.length} Total
                    </Badge>
                  </div>
                  <Link
                    href="/business/renewals-payments"
                    style={{ color: "var(--brand-primary, #581C87)" }}
                    className="text-xs font-semibold hover:underline"
                  >
                    Open Renewals & Payments →
                  </Link>
                </div>

                {/* Action Center Buckets */}
                <div role="tablist" aria-label="Action center categories" className="flex flex-wrap gap-2">
                  {[
                    {
                      id: "today" as const,
                      label: "Expiring Today",
                      count: expiringToday.length,
                      badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
                    },
                    {
                      id: "week" as const,
                      label: "Expiring in 7 Days",
                      count: expiringWeek.length,
                      badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
                    },
                    {
                      id: "overdue" as const,
                      label: "Overdue",
                      count: overdueList.length,
                      badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
                    },
                  ].map((tab) => {
                    const active = actionBucket === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setActionBucket(tab.id)}
                        className={`inline-flex min-h-10 sm:min-h-8 items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                          active
                            ? "bg-[var(--brand-primary,#581C87)] text-white shadow-xs"
                            : "border border-[var(--memsubs-border,#EAE5EF)] bg-white text-[#52495A] hover:border-[var(--brand-soft-border,#E5DAF1)]"
                        }`}
                      >
                        <span>{tab.label}</span>
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[11px] leading-none border ${
                            active ? "bg-white/20 text-white border-transparent" : tab.badgeClass
                          }`}
                        >
                          {tab.count}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {activeList.length === 0 ? (
                  <EmptyState
                    icon={<CheckCircle2 className="h-5 w-5 text-emerald-600" />}
                    title={
                      actionBucket === "today"
                        ? "No memberships expiring today"
                        : actionBucket === "week"
                          ? "No renewals due in the next 7 days"
                          : "No overdue memberships"
                    }
                    description="You are all caught up in this queue. Check other tabs or view your full Renewals pipeline."
                    actionLabel="View Renewals Pipeline"
                    onAction={() => router.push("/business/renewals-payments")}
                  />
                ) : (
                  <div className="space-y-2.5">
                    {activeList.slice(0, 6).map((member) => {
                      const mship = member.current_membership;

                      return (
                        <div
                          key={member.id}
                          className="p-4 rounded-xl border border-[var(--memsubs-border,#EAE5EF)] bg-white hover:border-[var(--brand-soft-border,#D8C9EC)] transition flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <Link
                                href={`/business/members/${member.id}`}
                                className="font-semibold text-[#18121F] hover:text-[var(--brand-primary,#581C87)] text-sm truncate"
                              >
                                {member.full_name}
                              </Link>
                              <MemberStatusBadge status={member.status} />
                              <span className="text-xs text-[var(--memsubs-muted,#5F5768)] font-mono">
                                {member.member_code}
                              </span>
                            </div>

                            <div className="mt-1 flex flex-wrap items-center gap-2.5 text-xs text-[var(--memsubs-muted,#5F5768)]">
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
                                  <span className="text-rose-700 font-semibold">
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
                              className="text-xs gap-1.5"
                            >
                              <MessageSquare className="w-3.5 h-3.5" /> Remind
                            </Button>

                            <a href={`tel:${member.phone}`} aria-label={`Call ${member.full_name}`}>
                              <Button size="icon" variant="outline" title="Call Phone">
                                <Phone className="w-3.5 h-3.5 text-[var(--memsubs-muted,#5F5768)]" />
                              </Button>
                            </a>

                            <Link href="/business/renewals-payments">
                              <Button size="sm" className="text-xs">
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
            );
          })()}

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
                <p className="text-xs text-[#5F5768] py-4 text-center">No payments recorded yet.</p>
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
                        <div className="text-[11px] text-[#5F5768] truncate">
                          {pay.plan_name} • {formatDate(pay.paid_at)}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="font-bold text-emerald-700">
                        +{formatCurrency(pay.amount)}
                      </div>
                      <span className="text-[10px] text-[#5F5768] font-mono">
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
                <CardDescription className="text-xs text-[#5F5768]">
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
                <p className="text-xs text-[#5F5768] py-4 text-center">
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
                      <div className="text-[11px] text-[#5F5768] capitalize truncate">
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
                        className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-[#EAE5EF] bg-white text-[#5F5768] hover:text-[#18121F]"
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
                <CardDescription className="text-xs text-[#5F5768]">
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
                <p className="text-xs text-[#5F5768] py-4 text-center">No activity logged yet.</p>
              ) : (
                businessLogs.slice(0, 5).map((log) => (
                  <div
                    key={log.id}
                    className="rounded-lg border border-[#EAE5EF] bg-[#FAFAFC] px-3 py-2 text-xs space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#18121F] truncate">{log.action}</span>
                      <span className="text-[10px] text-[#5F5768] whitespace-nowrap inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" /> {formatDate(log.created_at)}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#5F5768] line-clamp-2">{log.description}</p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>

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
            <p className="text-xs text-[#5F5768] py-4 text-center">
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
