"use client";

import React, { useState, useMemo, useRef, useEffect } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDataStore } from "@/lib/use-store";
import { useAttendance } from "@/lib/use-attendance";
import { formatCurrency, formatDate, buildWhatsAppLink } from "@/lib/utils";
import {
  DEFAULT_BUSINESS_TIMEZONE,
  getBusinessLocalDateString,
} from "@/lib/attendance-utils";
import {
  Users,
  Search,
  Plus,
  Download,
  Upload,
  MessageSquare,
  Phone,
  RefreshCw,
  CheckCircle2,
  UserCheck,
  RotateCcw,
  Loader2,
  Pencil,
  MoreHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TableSkeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { AnimatedNumber, MotionFadeIn } from "@/components/ui/motion-primitives";
import { useToast } from "@/components/ui/toast";
import { toast as sonnerToast } from "sonner";
import { celebratePayment } from "@/lib/celebrate";
import { getEnabledMemberPaymentModes } from "@/lib/payment-options";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  AttendanceStatusBadge,
  getMemberStatusBadgeClassName,
  MemberAvatar,
  MemberStatusBadge,
} from "@/components/members/member-status-badge";
import { RenewalBalanceSummary } from "@/components/members/renewal-balance-summary";
import { getMemberAuthoritativeFinancialTotals } from "@/lib/member-financials";
import { MemberCapacityBanner } from "@/components/business/member-capacity-banner";
const DataImportWizard = dynamic(
  () => import("@/components/imports/data-import-wizard").then((m) => m.DataImportWizard),
  { ssr: false }
);
const ExportDialog = dynamic(
  () => import("@/components/exports/export-dialog").then((m) => m.ExportDialog),
  { ssr: false }
);
import {
  DEFAULT_MEMBER_DIRECTORY_SORT,
  sortMembersForDirectory,
  type MemberDirectorySort,
} from "@/lib/member-directory-sorting";
import { getMemberPhotoSrc } from "@/lib/member-photo";
import type { Member, MemberAttendance, Membership } from "@/types";

const MEMBER_PAGE_SIZE = 10;
const EMPTY_MEMBERS: Member[] = [];
const EMPTY_MEMBERSHIPS: Membership[] = [];

export default function MembersPage() {
  const router = useRouter();
  const toast = useToast();
  const [renewSubmitting, setRenewSubmitting] = useState(false);
  const [renewFormError, setRenewFormError] = useState("");
  const {
    currentBusiness,
    businessMembers,
    businessMemberships,
    businessPayments,
    businessPlans,
    businessTemplates,
    memberDataMode,
    memberDataError,
    memberCapacity,
    refreshBusinessMemberData,
    renewMembership,
    applyImportedMembers,
    logActivity,
    restoreMember,
  } = useDataStore();

  const memberDataReady = memberDataMode === "database" || memberDataMode === "local";
  const visibleMembers = memberDataReady ? businessMembers : EMPTY_MEMBERS;
  const visibleMemberships = memberDataReady ? businessMemberships : EMPTY_MEMBERSHIPS;

  const existingMemberSummaries = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ms of visibleMemberships) {
      counts.set(ms.member_id, (counts.get(ms.member_id) || 0) + 1);
    }
    return visibleMembers.map((m) => ({
      id: m.id,
      member_code: m.member_code,
      full_name: m.full_name,
      phone: m.phone,
      membership_count: counts.get(m.id) || (m.current_membership ? 1 : 0),
    }));
  }, [visibleMembers, visibleMemberships]);

  const attendanceEnabled = currentBusiness?.attendance_enabled !== false;
  const manualAttendanceEnabled =
    attendanceEnabled && currentBusiness?.manual_attendance_enabled !== false;
  const businessTimezone = currentBusiness?.timezone || DEFAULT_BUSINESS_TIMEZONE;
  const todayLocalDate = useMemo(
    () => getBusinessLocalDateString(new Date(), businessTimezone),
    [businessTimezone]
  );

  // Real attendance records for today (strictly tenant-scoped via server API)
  const attendance = useAttendance({
    date: todayLocalDate,
    enabled: attendanceEnabled,
  });

  const todayRecordByMemberId = useMemo(() => {
    const map = new Map<string, MemberAttendance>();
    for (const r of attendance.records) {
      map.set(r.member_id, r);
    }
    return map;
  }, [attendance.records]);

  const [activeTab, setActiveTab] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedPlanFilter, setSelectedPlanFilter] = useState("all");
  const [joinedFrom, setJoinedFrom] = useState("");
  const [joinedTo, setJoinedTo] = useState("");
  const [expiryFrom, setExpiryFrom] = useState("");
  const [expiryTo, setExpiryTo] = useState("");
  const [sortBy, setSortBy] = useState<MemberDirectorySort>(DEFAULT_MEMBER_DIRECTORY_SORT);
  const [page, setPage] = useState(1);
  const [dateFilterError, setDateFilterError] = useState("");
  const [dateDraft, setDateDraft] = useState({
    joinedFrom: "",
    joinedTo: "",
    expiryFrom: "",
    expiryTo: "",
  });

  // Modals state
  const [renewModalMember, setRenewModalMember] = useState<typeof businessMembers[0] | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [moreActionsOpen, setMoreActionsOpen] = useState(false);
  const moreActionsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!moreActionsOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (moreActionsRef.current && !moreActionsRef.current.contains(event.target as Node)) {
        setMoreActionsOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMoreActionsOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [moreActionsOpen]);
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [rowCheckInBusyId, setRowCheckInBusyId] = useState<string | null>(null);
  const [rowBanner, setRowBanner] = useState<{
    type: "success" | "warning" | "error";
    message: string;
  } | null>(null);

  // Renewal Form
  const [renewalForm, setRenewalForm] = useState({
    planId: businessPlans[0]?.id || "",
    paidAmount: businessPlans[0]?.price || 0,
    paymentMode: "upi" as "cash" | "upi" | "manual" | "razorpay",
    discount: 0,
    extendFromPreviousExpiry: true,
    notes: "",
  });

  // Filtered Members
  const filteredMembers = useMemo(() => {
    return visibleMembers.filter((m) => {
      const isArchived = m.lifecycle_status === "archived";
      if (activeTab === "archived") return isArchived;
      if (isArchived) return false;
      if (activeTab !== "all" && m.status !== activeTab) return false;

      if (selectedPlanFilter !== "all" && m.current_membership?.plan_id !== selectedPlanFilter) {
        return false;
      }
      if (joinedFrom && m.join_date < joinedFrom) return false;
      if (joinedTo && m.join_date > joinedTo) return false;
      const expiryDate = m.current_membership?.end_date || "";
      if (expiryFrom && (!expiryDate || expiryDate < expiryFrom)) return false;
      if (expiryTo && (!expiryDate || expiryDate > expiryTo)) return false;

      if (searchQuery.trim() !== "") {
        const q = searchQuery.toLowerCase();
        const phoneDigits = q.replace(/\D/g, "");
        const matchesName = m.full_name.toLowerCase().includes(q);
        const matchesPhone =
          m.phone.toLowerCase().includes(q) ||
          (phoneDigits.length > 0 && m.phone.replace(/\D/g, "").includes(phoneDigits));
        const matchesCode = m.member_code.toLowerCase().includes(q);
        return matchesName || matchesPhone || matchesCode;
      }

      return true;
    });
  }, [
    visibleMembers,
    activeTab,
    selectedPlanFilter,
    searchQuery,
    joinedFrom,
    joinedTo,
    expiryFrom,
    expiryTo,
  ]);
  const sortedMembers = useMemo(
    () => sortMembersForDirectory(filteredMembers, sortBy, todayLocalDate),
    [filteredMembers, sortBy, todayLocalDate]
  );
  const pageCount = Math.max(1, Math.ceil(sortedMembers.length / MEMBER_PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const paginatedMembers = sortedMembers.slice(
    (currentPage - 1) * MEMBER_PAGE_SIZE,
    currentPage * MEMBER_PAGE_SIZE
  );

  // Tab counts (archived members excluded from directory & status tabs)
  const activeDirectoryMembers = visibleMembers.filter((m) => m.lifecycle_status !== "archived");
  const countArchived = visibleMembers.length - activeDirectoryMembers.length;
  const countAll = activeDirectoryMembers.length;
  const countActive = activeDirectoryMembers.filter((m) => m.status === "active").length;
  const countUpcoming = activeDirectoryMembers.filter((m) => m.status === "upcoming").length;
  const countExpiring = activeDirectoryMembers.filter((m) => m.status === "expiring_soon").length;
  const countGrace = activeDirectoryMembers.filter((m) => m.status === "grace_period").length;
  const countPaused = activeDirectoryMembers.filter((m) => m.status === "paused").length;
  const countExpired = activeDirectoryMembers.filter((m) => m.status === "expired").length;
  const countInactive = activeDirectoryMembers.filter((m) => m.status === "inactive").length;
  const statusFilters = [
    { value: "all", label: "All", count: countAll },
    { value: "active", label: "Active", count: countActive },
    { value: "upcoming", label: "Upcoming", count: countUpcoming },
    { value: "paused", label: "Paused", count: countPaused },
    { value: "expiring_soon", label: "Expiring", count: countExpiring },
    ...(currentBusiness?.grace_period_enabled === true
      ? [{ value: "grace_period", label: "Grace", count: countGrace }]
      : []),
    { value: "expired", label: "Expired", count: countExpired },
    { value: "inactive", label: "Inactive", count: countInactive },
    { value: "archived", label: "Archived", count: countArchived },
  ];

  // Actions
  const handleRenewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renewModalMember || renewSubmitting) return;
    setRenewFormError("");
    const planId = renewalForm.planId || businessPlans[0]?.id || "";
    if (!planId) {
      setRenewFormError("Select a membership plan before confirming renewal.");
      return;
    }
    if (!Number.isFinite(renewalForm.paidAmount) || renewalForm.paidAmount < 0) {
      setRenewFormError("Amount paid must be zero or a positive number.");
      return;
    }
    if (!Number.isFinite(renewalForm.discount) || renewalForm.discount < 0) {
      setRenewFormError("Discount cannot be negative.");
      return;
    }
    setRenewSubmitting(true);
    try {
      await renewMembership({
        memberId: renewModalMember.id,
        planId,
        paidAmount: renewalForm.paidAmount,
        paymentMode: renewalForm.paymentMode,
        discount: renewalForm.discount,
        extendFromPreviousExpiry: renewalForm.extendFromPreviousExpiry,
        notes: renewalForm.notes,
      });
      if (renewalForm.paidAmount > 0) {
        celebratePayment();
        sonnerToast.success("Payment saved ✅", {
          description: `${renewModalMember.full_name} renewed with ${formatCurrency(renewalForm.paidAmount)}.`,
        });
      } else {
        sonnerToast.success("Membership renewed ✅", {
          description: `${renewModalMember.full_name} has been renewed cleanly.`,
        });
      }
      setRenewModalMember(null);
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Could not renew membership.";
      setRenewFormError(msg);
      toast.error("Renewal failed", msg);
    } finally {
      setRenewSubmitting(false);
    }
  };

  const handleSendWhatsApp = (member: typeof businessMembers[0]) => {
    const tmpl =
      businessTemplates.find((t) => t.template_key === "renewal_reminder") ||
      businessTemplates[0];

    const message = (tmpl?.content || "Hi {member_name}, greeting from {business_name}!")
      .replace("{member_name}", member.full_name)
      .replace("{plan_name}", member.current_membership?.plan_name || "Membership")
      .replace("{business_name}", currentBusiness?.name || "our centre")
      .replace("{expiry_date}", formatDate(member.current_membership?.end_date))
      .replace(
        "{pending_amount}",
        formatCurrency(
          getMemberAuthoritativeFinancialTotals(member, visibleMemberships, businessPayments)
            .totalPending
        )
      )
      .replace("{upi_id}", currentBusiness?.upi_id || "");

    const link = buildWhatsAppLink(member.phone, message);
    window.open(link, "_blank");
  };

  const handleRowQuickCheckIn = async (member: typeof businessMembers[0]) => {
    if (member.status === "paused") {
      setRowBanner({
        type: "error",
        message: "Membership is paused. Resume it before recording attendance.",
      });
      return;
    }
    setRowCheckInBusyId(member.id);
    setRowBanner(null);
    const res = await attendance.checkIn({
      memberId: member.id,
      memberName: member.full_name,
      memberCode: member.member_code,
      membershipBusinessId: member.current_membership?.business_id || member.business_id,
      status: "present",
      timezone: businessTimezone,
    });
    setRowCheckInBusyId(null);

    if (res.ok && res.record) {
      const msg = `${member.full_name} (${member.member_code}) checked in as Present.`;
      setRowBanner({
        type: "success",
        message: msg,
      });
      toast.success("Checked in", msg);
      logActivity({
        business_id: member.business_id,
        user_name: "Business Admin",
        entity_type: "attendance",
        entity_id: member.id,
        member_id: member.id,
        action: "Attendance Check-In",
        description: `${member.full_name} (${member.member_code}) marked present for ${res.record.attendance_date}`,
      });
    } else if (res.duplicate) {
      setRowBanner({
        type: "warning",
        message: res.error || `${member.full_name} is already checked in today.`,
      });
    } else {
      setRowBanner({
        type: "error",
        message: res.error || "Could not record check-in.",
      });
    }
  };

  const toggleMemberSelection = (id: string) => {
    setSelectedMemberIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const allFilteredSelected =
    filteredMembers.length > 0 &&
    filteredMembers.every((m) => selectedMemberIds.includes(m.id));

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      const filteredSet = new Set(filteredMembers.map((m) => m.id));
      setSelectedMemberIds((prev) => prev.filter((id) => !filteredSet.has(id)));
    } else {
      setSelectedMemberIds((prev) =>
        Array.from(new Set([...prev, ...filteredMembers.map((m) => m.id)]))
      );
    }
  };

  const applyDateFilters = () => {
    if (dateDraft.joinedFrom && dateDraft.joinedTo && dateDraft.joinedFrom > dateDraft.joinedTo) {
      setDateFilterError("Joining date From cannot be later than To.");
      return;
    }
    if (dateDraft.expiryFrom && dateDraft.expiryTo && dateDraft.expiryFrom > dateDraft.expiryTo) {
      setDateFilterError("Expiry date From cannot be later than To.");
      return;
    }

    setDateFilterError("");
    setJoinedFrom(dateDraft.joinedFrom);
    setJoinedTo(dateDraft.joinedTo);
    setExpiryFrom(dateDraft.expiryFrom);
    setExpiryTo(dateDraft.expiryTo);
    setPage(1);
  };

  const clearDateFilters = () => {
    setDateDraft({ joinedFrom: "", joinedTo: "", expiryFrom: "", expiryTo: "" });
    setJoinedFrom("");
    setJoinedTo("");
    setExpiryFrom("");
    setExpiryTo("");
    setDateFilterError("");
    setPage(1);
  };

  return (
    <div className="space-y-6">
      {/* Page Title & Top Actions */}
      <MotionFadeIn>
        <PageHeader
          icon={<Users className="w-5 h-5" />}
          title="Members Directory"
          description="Click any member row to open their full profile, membership history, payments, and attendance."
          actions={
            <>
              <div className="relative" ref={moreActionsRef}>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!memberDataReady}
                  onClick={() => setMoreActionsOpen((open) => !open)}
                  aria-expanded={moreActionsOpen}
                  aria-haspopup="menu"
                  className="text-xs gap-1.5 border-[#EAE5EF] text-[#18121F]"
                >
                  <MoreHorizontal className="w-3.5 h-3.5" aria-hidden="true" /> More
                  {selectedMemberIds.length > 0 ? ` (${selectedMemberIds.length})` : ""}
                </Button>
                {moreActionsOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 mt-1.5 w-52 rounded-xl border border-[#EAE5EF] bg-white p-1 shadow-lg z-30"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreActionsOpen(false);
                        setExportModalOpen(true);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#18121F] hover:bg-[#FAF7FC] transition cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-[#581C87]" aria-hidden="true" />
                      Export (Excel / CSV)
                      {selectedMemberIds.length > 0 ? ` (${selectedMemberIds.length})` : ""}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreActionsOpen(false);
                        setImportModalOpen(true);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#18121F] hover:bg-[#FAF7FC] transition cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5 text-[#581C87]" aria-hidden="true" />
                      Import Members
                    </button>
                  </div>
                )}
              </div>

              <Button
                size="sm"
                disabled={!memberDataReady || (memberCapacity !== null && !memberCapacity.can_add_members)}
                onClick={() => router.push("/business/members/new")}
                title={
                  memberCapacity && !memberCapacity.can_add_members
                    ? "Member capacity reached. Contact platform administrator to upgrade."
                    : undefined
                }
                className="text-xs gap-1.5 shadow-sm"
              >
                <Plus className="w-3.5 h-3.5" /> Add Member
              </Button>
            </>
          }
        />
      </MotionFadeIn>

      <MemberCapacityBanner capacity={memberCapacity} />

      {memberDataMode === "error" && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900 sm:flex-row sm:items-center sm:justify-between"
        >
          <span>{memberDataError || "Member records could not be loaded."}</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={async () => {
              try {
                await refreshBusinessMemberData();
              } catch (error) {
                setRowBanner({
                  type: "error",
                  message: error instanceof Error ? error.message : "Could not load member records.",
                });
              }
            }}
            className="min-h-10 shrink-0"
          >
            Try again
          </Button>
        </div>
      )}

      <MotionFadeIn delay={0.05}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Total Members"
            value={!memberDataReady ? "—" : <AnimatedNumber value={countAll} />}
            icon={<Users className="w-5 h-5" />}
            tone="brand"
            subtitle="All non-archived records"
          />
          <StatCard
            label="Active Members"
            value={
              !memberDataReady ? "—" : <AnimatedNumber value={countActive + countExpiring} />
            }
            icon={<UserCheck className="w-5 h-5" />}
            tone="emerald"
            subtitle={
              countExpiring > 0
                ? `Includes ${countExpiring} expiring soon`
                : "Valid memberships right now"
            }
          />
          <StatCard
            label="Expiring Soon"
            value={!memberDataReady ? "—" : <AnimatedNumber value={countExpiring} />}
            icon={<RefreshCw className="w-5 h-5" />}
            tone={countExpiring > 0 ? "amber" : "emerald"}
            subtitle="Upcoming renewals"
          />
          <StatCard
            label="Expired Members"
            value={!memberDataReady ? "—" : <AnimatedNumber value={countExpired} />}
            icon={<CheckCircle2 className="w-5 h-5" />}
            tone={countExpired > 0 ? "rose" : "emerald"}
            subtitle={countExpired > 0 ? "Need renewal follow-up" : "No expired members"}
          />
        </div>
      </MotionFadeIn>

      {rowBanner && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-2.5 text-xs font-medium flex items-center justify-between gap-2 ${
            rowBanner.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : rowBanner.type === "warning"
                ? "border-amber-200 bg-amber-50 text-amber-900"
                : "border-rose-200 bg-rose-50 text-rose-900"
          }`}
        >
          <span>{rowBanner.message}</span>
          <button
            type="button"
            onClick={() => setRowBanner(null)}
            className="text-[11px] font-semibold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Membership Status Filters */}
      <div className="space-y-3">
        <div
          role="group"
          aria-label="Filter members by membership status"
          className="flex flex-wrap gap-1.5"
        >
          {statusFilters.map((filter) => {
            const selected = activeTab === filter.value;
            const chipClass =
              filter.value === "all"
                ? selected
                  ? "border-[#581C87] bg-[#F3EFF7] text-[#581C87]"
                  : "border-[#EAE5EF] bg-white text-[#5F5768]"
                : filter.value === "archived"
                  ? selected
                    ? "border-slate-300 bg-slate-100 text-slate-800"
                    : "border-slate-200 bg-white text-slate-600"
                  : getMemberStatusBadgeClassName(filter.value);
            const countClass =
              filter.value === "all"
                ? "border-[#EAE5EF] bg-[#F3EFF7] text-[#581C87]"
                : filter.value === "archived"
                  ? "border-slate-200 bg-slate-100 text-slate-700"
                  : getMemberStatusBadgeClassName(filter.value);

            return (
              <button
                key={filter.value}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  setActiveTab(filter.value);
                  setPage(1);
                }}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A855F7] sm:min-h-9 ${chipClass} ${
                  selected ? "ring-1 ring-black/15 shadow-sm" : "hover:brightness-[0.98]"
                }`}
              >
                <span>{filter.label}</span>
                <span
                  className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full border px-1.5 text-[10px] font-semibold ${countClass}`}
                >
                  {filter.count}
                </span>
              </button>
            );
          })}
        </div>

        {activeTab === "archived" && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Archived Members</h2>
              <p className="text-xs text-slate-600">
                Historical records and outstanding balances are preserved. Restore members from their row when needed.
              </p>
            </div>
            <span className="shrink-0 rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 ring-1 ring-slate-200">
              {countArchived} total
            </span>
          </div>
        )}

        {/* Search & Filter Controls */}
        <div className="space-y-2 rounded-xl border border-[#EAE5EF] bg-white p-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5F5768]" />
              <Input
                placeholder="Search name, mobile, ID..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                className="h-10 border-[#EAE5EF] pl-9 text-sm"
              />
            </div>

            <select
              value={selectedPlanFilter}
              onChange={(e) => {
                setSelectedPlanFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by plan"
              className="h-10 w-full min-w-0 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-sm text-[#18121F] sm:w-auto sm:min-w-[150px]"
            >
              <option value="all">All Plans</option>
              {businessPlans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>

            <select
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as MemberDirectorySort);
                setPage(1);
              }}
              aria-label="Sort members"
              className="h-10 w-full min-w-0 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-sm text-[#18121F] sm:w-auto sm:min-w-[190px]"
            >
              <option value="expiry_nearest">Expiry Date – Nearest First</option>
              <option value="expiry_latest">Expiry Date – Latest First</option>
              <option value="name_asc">Name A–Z</option>
              <option value="name_desc">Name Z–A</option>
              <option value="recently_added">Recently Added</option>
              <option value="oldest_added">Oldest Added</option>
            </select>

            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setSearchQuery("");
                setSelectedPlanFilter("all");
                setActiveTab("all");
                clearDateFilters();
                setSortBy(DEFAULT_MEMBER_DIRECTORY_SORT);
                setPage(1);
              }}
              className="min-h-10 w-full shrink-0 text-sm sm:w-auto"
            >
              Clear filters
            </Button>
          </div>

          <details className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] px-4 py-3">
            <summary className="cursor-pointer list-none text-sm font-semibold text-[#581C87]">
              <span className="flex items-center justify-between gap-3">
                <span>Date filters</span>
                <span className="text-xs font-normal text-[#5F5768]">
                  {joinedFrom || joinedTo || expiryFrom || expiryTo ? "Applied" : "Optional"}
                </span>
              </span>
            </summary>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <label className="space-y-1 text-xs font-medium text-[#5F5768]">
                Joining date from
                <Input
                  type="date"
                  value={dateDraft.joinedFrom}
                  onChange={(event) => {
                    setDateDraft((prev) => ({ ...prev, joinedFrom: event.target.value }));
                    setDateFilterError("");
                  }}
                  className="h-10 text-sm"
                />
              </label>
              <label className="space-y-1 text-xs font-medium text-[#5F5768]">
                Joining date to
                <Input
                  type="date"
                  value={dateDraft.joinedTo}
                  onChange={(event) => {
                    setDateDraft((prev) => ({ ...prev, joinedTo: event.target.value }));
                    setDateFilterError("");
                  }}
                  className="h-10 text-sm"
                />
              </label>
              <label className="space-y-1 text-xs font-medium text-[#5F5768]">
                Expiry date from
                <Input
                  type="date"
                  value={dateDraft.expiryFrom}
                  onChange={(event) => {
                    setDateDraft((prev) => ({ ...prev, expiryFrom: event.target.value }));
                    setDateFilterError("");
                  }}
                  className="h-10 text-sm"
                />
              </label>
              <label className="space-y-1 text-xs font-medium text-[#5F5768]">
                Expiry date to
                <Input
                  type="date"
                  value={dateDraft.expiryTo}
                  onChange={(event) => {
                    setDateDraft((prev) => ({ ...prev, expiryTo: event.target.value }));
                    setDateFilterError("");
                  }}
                  className="h-10 text-sm"
                />
              </label>
            </div>
            {dateFilterError && (
              <p className="mt-3 text-xs font-medium text-rose-700" role="alert">
                {dateFilterError}
              </p>
            )}
            <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-[#EAE5EF] pt-3">
              <Button type="button" size="sm" variant="ghost" onClick={clearDateFilters} className="text-xs">
                Clear date filters
              </Button>
              <Button type="button" size="sm" onClick={applyDateFilters} className="text-xs">
                Apply filters
              </Button>
            </div>
          </details>
        </div>

        {/* Members Table */}
        {memberDataMode === "loading" ? (
          <TableSkeleton rows={6} columns={attendanceEnabled ? 7 : 6} />
        ) : (
        <>
        <div className="hidden overflow-x-auto xl:block">
        <Table embedded>
          <TableHeader>
            <TableRow className="hover:bg-[#F6F3FA]">
              <TableHead className="w-9">
                <input
                  type="checkbox"
                  aria-label="Select all filtered members"
                  checked={allFilteredSelected}
                  onChange={toggleSelectAllFiltered}
                  className="h-3.5 w-3.5 accent-[#581C87] cursor-pointer"
                />
              </TableHead>
              <TableHead className="whitespace-nowrap">Code</TableHead>
              <TableHead className="whitespace-nowrap">Member</TableHead>
              <TableHead className="whitespace-nowrap">Plan & Term</TableHead>
              <TableHead className="whitespace-nowrap">Status</TableHead>
              <TableHead className="whitespace-nowrap">Balance</TableHead>
              {attendanceEnabled && <TableHead className="whitespace-nowrap">Today</TableHead>}
              <TableHead className="text-right whitespace-nowrap">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredMembers.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={attendanceEnabled ? 8 : 7}
                  className="p-6"
                >
                  <EmptyState
                    icon={<Users className="h-5 w-5" />}
                    title={visibleMembers.length === 0 ? "No members yet" : "No members match your filters"}
                    description={
                      visibleMembers.length === 0
                        ? "Add your first member to start tracking plans, renewals, and payments."
                        : "Try adjusting your search query or clearing active filters."
                    }
                    actionLabel={visibleMembers.length === 0 ? "Add First Member" : "Clear Filters"}
                    onAction={() => {
                      if (visibleMembers.length === 0) {
                        router.push("/business/members/new");
                      } else {
                        setSearchQuery("");
                        setActiveTab("all");
                        setSelectedPlanFilter("all");
                        setJoinedFrom("");
                        setJoinedTo("");
                        setExpiryFrom("");
                        setExpiryTo("");
                        setPage(1);
                      }
                    }}
                    secondaryLabel={visibleMembers.length > 0 ? "Add Member" : undefined}
                    onSecondaryAction={
                      visibleMembers.length > 0
                        ? () => router.push("/business/members/new")
                        : undefined
                    }
                  />
                </TableCell>
              </TableRow>
            ) : (
              paginatedMembers.map((member) => {
                const mship = member.current_membership;
                const balance = getMemberAuthoritativeFinancialTotals(
                  member,
                  visibleMemberships,
                  businessPayments
                ).totalPending;
                const todayRec = todayRecordByMemberId.get(member.id);

                return (
                  <TableRow
                    key={member.id}
                    onClick={() => router.push(`/business/members/${member.id}`)}
                    className="cursor-pointer group"
                    role="link"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        router.push(`/business/members/${member.id}`);
                      }
                    }}
                  >
                    <TableCell onClick={(e) => e.stopPropagation()} className="w-9">
                      <input
                        type="checkbox"
                        aria-label={`Select ${member.full_name}`}
                        checked={selectedMemberIds.includes(member.id)}
                        onChange={() => toggleMemberSelection(member.id)}
                        className="h-3.5 w-3.5 accent-[#581C87] cursor-pointer"
                      />
                    </TableCell>
                    <TableCell className="font-mono text-xs font-semibold text-[#581C87]">
                      {member.member_code}
                    </TableCell>

                    <TableCell>
                      <div className="flex items-center gap-2.5">
                        <MemberAvatar
                          fullName={member.full_name}
                          photoUrl={getMemberPhotoSrc(member)}
                          size="sm"
                        />
                        <div>
                          <Link
                            href={`/business/members/${member.id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="font-semibold text-[#18121F] group-hover:text-[#581C87] transition text-left"
                          >
                            {member.full_name}
                          </Link>
                          <div className="text-xs text-[#5F5768]">{member.phone}</div>
                        </div>
                      </div>
                    </TableCell>

                    <TableCell>
                      <div className="text-xs">
                        <span className="font-medium text-[#18121F]">
                          {mship?.plan_name || "No Plan"}
                        </span>
                        <div className="text-[11px] text-[#5F5768]">
                          Ends: {formatDate(mship?.end_date)}
                        </div>
                      </div>
                    </TableCell>

                    <TableCell>
                      {member.lifecycle_status === "archived" ? (
                        <span className="inline-flex rounded-full border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700">Archived</span>
                      ) : <MemberStatusBadge status={member.status} />}
                    </TableCell>

                    <TableCell>
                      {balance > 0 ? (
                        <span className="text-xs font-bold text-rose-600">
                          {formatCurrency(balance)}
                        </span>
                      ) : (
                        <span className="text-xs text-emerald-600 font-medium flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Cleared
                        </span>
                      )}
                    </TableCell>

                    {attendanceEnabled && (
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        {todayRec ? (
                          <Link href={`/business/members/${member.id}?tab=attendance`}>
                            <AttendanceStatusBadge status={todayRec.status} className="text-[10px]" />
                          </Link>
                        ) : manualAttendanceEnabled ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={rowCheckInBusyId === member.id || member.status === "paused"}
                            onClick={() => handleRowQuickCheckIn(member)}
                            className="h-7 px-2.5 text-[11px] gap-1"
                            title={
                              member.status === "paused"
                                ? "Membership is paused"
                                : "Quick Check In (Present)"
                            }
                          >
                            <UserCheck className="w-3 h-3" />
                            {rowCheckInBusyId === member.id ? "Saving…" : "Check In"}
                          </Button>
                        ) : (
                          <span className="text-[11px] text-[#5F5768]">QR Only</span>
                        )}
                      </TableCell>
                    )}

                    <TableCell
                      className="text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center justify-end gap-1">
                        {member.lifecycle_status === "archived" ? (
                          <Button size="sm" variant="outline" className="h-8 gap-1 text-xs" onClick={async () => { try { await restoreMember(member.id); setRowBanner({ type: "success", message: `${member.full_name} restored.` }); } catch (error) { setRowBanner({ type: "error", message: error instanceof Error ? error.message : "Could not restore member." }); } }}>
                            <RotateCcw className="h-3 w-3" /> Restore
                          </Button>
                        ) : <>
                        {/* WhatsApp Reminder */}
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleSendWhatsApp(member)}
                          className="h-8 w-8 p-0 text-[#25D366] hover:bg-emerald-50"
                          title="Message on WhatsApp"
                          aria-label={`Message ${member.full_name} on WhatsApp`}
                        >
                          <MessageSquare className="w-4 h-4" />
                        </Button>

                        {/* Direct Phone Call */}
                        <a href={`tel:${member.phone}`} aria-label={`Call ${member.full_name}`}>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-8 w-8 p-0 text-[var(--memsubs-muted,#5F5768)] hover:bg-[var(--brand-soft,#F3EFF7)] hover:text-[var(--brand-primary,#581C87)]"
                            title="Call Phone"
                          >
                            <Phone className="w-4 h-4" />
                          </Button>
                        </a>

                        {/* Renew Membership */}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setRenewFormError("");
                            setRenewModalMember(member);
                            const selectedPlan =
                              businessPlans.find(
                                (p) => p.id === member.current_membership?.plan_id
                              ) || businessPlans[0];
                            setRenewalForm({
                              planId: selectedPlan?.id || "",
                              paidAmount: selectedPlan?.price || 0,
                              paymentMode: "upi",
                              discount: 0,
                              extendFromPreviousExpiry: true,
                              notes: "",
                            });
                          }}
                          className="h-8 text-xs gap-1"
                        >
                          <RefreshCw className="w-3 h-3 text-[var(--brand-primary,#581C87)]" /> Renew
                        </Button>
                        </>}

                        {/* Open / Edit Dedicated Profile */}
                        <Link href={`/business/members/${member.id}`} aria-label={`Edit or view ${member.full_name}`}>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-8 w-8 p-0 text-[var(--memsubs-muted,#5F5768)] hover:text-[var(--brand-primary,#581C87)]"
                            title="View / Edit Member"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </Button>
                        </Link>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
        </div>

        <div className="grid gap-3 xl:hidden">
          {paginatedMembers.length === 0 ? (
            <EmptyState
              icon={<Users className="h-5 w-5" />}
              title={visibleMembers.length === 0 ? "No members yet" : "No members match your filters"}
              description={
                visibleMembers.length === 0
                  ? "Add your first member to start tracking plans, renewals, and payments."
                  : "Try clearing active filters or add a new member."
              }
              actionLabel={visibleMembers.length === 0 ? "Add First Member" : "Clear Filters"}
              onAction={() => {
                if (visibleMembers.length === 0) {
                  router.push("/business/members/new");
                } else {
                  setSearchQuery("");
                  setActiveTab("all");
                  setSelectedPlanFilter("all");
                  setJoinedFrom("");
                  setJoinedTo("");
                  setExpiryFrom("");
                  setExpiryTo("");
                  setPage(1);
                }
              }}
            />
          ) : (
            paginatedMembers.map((member) => {
              const membership = member.current_membership;
              const todayRecord = todayRecordByMemberId.get(member.id);
              return (
                <article
                  key={member.id}
                  className="rounded-xl border border-[#EAE5EF] bg-white p-4 shadow-sm"
                >
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      aria-label={`Select ${member.full_name}`}
                      checked={selectedMemberIds.includes(member.id)}
                      onChange={() => toggleMemberSelection(member.id)}
                      className="mt-1 h-5 w-5 shrink-0 accent-[#581C87]"
                    />
                    <MemberAvatar
                      fullName={member.full_name}
                      photoUrl={getMemberPhotoSrc(member)}
                      size="md"
                    />
                    <div className="min-w-0 flex-1">
                      <Link
                        href={`/business/members/${member.id}`}
                        className="block truncate text-base font-semibold text-[#18121F]"
                      >
                        {member.full_name}
                      </Link>
                      <p className="text-xs text-[#5F5768]">
                        {member.member_code} · {member.phone}
                      </p>
                    </div>
                    {member.lifecycle_status === "archived" ? (
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 shrink-0">
                        Archived
                      </span>
                    ) : (
                      <MemberStatusBadge status={member.status} />
                    )}
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                    <div>
                      <p className="text-xs text-[#5F5768]">Plan</p>
                      <p className="font-medium text-[#18121F]">{membership?.plan_name || "No plan"}</p>
                    </div>
                    <div>
                      <p className="text-xs text-[#5F5768]">Expiry date</p>
                      <p className="font-medium text-[#18121F]">{formatDate(membership?.end_date)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-[#5F5768]">Joined</p>
                      <p className="font-medium text-[#18121F]">{formatDate(member.join_date)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-[#5F5768]">Pending balance</p>
                      {(() => {
                        const memberPending = getMemberAuthoritativeFinancialTotals(
                          member,
                          visibleMemberships,
                          businessPayments
                        ).totalPending;
                        return (
                          <p
                            className={`font-semibold ${
                              memberPending > 0 ? "text-rose-700" : "text-emerald-700"
                            }`}
                          >
                            {formatCurrency(memberPending)}
                          </p>
                        );
                      })()}
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2 border-t border-[#F0ECF3] pt-3">
                    {member.lifecycle_status === "archived" ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={async () => {
                          try {
                            await restoreMember(member.id);
                            setRowBanner({ type: "success", message: `${member.full_name} restored.` });
                          } catch (error) {
                            setRowBanner({
                              type: "error",
                              message: error instanceof Error ? error.message : "Could not restore member.",
                            });
                          }
                        }}
                        className="min-h-11 gap-1.5 px-3"
                      >
                        <RotateCcw className="h-4 w-4" /> Restore
                      </Button>
                    ) : (
                      <>
                        {attendanceEnabled && (
                          todayRecord ? (
                            <Link
                              href={`/business/members/${member.id}?tab=attendance`}
                              className="inline-flex min-h-11 items-center"
                            >
                              <AttendanceStatusBadge status={todayRecord.status} />
                            </Link>
                          ) : manualAttendanceEnabled ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={rowCheckInBusyId === member.id || member.status === "paused"}
                              onClick={() => handleRowQuickCheckIn(member)}
                              className="min-h-11 gap-1.5 px-3"
                            >
                              <UserCheck className="h-4 w-4" />
                              {rowCheckInBusyId === member.id ? "Saving…" : "Check In"}
                            </Button>
                          ) : null
                        )}
                        <a
                          href={`tel:${member.phone}`}
                          className="inline-flex min-h-11 items-center rounded-lg border border-[#EAE5EF] px-3 text-sm font-medium text-[#18121F]"
                        >
                          <Phone className="mr-2 h-4 w-4" /> Call
                        </a>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleSendWhatsApp(member)}
                          className="min-h-11 gap-1.5 px-3 text-[#128A45]"
                        >
                          <MessageSquare className="h-4 w-4" /> WhatsApp
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setRenewFormError("");
                            setRenewModalMember(member);
                            const selectedPlan =
                              businessPlans.find((plan) => plan.id === membership?.plan_id) || businessPlans[0];
                            setRenewalForm({
                              planId: selectedPlan?.id || "",
                              paidAmount: selectedPlan?.price || 0,
                              paymentMode: "upi",
                              discount: 0,
                              extendFromPreviousExpiry: true,
                              notes: "",
                            });
                          }}
                          className="min-h-11 gap-1.5 px-3"
                        >
                          <RefreshCw className="h-4 w-4" /> Renew
                        </Button>
                        <Link
                          href={`/business/members/${member.id}`}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[#EAE5EF] px-3 text-sm font-medium text-[#581C87] hover:bg-[#F3EFF7]"
                        >
                          <Pencil className="h-4 w-4" /> Edit
                        </Link>
                      </>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>

        <div className="flex flex-col gap-2 rounded-xl border border-[#EAE5EF] bg-white px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
          <span className="text-[#5F5768]">
            {sortedMembers.length === 0
              ? "No matching members"
              : `Showing ${(currentPage - 1) * MEMBER_PAGE_SIZE + 1}–${Math.min(
                  currentPage * MEMBER_PAGE_SIZE,
                  sortedMembers.length
                )} of ${sortedMembers.length} members`}
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={currentPage <= 1}
              onClick={() => setPage(currentPage - 1)}
              className="min-h-10"
            >
              Previous
            </Button>
            <span className="min-w-16 text-center text-xs text-[#5F5768]">
              Page {currentPage} of {pageCount}
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={currentPage >= pageCount}
              onClick={() => setPage(currentPage + 1)}
              className="min-h-10"
            >
              Next
            </Button>
          </div>
        </div>
        </>
        )}
      </div>

      {/* ============================================================== */}
      {/* MODAL: RENEW MEMBERSHIP */}
      {/* ============================================================== */}
      <Dialog
        open={!!renewModalMember}
        onOpenChange={(open) => !open && setRenewModalMember(null)}
      >
        <DialogHeader>
          <DialogTitle>Renew Membership — {renewModalMember?.full_name}</DialogTitle>
          <DialogDescription>
            Preserves past history and creates a new membership period.
          </DialogDescription>
        </DialogHeader>

        {renewModalMember && (
          <form onSubmit={handleRenewSubmit} className="space-y-4">
            <div className="p-3 bg-[#FAF7FC] rounded-lg text-xs space-y-1 border border-[#EAE5EF]">
              <div className="text-[#5F5768]">Previous Membership:</div>
              <div className="font-semibold text-[#18121F]">
                {renewModalMember.current_membership?.plan_name} (Ended:{" "}
                {formatDate(renewModalMember.current_membership?.end_date)})
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-neutral-700">Select Renewal Plan *</label>
              <select
                className="w-full h-9 rounded-lg border border-neutral-300 bg-white px-2.5 text-xs text-neutral-800"
                value={renewalForm.planId}
                onChange={(e) => {
                  const pId = e.target.value;
                  const selectedPlan = businessPlans.find((p) => p.id === pId);
                  setRenewalForm({
                    ...renewalForm,
                    planId: pId,
                    paidAmount: selectedPlan?.price || 0,
                  });
                }}
              >
                {businessPlans.map((plan) => (
                  <option key={plan.id} value={plan.id}>
                    {plan.name} — {formatCurrency(plan.price)} ({plan.duration_days} days)
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-neutral-700">Discount (₹)</label>
                <Input
                  type="number"
                  min={0}
                  value={renewalForm.discount}
                  onChange={(e) =>
                    setRenewalForm({ ...renewalForm, discount: Number(e.target.value) })
                  }
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-neutral-700">Amount Paid Now *</label>
                <Input
                  type="number"
                  min={0}
                  required
                  value={renewalForm.paidAmount}
                  onChange={(e) =>
                    setRenewalForm({ ...renewalForm, paidAmount: Number(e.target.value) })
                  }
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-neutral-700">Payment Mode</label>
                <select
                  className="w-full h-11 sm:h-10 rounded-lg border border-neutral-300 bg-white px-2.5 text-xs text-neutral-800"
                  value={renewalForm.paymentMode}
                  onChange={(e) =>
                    setRenewalForm({
                      ...renewalForm,
                      paymentMode: e.target.value as "cash" | "upi" | "manual" | "razorpay",
                    })
                  }
                >
                  {getEnabledMemberPaymentModes(currentBusiness?.payment_options).map((mode) => (
                    <option key={mode.value} value={mode.value}>
                      {mode.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <RenewalBalanceSummary
              mode={memberDataMode}
              error={memberDataError}
              onRetry={() => void refreshBusinessMemberData()}
              previousOutstandingBalance={
                getMemberAuthoritativeFinancialTotals(
                  renewModalMember,
                  visibleMemberships,
                  businessPayments
                ).totalPending
              }
              planPrice={
                businessPlans.find((p) => p.id === (renewalForm.planId || businessPlans[0]?.id))
                  ?.price || 0
              }
              discount={renewalForm.discount || 0}
              paidAmount={renewalForm.paidAmount || 0}
            />

            <div className="flex items-center gap-2 pt-1">
              <input
                type="checkbox"
                id="extendFromPrevious"
                checked={renewalForm.extendFromPreviousExpiry}
                onChange={(e) =>
                  setRenewalForm({
                    ...renewalForm,
                    extendFromPreviousExpiry: e.target.checked,
                  })
                }
                className="rounded border-neutral-300 accent-[#581C87]"
              />
              <label htmlFor="extendFromPrevious" className="text-xs text-neutral-700 font-medium">
                Continue billing immediately after previous expiry date (no missed days)
              </label>
            </div>

            {renewFormError && (
              <p role="alert" className="text-xs font-medium text-rose-700">
                {renewFormError}
              </p>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={renewSubmitting}
                onClick={() => setRenewModalMember(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={renewSubmitting} className="gap-1.5">
                {renewSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
                {renewSubmitting ? "Renewing…" : "Confirm & Renew"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </Dialog>

      {/* ============================================================== */}
      {/* MODAL 3: GUIDED 6-STEP EXCEL / CSV IMPORT WIZARD */}
      {/* ============================================================== */}
      <DataImportWizard
        open={importModalOpen}
        onOpenChange={setImportModalOpen}
        type="members"
        plans={businessPlans}
        existingMembers={existingMemberSummaries}
        timezone={businessTimezone}
        onMembersCommitted={async ({ job, importedMembers, importedMemberships, updatedMembers }) => {
          const applyLocalImport = () =>
            applyImportedMembers({
              jobId: job.id,
              fileName: job.file_name,
              importedMembers,
              importedMemberships,
              updatedMembers,
            });
          if (memberDataMode === "database") {
            try {
              await refreshBusinessMemberData();
            } catch {
              applyLocalImport();
              setRowBanner({
                type: "warning",
                message: "Import was saved, but the latest member records could not be refreshed.",
              });
              return;
            }
          } else {
            applyLocalImport();
          }
          setRowBanner({
            type: "success",
            message: `Import complete: ${job.imported_rows} new member(s) imported${
              job.updated_rows > 0 ? `, ${job.updated_rows} updated` : ""
            }${job.skipped_rows > 0 ? `, ${job.skipped_rows} skipped` : ""}${
              job.failed_rows > 0 ? `, ${job.failed_rows} failed` : ""
            }.`,
          });
        }}
      />

      {/* MODAL 4: COMMON EXCEL / CSV EXPORT DIALOG (MEMBERS + ATTENDANCE) */}
      <ExportDialog
        open={exportModalOpen}
        onOpenChange={setExportModalOpen}
        scope="business"
        module="members"
        title="Export Members & Attendance"
        description="Download filtered, selected, or all member records — or export business-wide attendance sheets."
        totalCount={visibleMembers.length}
        filteredCount={filteredMembers.length}
        selectedIds={selectedMemberIds}
        enableDateRange
        enableSourceFilter={attendanceEnabled}
        sourceOptions={[
          { value: "all", label: "All Attendance Sources (Manual + QR)" },
          { value: "manual", label: "Manual Check-Ins Only" },
          { value: "qr", label: "QR Check-Ins Only" },
        ]}
        presets={[
          {
            value: "full",
            label: "Full Member Directory",
            description: "Personal details, plan, dates, fee & pending balance",
            moduleOverride: "members",
          },
          {
            value: "contact_list",
            label: "Member Contact List",
            description: "Compact Name, Mobile, Email, Status & Expiry sheet",
            moduleOverride: "members",
          },
          ...(attendanceEnabled
            ? [
                {
                  value: "attendance",
                  label: "Business-Wide Attendance",
                  description: "Daily/date-range check-ins (Manual + QR) & Summary %",
                  moduleOverride: "attendance" as const,
                },
              ]
            : []),
        ]}
        buildPayload={({ recordScope, dateFrom, dateTo, preset, sourceFilter }) => ({
          preset: preset === "contact_list" ? "contact_list" : undefined,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          sourceFilter: preset === "attendance" ? sourceFilter : undefined,
          selectedIds:
            preset !== "attendance"
              ? recordScope === "selected"
                ? selectedMemberIds
                : recordScope === "filtered"
                  ? filteredMembers.map((m) => m.id)
                  : undefined
              : undefined,
          localData: {
            businessName: currentBusiness?.name,
            timezone: businessTimezone,
            members: visibleMembers,
            memberships: visibleMemberships,
          },
        })}
      />
    </div>
  );
}
