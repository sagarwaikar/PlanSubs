"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { getEnabledMemberPaymentModes } from "@/lib/payment-options";
import {
  ArrowLeft,
  Phone,
  MessageSquare,
  Edit3,
  UserCheck,
  CreditCard,
  RefreshCw,
  ArrowRightLeft,
  PauseCircle,
  PlayCircle,
  CheckCircle2,
  Clock,
  Receipt,
  MapPin,
  User,
  ShieldAlert,
  Plus,
  History,
  FileText,
  Save,
  Eye,
  Sparkles,
  Droplets,
  Camera,
  AlertTriangle,
  Archive,
  RotateCcw,
  MoreHorizontal,
} from "lucide-react";
import { useDataStore } from "@/lib/use-store";
import { useAttendance } from "@/lib/use-attendance";
import {
  buildWhatsAppLink,
  formatCurrency,
  formatDate,
  formatPlanDuration,
} from "@/lib/utils";
import {
  calculateAttendanceSummary,
  DEFAULT_BUSINESS_TIMEZONE,
  formatAttendanceDateLabel,
  formatAttendanceDateTime,
} from "@/lib/attendance-utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  MemberAvatar,
  MemberStatusBadge,
} from "@/components/members/member-status-badge";
import { MemberPhotoPreviewModal } from "@/components/members/member-photo-preview-modal";
import { MemberPhotoPicker } from "@/components/members/member-photo-picker";
import { MemberAttendanceTab } from "@/components/members/member-attendance-tab";
import { RenewalBalanceSummary } from "@/components/members/renewal-balance-summary";
import {
  getMaxDobDate,
  isFutureDateOfBirth,
  validateDateOfBirth,
} from "@/lib/member-validation";
import { getMemberPhotoSrc, readMemberPhotoAsDataUrl } from "@/lib/member-photo";
import { addIsoDateDays, differenceInIsoDays } from "@/lib/membership-pause";
import { calculateMemberFinancialTotals } from "@/lib/member-financials";
import type { BloodGroup, MemberPayment, Membership, PaymentMode } from "@/types";

const BLOOD_GROUPS: BloodGroup[] = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];

const VALID_TABS = [
  "overview",
  "membership",
  "payments",
  "attendance",
  "personal",
  "activity",
] as const;

type ProfileTab = (typeof VALID_TABS)[number];

function getPaymentStatusBadge(membership: Membership) {
  if (membership.balance_amount <= 0) {
    return <Badge variant="success">Paid</Badge>;
  }
  if (membership.paid_amount > 0) {
    return <Badge variant="warning">Partial</Badge>;
  }
  return <Badge variant="destructive">Unpaid</Badge>;
}

function getMembershipDisplayName(
  membership: Membership | undefined,
  plans: ReadonlyArray<{ id: string; name: string }>,
  fallback = "No Active Membership"
): string {
  if (!membership) return fallback;
  if (membership.action_type !== "extension") return membership.plan_name;

  const sourcePlan = plans.find((plan) => plan.id === membership.plan_id);
  if (sourcePlan) return sourcePlan.name;

  return membership.plan_name
    .replace(/\s*\(\+\d+(?:d Extension| days)\)$/i, "")
    .replace(/^Membership Extension$/i, "Membership");
}

export function MemberProfileView({ memberId }: { memberId: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialTabParam = searchParams.get("tab") as ProfileTab | null;

  const {
    currentBusiness,
    businessMembers,
    businessMemberships,
    businessMembershipPauses,
    businessFollowups,
    businessPayments,
    businessPlans,
    businessTemplates,
    businessLeads,
    businessLogs,
    memberDataMode,
    memberDataError,
    refreshBusinessMemberData,
    updateMemberDetails,
    renewMembership,
    pauseMembership,
    resumeMembership,
    recordPayment,
    addMemberFollowup,
    toggleMemberFollowupStatus,
    archiveMember,
    restoreMember,
    logActivity,
  } = useDataStore();
  const [moreActionsOpen, setMoreActionsOpen] = useState(false);
  const [lifecycleConfirmOpen, setLifecycleConfirmOpen] = useState(false);
  const [lifecycleBusy, setLifecycleBusy] = useState(false);
  const [lifecycleError, setLifecycleError] = useState<string | null>(null);

  const member = useMemo(
    () => businessMembers.find((m) => m.id === memberId) || null,
    [businessMembers, memberId]
  );

  const attendanceEnabled = currentBusiness?.attendance_enabled !== false;
  const businessTimezone = currentBusiness?.timezone || DEFAULT_BUSINESS_TIMEZONE;

  const [selectedTab, setSelectedTab] = useState<ProfileTab | null>(null);
  const activeTab: ProfileTab =
    selectedTab ??
    (initialTabParam && VALID_TABS.includes(initialTabParam) ? initialTabParam : "overview");
  const setActiveTab = (tab: ProfileTab) => setSelectedTab(tab);

  // Attendance hook for this specific member (real API data only)
  const attendance = useAttendance({
    memberId: member?.id,
    includeLogs: true,
    enabled: Boolean(member && attendanceEnabled),
  });

  // Member's complete non-destructive membership history
  const memberMemberships = useMemo(() => {
    if (!member) return [];
    const list = businessMemberships.filter((ms) => ms.member_id === member.id);
    if (member.current_membership && !list.some((ms) => ms.id === member.current_membership!.id)) {
      list.unshift(member.current_membership);
    }
    return list.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  }, [businessMemberships, member]);

  const memberPauseHistory = useMemo(
    () =>
      member
        ? businessMembershipPauses
            .filter((pause) => pause.member_id === member.id)
            .sort((a, b) => b.created_at.localeCompare(a.created_at))
        : [],
    [businessMembershipPauses, member]
  );

  // Member's complete immutable payment history
  const memberPayments = useMemo(() => {
    if (!member) return [];
    return businessPayments
      .filter((p) => p.member_id === member.id)
      .sort((a, b) => (a.paid_at < b.paid_at ? 1 : -1));
  }, [businessPayments, member]);

  // Member's follow-ups & any linked converted lead
  const memberFollowups = useMemo(() => {
    if (!member) return [];
    return businessFollowups
      .filter((f) => f.member_id === member.id)
      .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  }, [businessFollowups, member]);

  const convertedFromLead = useMemo(() => {
    if (!member) return null;
    return businessLeads.find((l) => l.converted_member_id === member.id) || null;
  }, [businessLeads, member]);

  const financialTotals = useMemo(
    () => calculateMemberFinancialTotals(memberMemberships, memberPayments),
    [memberMemberships, memberPayments]
  );

  // Attendance overview summary (strictly actual recorded days)
  const overallAttendanceSummary = useMemo(
    () => calculateAttendanceSummary(attendance.records),
    [attendance.records]
  );

  // Unified activity timeline for Overview + Activity & Follow-ups tab
  const unifiedActivities = useMemo(() => {
    if (!member) return [];
    const memberMembershipIds = new Set(memberMemberships.map((ms) => ms.id));
    const memberPaymentIds = new Set(memberPayments.map((p) => p.id));
    const memberFollowupIds = new Set(memberFollowups.map((f) => f.id));

    const items: Array<{
      id: string;
      type: "creation" | "profile" | "renewal" | "payment" | "attendance" | "followup";
      title: string;
      description: string;
      actor: string;
      timestamp: string;
    }> = [];

    // 1. Logs from DataStore linked to this member
    for (const log of businessLogs) {
      const belongs =
        log.member_id === member.id ||
        log.entity_id === member.id ||
        memberMembershipIds.has(log.entity_id) ||
        memberPaymentIds.has(log.entity_id) ||
        memberFollowupIds.has(log.entity_id) ||
        log.description.includes(member.full_name) ||
        log.description.includes(member.member_code);

      if (!belongs) continue;

      const mappedType =
        log.entity_type === "payment"
          ? "payment"
          : log.entity_type === "renewal" || log.entity_type === "membership"
            ? "renewal"
            : log.entity_type === "attendance"
              ? "attendance"
              : log.entity_type === "followup"
                ? "followup"
                : "profile";

      items.push({
        id: log.id,
        type: mappedType,
        title: log.action,
        description: log.description,
        actor: log.user_name,
        timestamp: log.created_at,
      });
    }

    // 2. Real Attendance audit logs from API
    for (const attLog of attendance.auditLogs) {
      items.push({
        id: `att-audit-${attLog.id}`,
        type: "attendance",
        title:
          attLog.action === "check_in"
            ? `Attendance Check-In (${attLog.new_status.toUpperCase()})`
            : attLog.action === "check_out"
              ? "Attendance Check-Out"
              : attLog.action === "correction"
                ? `Attendance Corrected (${attLog.previous_status?.toUpperCase() || ""} → ${attLog.new_status.toUpperCase()})`
                : `Attendance Marked (${attLog.new_status.toUpperCase()})`,
        description: attLog.reason || `Status recorded as ${attLog.new_status}`,
        actor: attLog.performed_by_name,
        timestamp: attLog.created_at,
      });
    }

    // 3. Always ensure Member Creation event is present
    const hasCreation = items.some(
      (i) =>
        i.title.toLowerCase().includes("registered") || i.title.toLowerCase().includes("new member")
    );
    if (!hasCreation) {
      items.push({
        id: `member-created-${member.id}`,
        type: "creation",
        title: "Member Profile Created",
        description: `Joined on ${formatDate(member.join_date)} with ID ${member.member_code}`,
        actor: "Business Admin",
        timestamp: member.created_at,
      });
    }

    return items.sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1));
  }, [member, memberMemberships, memberPayments, memberFollowups, businessLogs, attendance.auditLogs]);

  // --- Modal & Form States ---
  const [renewModalMode, setRenewModalMode] = useState<"renewal" | "plan_change" | null>(null);
  const [renewForm, setRenewForm] = useState({
    planId: "",
    discount: 0,
    paidAmount: 0,
    paymentMode: "upi" as PaymentMode,
    extendFromPreviousExpiry: true,
    notes: "",
  });


  const [viewMembershipDetail, setViewMembershipDetail] = useState<Membership | null>(null);
  const [pauseDialogOpen, setPauseDialogOpen] = useState(false);
  const [resumeDialogOpen, setResumeDialogOpen] = useState(false);
  const [pauseExpectedResumeDate, setPauseExpectedResumeDate] = useState("");
  const [pauseReason, setPauseReason] = useState("");
  const [pauseBusy, setPauseBusy] = useState(false);
  const [pauseError, setPauseError] = useState("");

  const [recordPaymentOpen, setRecordPaymentOpen] = useState(false);
  const [paymentForm, setPaymentForm] = useState({
    membershipId: "",
    amount: 0,
    paymentMode: "upi" as PaymentMode,
    transactionRef: "",
    notes: "",
    showQr: false,
  });
  const [viewReceiptPayment, setViewReceiptPayment] = useState<MemberPayment | null>(null);

  // Personal Details Editing State
  const [editingPersonal, setEditingPersonal] = useState(false);
  const [personalSavedNotice, setPersonalSavedNotice] = useState("");
  const [personalDobError, setPersonalDobError] = useState<string | null>(null);
  const [personalPhotoError, setPersonalPhotoError] = useState<string | null>(null);
  const [savingPersonal, setSavingPersonal] = useState(false);
  const [personalPhotoFile, setPersonalPhotoFile] = useState<File | null>(null);
  const [personalPhotoRemoved, setPersonalPhotoRemoved] = useState(false);
  const [photoPreviewOpen, setPhotoPreviewOpen] = useState(false);
  const [headerPhotoFailedSrc, setHeaderPhotoFailedSrc] = useState<string | null>(null);
  const [personalForm, setPersonalForm] = useState({
    full_name: "",
    phone: "",
    email: "",
    date_of_birth: "",
    blood_group: "" as "" | BloodGroup,
    gender: "" as "" | "male" | "female" | "other",
    address: "",
    city: "",
    emergency_contact_name: "",
    emergency_contact_phone: "",
    join_date: "",
    notes: "",
  });

  // Follow-up Form State
  const [followupNote, setFollowupNote] = useState("");
  const [followupDate, setFollowupDate] = useState("");
  const [actionToast, setActionToast] = useState("");
  const [operationError, setOperationError] = useState("");

  const todayLocalDate = useMemo(
    () => getMaxDobDate(businessTimezone),
    [businessTimezone]
  );

  function startEditingPersonal() {
    if (!member) return;
    setPersonalDobError(null);
    setPersonalPhotoError(null);
    setPersonalPhotoFile(null);
    setPersonalPhotoRemoved(false);
    setPersonalForm({
      full_name: member.full_name || "",
      phone: member.phone || "",
      email: member.email || "",
      date_of_birth: member.date_of_birth || "",
      blood_group: member.blood_group || "",
      gender: member.gender || "",
      address: member.address || "",
      city: member.city || "",
      emergency_contact_name: member.emergency_contact_name || "",
      emergency_contact_phone: member.emergency_contact_phone || "",
      join_date: member.join_date || "",
      notes: member.notes || "",
    });
    setEditingPersonal(true);
  }

  function showToast(msg: string) {
    setActionToast(msg);
    setTimeout(() => setActionToast(""), 3500);
  }

  function openPauseDialog() {
    setPauseError("");
    setPauseReason("");
    setPauseExpectedResumeDate("");
    setPauseDialogOpen(true);
  }

  const handlePauseSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!member || !currentMship) return;
    setPauseBusy(true);
    setPauseError("");
    try {
      await pauseMembership({
        memberId: member.id,
        membershipId: currentMship.id,
        pauseStartDate: todayLocalDate,
        expectedResumeDate: pauseExpectedResumeDate,
        reason: pauseReason.trim() || undefined,
      });
      setPauseDialogOpen(false);
      showToast("Membership paused. Its expiry will be adjusted when it is resumed.");
    } catch (error) {
      setPauseError(error instanceof Error ? error.message : "Could not pause this membership.");
    } finally {
      setPauseBusy(false);
    }
  };

  const handleResumeSubmit = async () => {
    if (!member || !currentMship) return;
    setPauseBusy(true);
    setPauseError("");
    try {
      await resumeMembership({
        memberId: member.id,
        membershipId: currentMship.id,
        resumeDate: todayLocalDate,
      });
      setResumeDialogOpen(false);
      showToast("Membership resumed and expiry updated.");
    } catch (error) {
      setPauseError(error instanceof Error ? error.message : "Could not resume this membership.");
    } finally {
      setPauseBusy(false);
    }
  };

  if (memberDataMode === "loading") {
    return (
      <div className="space-y-4" aria-label="Loading member records">
        <div className="h-32 animate-pulse rounded-2xl bg-white border border-[#EAE5EF]" />
        <div className="h-64 animate-pulse rounded-2xl bg-white border border-[#EAE5EF]" />
      </div>
    );
  }

  if (memberDataMode === "error") {
    return (
      <div className="space-y-4">
        <Link
          href="/business/members"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#581C87]"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Members Directory
        </Link>
        <Card className="p-8 text-center border-rose-200 bg-rose-50/40">
          <h2 className="text-base font-bold text-[#18121F]">Member records could not be loaded</h2>
          <p className="mt-2 text-sm text-rose-800">{memberDataError}</p>
        </Card>
      </div>
    );
  }

  if (!member) {
    return (
      <div className="space-y-4">
        <Link
          href="/business/members"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#581C87] hover:text-[#3B0764]"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Members Directory
        </Link>
        <Card className="p-10 text-center border-[#EAE5EF]">
          <ShieldAlert className="w-10 h-10 text-[#9333EA] mx-auto mb-3" />
          <h2 className="text-lg font-bold text-[#18121F]">Member Not Found</h2>
          <p className="text-xs text-[#5F5768] mt-1 max-w-md mx-auto">
            This member record does not exist in your business workspace or you do not have permission to view it.
          </p>
          <div className="mt-5">
            <Link href="/business/members">
              <Button size="sm">Return to Members</Button>
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  const currentMship = member.current_membership;
  const activeMembershipPause = currentMship
    ? memberPauseHistory.find(
        (pause) => pause.membership_id === currentMship.id && pause.status === "paused"
      )
    : undefined;
  const pauseSettings = currentBusiness?.membership_pause_settings;
  const maxSupportedPauseDays = differenceInIsoDays(todayLocalDate, "9999-12-31");
  const effectiveMaxPauseDays = Math.min(
    pauseSettings?.max_days_per_pause ?? 30,
    maxSupportedPauseDays
  );
  const pauseFeatureAvailable =
    currentBusiness?.membership_pause_enabled === true && pauseSettings?.enabled === true;

  const handleSendWhatsApp = () => {
    const tmpl =
      businessTemplates.find((t) =>
        member.status === "grace_period"
          ? t.template_key === "grace_alert"
          : t.template_key === "renewal_reminder"
      ) || businessTemplates[0];

    const message = (tmpl?.content || "Hi {member_name}, greeting from {business_name}!")
      .replace("{member_name}", member.full_name)
      .replace("{plan_name}", getMembershipDisplayName(currentMship, businessPlans, "Membership"))
      .replace("{business_name}", currentBusiness?.name || "our centre")
      .replace("{expiry_date}", formatDate(currentMship?.end_date))
      .replace(
        "{pending_amount}",
        formatCurrency(financialTotals.totalPending)
      )
      .replace("{upi_id}", currentBusiness?.upi_id || "");

    window.open(buildWhatsAppLink(member.phone, message), "_blank");
  };

  const openRenewOrChangePlan = (mode: "renewal" | "plan_change") => {
    const defaultPlan =
      mode === "plan_change"
        ? businessPlans.find((p) => p.id !== currentMship?.plan_id) || businessPlans[0]
        : businessPlans.find((p) => p.id === currentMship?.plan_id) || businessPlans[0];

    setRenewForm({
      planId: defaultPlan?.id || "",
      discount: 0,
      paidAmount: defaultPlan?.price || 0,
      paymentMode: "upi",
      extendFromPreviousExpiry: mode === "renewal",
      notes: "",
    });
    setRenewModalMode(mode);
  };

  const handleRenewOrChangeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renewModalMode || !renewForm.planId) return;
    setOperationError("");
    try {
      await renewMembership({
        memberId: member.id,
        planId: renewForm.planId,
        paidAmount: renewForm.paidAmount,
        paymentMode: renewForm.paymentMode,
        discount: renewForm.discount,
        extendFromPreviousExpiry: renewForm.extendFromPreviousExpiry,
        notes: renewForm.notes,
        actionType: renewModalMode,
      });
      showToast(
        renewModalMode === "plan_change"
          ? "Plan changed and previous membership archived safely."
          : "Membership renewed and added to membership history."
      );
      setRenewModalMode(null);
    } catch (error) {
      setOperationError(error instanceof Error ? error.message : "Could not save membership change.");
    }
  };

  const openRecordPaymentModal = (targetMembership?: Membership) => {
    const msWithBalance =
      targetMembership ||
      memberMemberships.find((ms) => ms.balance_amount > 0) ||
      currentMship ||
      memberMemberships[0];

    setPaymentForm({
      membershipId: msWithBalance?.id || "",
      amount: msWithBalance?.balance_amount || 0,
      paymentMode: "upi",
      transactionRef: "",
      notes: "",
      showQr: false,
    });
    setRecordPaymentOpen(true);
  };

  const handleRecordPaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentForm.membershipId || paymentForm.amount <= 0) return;
    setOperationError("");
    try {
      await recordPayment({
        membershipId: paymentForm.membershipId,
        amount: paymentForm.amount,
        paymentMode: paymentForm.paymentMode,
        transactionRef: paymentForm.transactionRef.trim() || undefined,
        notes: paymentForm.notes.trim() || undefined,
      });
      showToast(`Recorded payment of ${formatCurrency(paymentForm.amount)}.`);
      setRecordPaymentOpen(false);
    } catch (error) {
      setOperationError(error instanceof Error ? error.message : "Could not record payment.");
    }
  };

  const handlePersonalSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setPersonalDobError(null);
    setPersonalPhotoError(null);
    if (!personalForm.full_name.trim() || !personalForm.phone.trim()) return;

    const dobCheck = validateDateOfBirth(personalForm.date_of_birth, {
      todayIso: todayLocalDate,
    });
    if (!dobCheck.ok) {
      setPersonalDobError(dobCheck.error);
      return;
    }

    setSavingPersonal(true);
    let profileSaved = false;
    try {
      const updates: Parameters<typeof updateMemberDetails>[1] = {
        full_name: personalForm.full_name.trim(),
        phone: personalForm.phone.trim(),
        email: personalForm.email.trim() || undefined,
        date_of_birth: dobCheck.value || "",
        blood_group: personalForm.blood_group || undefined,
        gender: personalForm.gender || undefined,
        address: personalForm.address.trim() || undefined,
        city: personalForm.city.trim() || undefined,
        emergency_contact_name: personalForm.emergency_contact_name.trim() || undefined,
        emergency_contact_phone: personalForm.emergency_contact_phone.trim() || undefined,
        join_date: personalForm.join_date || member.join_date,
        notes: personalForm.notes.trim() || undefined,
      };

      if (memberDataMode === "local") {
        if (personalPhotoRemoved) {
          updates.photo_url = "";
        } else if (personalPhotoFile) {
          updates.photo_url = await readMemberPhotoAsDataUrl(personalPhotoFile);
        }
      }

      await updateMemberDetails(member.id, updates);
      profileSaved = true;

      if (memberDataMode === "database" && (personalPhotoRemoved || personalPhotoFile)) {
        let response: Response;
        if (personalPhotoRemoved) {
          response = await fetch(`/api/business/members/${encodeURIComponent(member.id)}/photo`, {
            method: "DELETE",
          });
        } else if (personalPhotoFile) {
          const formData = new FormData();
          formData.append("photo", personalPhotoFile);
          response = await fetch(`/api/business/members/${encodeURIComponent(member.id)}/photo`, {
            method: "POST",
            body: formData,
          });
        } else {
          throw new Error("Choose a photo or cancel removal.");
        }
        const result = (await response.json().catch(() => ({}))) as { error?: unknown };
        if (!response.ok) {
          throw new Error(
            typeof result.error === "string" ? result.error : "Could not save the selected photo."
          );
        }
        await refreshBusinessMemberData();
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not save member details.";
      if (profileSaved) {
        setPersonalPhotoError(`Member details saved, but the photo could not be updated: ${message}`);
      } else {
        setPersonalDobError(message);
      }
      return;
    } finally {
      setSavingPersonal(false);
    }

    setHeaderPhotoFailedSrc(null);
    setPersonalPhotoFile(null);
    setPersonalPhotoRemoved(false);
    setEditingPersonal(false);
    setPersonalSavedNotice("Personal details updated and logged to Activity History.");
    setTimeout(() => setPersonalSavedNotice(""), 3500);
  };

  const handleAddFollowup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!followupNote.trim()) return;
    setOperationError("");
    try {
      await addMemberFollowup({
        memberId: member.id,
        note: followupNote.trim(),
        followupDate: followupDate || undefined,
      });
      setFollowupNote("");
      setFollowupDate("");
      showToast("Follow-up note added.");
    } catch (error) {
      setOperationError(error instanceof Error ? error.message : "Could not save follow-up.");
    }
  };

  const selectedRenewPlan = businessPlans.find((p) => p.id === renewForm.planId);
  const renewFinalAmount = Math.max(0, (selectedRenewPlan?.price || 0) - (renewForm.discount || 0));
  const memberPhotoSrc = getMemberPhotoSrc(member);
  const hasUsablePhoto = Boolean(memberPhotoSrc && headerPhotoFailedSrc !== memberPhotoSrc);
  const hasExistingFutureDob = isFutureDateOfBirth(member.date_of_birth, {
    todayIso: todayLocalDate,
  });

  return (
    <div className="space-y-6">
      {/* Top Breadcrumb Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/business/members"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#581C87] hover:text-[#3B0764] transition"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Members Directory
        </Link>

        {actionToast && (
          <div
            role="status"
            className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-medium text-emerald-800"
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            {actionToast}
          </div>
        )}
        {operationError && (
          <div
            role="alert"
            className="w-full rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
          >
            {operationError}
          </div>
        )}
      </div>

      {/* ================================================================== */}
      {/* MEMBER PROFILE HEADER CARD */}
      {/* ================================================================== */}
      <Card className="border-[#EAE5EF] bg-white rounded-2xl shadow-[0_1px_3px_rgba(24,18,31,0.05)] overflow-visible">
        <CardContent className="p-5 sm:p-6">
          {/* Member identity and quick actions */}
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 sm:gap-5">
            {/* Identity Section */}
            <div className="flex items-center gap-4 min-w-0 flex-1">
              {hasUsablePhoto ? (
                <button
                  type="button"
                  onClick={() => setPhotoPreviewOpen(true)}
                  aria-label={`View profile photo of ${member.full_name}`}
                  title="Click to view full profile photo"
                  className="group relative shrink-0 rounded-2xl overflow-hidden cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9333EA] focus-visible:ring-offset-2"
                >
                  <MemberAvatar
                    fullName={member.full_name}
                    photoUrl={memberPhotoSrc}
                    size="xl"
                    className="transition-transform duration-200 group-hover:scale-105"
                    onImageError={() => setHeaderPhotoFailedSrc(memberPhotoSrc)}
                  />
                  {/* Hover/focus overlay for reception photo recognition */}
                  <span className="absolute inset-0 flex flex-col items-center justify-center gap-0.5 bg-[#18121F]/55 text-white opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-150">
                    <Eye className="w-4 h-4" />
                    <span className="text-[10px] font-semibold tracking-wide">View Photo</span>
                  </span>
                  {/* Subtle touch-friendly indicator badge */}
                  <span
                    aria-hidden="true"
                    className="absolute bottom-1 right-1 inline-flex h-5 w-5 items-center justify-center rounded-md bg-white/90 text-[#581C87] shadow-xs border border-[#EAE5EF] group-hover:opacity-0 transition-opacity"
                  >
                    <Camera className="w-3 h-3" />
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    showToast("No profile photo available. Upload one under Profile Information.")
                  }
                  aria-label={`${member.full_name} has no profile photo`}
                  title="No profile photo available"
                  className="shrink-0 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9333EA] focus-visible:ring-offset-2 cursor-default"
                >
                  <MemberAvatar fullName={member.full_name} photoUrl={null} size="xl" />
                </button>
              )}

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="!text-xl sm:!text-2xl font-bold tracking-tight text-[#18121F] leading-tight break-words">
                    {member.full_name}
                  </h1>
                  <Badge
                    variant="secondary"
                    className="font-mono text-[11px] font-semibold bg-[#F3EFF7] text-[#581C87] border border-[#E5DAF1] shrink-0"
                  >
                    {member.member_code}
                  </Badge>
                  {member.lifecycle_status === "archived" && (
                    <Badge variant="secondary" className="bg-slate-100 text-slate-700 text-[11px] shrink-0">
                      Archived
                    </Badge>
                  )}
                  <MemberStatusBadge status={member.status} className="shrink-0" />
                </div>
              </div>
            </div>

            {/* Quick actions */}
            <div className="flex flex-wrap items-center gap-2 shrink-0 w-full lg:w-auto lg:justify-end">
              <a href={`tel:${member.phone}`} className="inline-flex">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-11 px-3 rounded-lg text-xs font-medium gap-1.5 border-[#EAE5EF] text-[#18121F] hover:bg-[#FAF7FC] sm:h-9"
                >
                  <Phone className="w-3.5 h-3.5 text-[#581C87]" /> Call
                </Button>
              </a>

              <Button
                size="sm"
                variant="whatsapp"
                onClick={handleSendWhatsApp}
                className="h-11 px-3 rounded-lg text-xs font-medium gap-1.5 sm:h-9"
              >
                <MessageSquare className="w-3.5 h-3.5" /> WhatsApp
              </Button>

              {member.lifecycle_status !== "archived" && (
                <Button
                  size="sm"
                  disabled={Boolean(activeMembershipPause)}
                  onClick={() => openRenewOrChangePlan("renewal")}
                  title={
                    activeMembershipPause
                      ? "Resume the membership before renewing."
                      : undefined
                  }
                  className="h-11 px-3.5 rounded-lg text-xs font-semibold gap-1.5 bg-[#581C87] hover:bg-[#3B0764] text-white shadow-xs disabled:opacity-50 sm:h-9"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Renew
                </Button>
              )}

              {attendanceEnabled && member.lifecycle_status !== "archived" && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={member.status === "paused"}
                  onClick={() => setActiveTab("attendance")}
                  title={member.status === "paused" ? "Resume the membership before recording attendance." : undefined}
                  className="h-11 px-3 rounded-lg text-xs font-medium gap-1.5 border-[#EAE5EF] text-[#18121F] hover:bg-[#FAF7FC] disabled:opacity-50 sm:h-9"
                >
                  <UserCheck className="w-3.5 h-3.5 text-[#581C87]" />
                  {member.status === "paused" ? "Paused" : "Check In"}
                </Button>
              )}

              <div className="relative">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-haspopup="menu"
                  aria-expanded={moreActionsOpen}
                  onClick={() => setMoreActionsOpen((open) => !open)}
                  className="h-11 px-3 rounded-lg text-xs font-medium gap-1.5 border-[#EAE5EF] text-[#18121F] hover:bg-[#FAF7FC] sm:h-9"
                >
                  <MoreHorizontal className="w-3.5 h-3.5" /> More Actions
                </Button>
                {moreActionsOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 top-12 z-30 w-52 rounded-xl border border-[#EAE5EF] bg-white p-1.5 shadow-lg sm:top-10"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreActionsOpen(false);
                        setActiveTab("personal");
                        startEditingPersonal();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#18121F] hover:bg-[#FAF7FC]"
                    >
                      <Edit3 className="h-3.5 w-3.5 text-[#581C87]" /> Edit Profile
                    </button>
                    <div className="my-1 border-t border-[#F1ECF6]" />
                    {member.lifecycle_status === "archived" ? (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMoreActionsOpen(false);
                          setLifecycleError(null);
                          setLifecycleConfirmOpen(true);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" /> Restore Member
                      </button>
                    ) : (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMoreActionsOpen(false);
                          setLifecycleError(null);
                          setLifecycleConfirmOpen(true);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Archive className="h-3.5 w-3.5" /> Archive Member
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

        </CardContent>
      </Card>

      {/* ================================================================== */}
      {/* SECTION-WISE 6 PROFILE TABS */}
      {/* ================================================================== */}
      <Tabs
        value={activeTab}
        onValueChange={(val) => setActiveTab(val as ProfileTab)}
        className="space-y-5"
      >
        <div className="overflow-x-auto pb-1">
          <TabsList className="bg-[#F3EFF7] border border-[#EAE5EF] h-auto p-1 flex-nowrap sm:flex-wrap gap-1">
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger
              value="membership"
              badge={<Badge variant="secondary" className="text-[10px] px-1.5">{memberMemberships.length}</Badge>}
            >
              Membership & Renewals
            </TabsTrigger>
            <TabsTrigger
              value="payments"
              badge={<Badge variant="secondary" className="text-[10px] px-1.5">{memberPayments.length}</Badge>}
            >
              Payments
            </TabsTrigger>
            {attendanceEnabled && (
              <TabsTrigger
                value="attendance"
                badge={
                  attendance.records.length > 0 ? (
                    <Badge variant="secondary" className="text-[10px] px-1.5">
                      {attendance.records.length}
                    </Badge>
                  ) : undefined
                }
              >
                Attendance
              </TabsTrigger>
            )}
            <TabsTrigger value="personal">Profile Information</TabsTrigger>
            <TabsTrigger
              value="activity"
              badge={
                memberFollowups.filter((f) => f.status === "pending").length > 0 ? (
                  <Badge variant="warning" className="text-[10px] px-1.5">
                    {memberFollowups.filter((f) => f.status === "pending").length}
                  </Badge>
                ) : undefined
              }
            >
              Activity & Follow-ups
            </TabsTrigger>
          </TabsList>
        </div>

        {/* ================================================================ */}
        {/* TAB 1 — OVERVIEW */}
        {/* ================================================================ */}
        <TabsContent value="overview" className="space-y-5">
          {/* Top Financial & Plan KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="border-[#EAE5EF]">
              <CardContent className="p-4 space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5F5768]">
                  Current Plan
                </span>
                <div className="text-sm font-bold text-[#18121F] leading-snug">
                  {getMembershipDisplayName(currentMship, businessPlans, "No Active Plan")}
                </div>
                <div className="text-xs text-[#5F5768]">
                  {currentMship
                    ? `${formatDate(currentMship.start_date)} → ${formatDate(currentMship.end_date)}`
                    : "Assign a plan to begin"}
                </div>
              </CardContent>
            </Card>

            <Card className="border-[#EAE5EF]">
              <CardContent className="p-4 space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5F5768]">
                  Total Membership Amount
                </span>
                <div className="text-2xl font-bold text-[#18121F]">
                  {formatCurrency(financialTotals.totalMembershipAmount)}
                </div>
                <div className="text-xs text-[#5F5768]">
                  Current term: {formatCurrency(currentMship?.final_amount || 0)}
                </div>
              </CardContent>
            </Card>

            <Card className="border-[#EAE5EF]">
              <CardContent className="p-4 space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5F5768]">
                  Total Amount Paid
                </span>
                <div className="text-2xl font-bold text-emerald-700">
                  {formatCurrency(financialTotals.totalPaid)}
                </div>
                <div className="text-xs text-[#5F5768]">
                  {memberPayments.length} payment{memberPayments.length === 1 ? "" : "s"} recorded
                </div>
              </CardContent>
            </Card>

            <Card
              className={
                financialTotals.totalPending > 0
                  ? "border-rose-200 bg-rose-50/30"
                  : "border-[#EAE5EF]"
              }
            >
              <CardContent className="p-4 space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5F5768]">
                  Pending Balance
                </span>
                <div
                  className={`text-2xl font-bold ${
                    financialTotals.totalPending > 0 ? "text-rose-700" : "text-emerald-700"
                  }`}
                >
                  {formatCurrency(financialTotals.totalPending)}
                </div>
                <div className="text-xs">
                  {financialTotals.totalPending > 0 ? (
                    <button
                      type="button"
                      onClick={() => openRecordPaymentModal()}
                      className="font-semibold text-[#581C87] hover:underline cursor-pointer"
                    >
                      Collect balance now →
                    </button>
                  ) : (
                    <span className="text-emerald-700 font-medium inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" /> All dues cleared
                    </span>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Main 2-column Overview Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Left 2 Columns: Recent Payments */}
            <div className="space-y-5">
              {/* Recent Payments */}
              <Card className="border-[#EAE5EF]">
                <CardHeader className="p-5 pb-3 flex flex-row items-center justify-between">
                  <div>
                    <CardTitle className="text-sm font-bold text-[#18121F]">
                      Recent Payments
                    </CardTitle>
                    <CardDescription className="text-xs text-[#5F5768]">
                      Latest transactions recorded for this member.
                    </CardDescription>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab("payments")}
                    className="text-xs font-semibold text-[#581C87] hover:underline cursor-pointer"
                  >
                    View all →
                  </button>
                </CardHeader>
                <CardContent className="p-5 pt-2">
                  {memberPayments.length === 0 ? (
                    <p className="text-xs text-[#5F5768] py-4 text-center">
                      No payments recorded yet.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {memberPayments.slice(0, 4).map((pay) => (
                        <div
                          key={pay.id}
                          className="p-3 rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] flex items-center justify-between gap-3 text-xs"
                        >
                          <div>
                            <div className="font-semibold text-[#18121F]">
                              {pay.plan_name || "Membership Payment"}
                            </div>
                            <div className="text-[11px] text-[#5F5768]">
                              {formatDate(pay.paid_at)} • {pay.payment_mode.toUpperCase()} •{" "}
                              <span className="font-mono">{pay.transaction_ref || "—"}</span>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-bold text-emerald-700">
                              {formatCurrency(pay.amount)}
                            </div>
                            <Badge
                              variant={pay.status === "paid" ? "success" : "warning"}
                              className="text-[10px] mt-0.5 capitalize"
                            >
                              {pay.status}
                            </Badge>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            {/* Right Column: Recent Attendance Summary (when enabled) + Recent Activities */}
            <div className="space-y-5">
              {attendanceEnabled && (
                <Card className="border-[#EAE5EF]">
                  <CardHeader className="p-5 pb-3 flex flex-row items-center justify-between">
                    <div>
                      <CardTitle className="text-sm font-bold text-[#18121F]">
                        Recent Attendance Summary
                      </CardTitle>
                      <CardDescription className="text-xs text-[#5F5768]">
                        Real check-in records ({businessTimezone})
                      </CardDescription>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab("attendance")}
                      className="text-xs font-semibold text-[#581C87] hover:underline cursor-pointer"
                    >
                      Open →
                    </button>
                  </CardHeader>
                  <CardContent className="p-5 pt-2 space-y-3">
                    {attendance.loading ? (
                      <div className="h-24 rounded-xl bg-[#F3EFF7]/60 animate-pulse" />
                    ) : (
                      <>
                        <div className="grid grid-cols-2 gap-2.5 text-xs">
                          <div className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-100">
                            <span className="text-[11px] text-emerald-700 block">Present</span>
                            <span className="text-lg font-bold text-emerald-800">
                              {overallAttendanceSummary.present}
                            </span>
                          </div>
                          <div className="p-2.5 rounded-xl bg-amber-50/70 border border-amber-100">
                            <span className="text-[11px] text-amber-700 block">Late</span>
                            <span className="text-lg font-bold text-amber-800">
                              {overallAttendanceSummary.late}
                            </span>
                          </div>
                          <div className="p-2.5 rounded-xl bg-rose-50/70 border border-rose-100">
                            <span className="text-[11px] text-rose-700 block">Absent</span>
                            <span className="text-lg font-bold text-rose-800">
                              {overallAttendanceSummary.absent}
                            </span>
                          </div>
                          <div className="p-2.5 rounded-xl bg-blue-50/70 border border-blue-100">
                            <span className="text-[11px] text-blue-700 block">Leave</span>
                            <span className="text-lg font-bold text-blue-800">
                              {overallAttendanceSummary.leave}
                            </span>
                          </div>
                        </div>

                        <div className="p-3 rounded-xl bg-[#FAF7FC] border border-[#E4D8F3] flex items-center justify-between text-xs">
                          <span className="text-[#5F5768]">Attendance Rate</span>
                          <span className="font-bold text-[#581C87]">
                            {overallAttendanceSummary.attendancePercentage !== null
                              ? `${overallAttendanceSummary.attendancePercentage}%`
                              : "No records yet"}
                          </span>
                        </div>

                        {attendance.records[0] && (
                          <div className="text-[11px] text-[#5F5768] flex items-center justify-between pt-1">
                            <span>Last recorded:</span>
                            <span className="font-semibold text-[#18121F]">
                              {formatAttendanceDateLabel(attendance.records[0].attendance_date)} (
                              {attendance.records[0].status})
                            </span>
                          </div>
                        )}
                      </>
                    )}
                  </CardContent>
                </Card>
              )}

              {/* Recent Activities */}
              <Card className="border-[#EAE5EF]">
                <CardHeader className="p-5 pb-3 flex flex-row items-center justify-between">
                  <CardTitle className="text-sm font-bold text-[#18121F]">
                    Recent Activities
                  </CardTitle>
                  <button
                    type="button"
                    onClick={() => setActiveTab("activity")}
                    className="text-xs font-semibold text-[#581C87] hover:underline cursor-pointer"
                  >
                    Timeline →
                  </button>
                </CardHeader>
                <CardContent className="p-5 pt-2 space-y-2.5">
                  {unifiedActivities.slice(0, 5).map((act) => (
                    <div
                      key={act.id}
                      className="pb-2.5 last:pb-0 border-b last:border-b-0 border-[#EAE5EF] text-xs space-y-0.5"
                    >
                      <div className="font-semibold text-[#18121F]">{act.title}</div>
                      <div className="text-[11px] text-[#5F5768] line-clamp-2">
                        {act.description}
                      </div>
                      <div className="text-[10px] text-[#5F5768]">
                        {formatAttendanceDateTime(act.timestamp, businessTimezone)} • {act.actor}
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>
          </div>
        </TabsContent>

        {/* ================================================================ */}
        {/* TAB 2 — MEMBERSHIP & RENEWALS */}
        {/* ================================================================ */}
        <TabsContent value="membership" className="space-y-5">
          {/* Action Bar */}
          <Card className="border-[#EAE5EF]">
            <CardContent className="space-y-4 p-4 sm:p-5">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-[#5F5768]">
                      Current Membership
                    </span>
                    <MemberStatusBadge status={currentMship?.status || member.status} />
                  </div>
                  <div className="text-lg font-bold text-[#18121F]">
                    {getMembershipDisplayName(currentMship, businessPlans)}
                  </div>
                  {(() => {
                    const matchedPlan = currentMship
                      ? businessPlans.find((p) => p.id === currentMship.plan_id)
                      : undefined;
                    return matchedPlan?.description ? (
                      <p className="pt-1 text-xs text-[#5F5768] whitespace-pre-line break-words leading-relaxed">
                        {matchedPlan.description}
                      </p>
                    ) : null;
                  })()}
                </div>

                <div className="flex w-full flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center lg:w-auto lg:justify-end">
                {currentMship &&
                  (activeMembershipPause ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setPauseError("");
                        setResumeDialogOpen(true);
                      }}
                      className="h-11 w-full gap-1.5 border-emerald-200 text-xs text-emerald-800 hover:bg-emerald-50 sm:h-10 sm:w-auto"
                    >
                      <PlayCircle className="w-3.5 h-3.5" /> Resume Membership
                    </Button>
                  ) : pauseFeatureAvailable &&
                    ["active", "expiring_soon"].includes(currentMship.status) && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={openPauseDialog}
                        className="h-11 w-full gap-1.5 text-xs sm:h-10 sm:w-auto"
                      >
                        <PauseCircle className="w-3.5 h-3.5 text-[#581C87]" /> Pause Membership
                      </Button>
                    ))}
                <Button
                  size="sm"
                  variant="outline"
                  disabled={Boolean(activeMembershipPause)}
                  onClick={() => openRenewOrChangePlan("plan_change")}
                  className="h-11 w-full gap-1.5 text-xs sm:h-10 sm:w-auto"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5 text-[#581C87]" /> Change Plan
                </Button>
                </div>
              </div>

              {currentMship && (
                <div className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-[#F1ECF6] pt-4 sm:grid-cols-3 lg:grid-cols-5">
                  <div>
                    <span className="block text-[11px] font-medium text-[#5F5768]">Start Date</span>
                    <span className="mt-1 block text-sm font-semibold text-[#18121F]">
                      {formatDate(currentMship.start_date)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-medium text-[#5F5768]">Expiry Date</span>
                    <span className="mt-1 block text-sm font-semibold text-[#18121F]">
                      {formatDate(currentMship.end_date)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-medium text-[#5F5768]">Total Membership Amount</span>
                    <span className="mt-1 block text-sm font-semibold text-[#18121F]">
                      {formatCurrency(currentMship.final_amount)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-medium text-[#5F5768]">Amount Paid</span>
                    <span className="mt-1 block text-sm font-semibold text-emerald-700">
                      {formatCurrency(currentMship.paid_amount)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] font-medium text-[#5F5768]">Pending Balance</span>
                    <span
                      className={`mt-1 block text-sm font-semibold ${
                        currentMship.balance_amount > 0 ? "text-rose-700" : "text-emerald-700"
                      }`}
                    >
                      {formatCurrency(currentMship.balance_amount)}
                    </span>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
          {activeMembershipPause && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              <strong>Membership paused.</strong>{" "}
              {activeMembershipPause.expected_resume_date &&
              activeMembershipPause.expected_resume_date < todayLocalDate
                ? `Expected resume date ${formatDate(activeMembershipPause.expected_resume_date)} has passed.`
                : activeMembershipPause.expected_resume_date
                  ? `Expected to resume ${formatDate(activeMembershipPause.expected_resume_date)}.`
                  : "No expected resume date was entered. "}
              Renewals and plan changes are unavailable until it is resumed.
            </div>
          )}

          {/* Complete Membership History Table */}
          <Card className="border-[#EAE5EF]">
            <CardHeader className="p-5 pb-3">
              <CardTitle className="text-base font-bold text-[#18121F] flex items-center gap-2">
                <History className="w-4 h-4 text-[#581C87]" />
                Membership History
              </CardTitle>
              <CardDescription className="text-xs text-[#5F5768]">
                Non-destructive audit history of every membership term, renewal, plan change, and extension. Previous records are never overwritten.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-5 pt-2">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Plan Name</TableHead>
                    <TableHead>Start Date</TableHead>
                    <TableHead>Expiry Date</TableHead>
                    <TableHead>Original Price</TableHead>
                    <TableHead>Discount</TableHead>
                    <TableHead>Charged</TableHead>
                    <TableHead>Payment Status</TableHead>
                    <TableHead>Renewal Date</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Details</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {memberMemberships.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={10} className="h-28 text-center text-xs text-[#5F5768]">
                        No membership records found.
                      </TableCell>
                    </TableRow>
                  ) : (
                    memberMemberships.map((ms) => (
                      <TableRow key={ms.id}>
                        <TableCell>
                          <div className="font-semibold text-[#18121F] text-xs">{ms.plan_name}</div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                            {ms.action_type && (
                              <span className="text-[10px] uppercase tracking-wider text-[#5F5768]">
                                {ms.action_type.replace(/_/g, " ")}
                              </span>
                            )}
                            {ms.data_source === "import" && (
                              <Badge
                                variant="secondary"
                                className="text-[9px] px-1.5 py-0 bg-blue-50 text-blue-700 border border-blue-200"
                              >
                                Imported Historical
                              </Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-xs text-[#18121F]">
                          {formatDate(ms.start_date)}
                        </TableCell>
                        <TableCell className="text-xs text-[#18121F]">
                          {formatDate(ms.end_date)}
                        </TableCell>
                        <TableCell className="text-xs text-[#5F5768]">
                          {formatCurrency(ms.plan_fee)}
                        </TableCell>
                        <TableCell className="text-xs text-[#5F5768]">
                          {ms.discount > 0 ? `-${formatCurrency(ms.discount)}` : "—"}
                        </TableCell>
                        <TableCell className="text-xs font-semibold text-[#18121F]">
                          {formatCurrency(ms.final_amount)}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col gap-0.5">
                            {getPaymentStatusBadge(ms)}
                            {ms.balance_amount > 0 && (
                              <span className="text-[10px] text-rose-700 font-semibold">
                                Due {formatCurrency(ms.balance_amount)}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-xs text-[#5F5768]">
                          {ms.renewal_date ? formatDate(ms.renewal_date) : formatDate(ms.created_at)}
                        </TableCell>
                        <TableCell>
                          <MemberStatusBadge status={ms.status} />
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setViewMembershipDetail(ms)}
                            className="h-7 px-2 text-xs gap-1 text-[#581C87]"
                          >
                            <Eye className="w-3.5 h-3.5" /> View
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          {(memberPauseHistory.length > 0 || pauseFeatureAvailable) && (
            <Card className="border-[#EAE5EF]">
              <CardHeader className="p-5 pb-3">
                <CardTitle className="text-sm font-bold text-[#18121F] flex items-center gap-2">
                  <PauseCircle className="w-4 h-4 text-[#581C87]" />
                  Pause History
                </CardTitle>
                <CardDescription className="text-xs text-[#5F5768]">
                  Every pause and resume is recorded. Payments and earlier membership history remain unchanged.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-5 pt-2">
                {memberPauseHistory.length === 0 ? (
                  <p className="py-5 text-center text-xs text-[#5F5768]">
                    No pause history for this member.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Pause Start</TableHead>
                          <TableHead>Expected Resume</TableHead>
                          <TableHead>Actual Resume</TableHead>
                          <TableHead>Paused Days</TableHead>
                          <TableHead>Reason</TableHead>
                          <TableHead>Expiry Adjustment</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {memberPauseHistory.map((pause) => (
                          <TableRow key={pause.id}>
                            <TableCell className="text-xs">{formatDate(pause.pause_start_date)}</TableCell>
                            <TableCell className="text-xs">
                              {pause.expected_resume_date ? formatDate(pause.expected_resume_date) : "Not set"}
                            </TableCell>
                            <TableCell className="text-xs">
                              {pause.actual_resume_date ? formatDate(pause.actual_resume_date) : "In progress"}
                            </TableCell>
                            <TableCell className="text-xs">
                              {pause.paused_days === null || pause.paused_days === undefined
                                ? "In progress"
                                : pause.paused_days}
                            </TableCell>
                            <TableCell className="max-w-48 text-xs text-[#5F5768]">
                              {pause.reason || "—"}
                            </TableCell>
                            <TableCell className="text-xs">
                              {pause.adjusted_end_date
                                ? `${formatDate(pause.original_end_date)} → ${formatDate(pause.adjusted_end_date)}`
                                : "Pending resume"}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* ================================================================ */}
        {/* TAB 3 — PAYMENTS */}
        {/* ================================================================ */}
        <TabsContent value="payments" className="space-y-5">
          {/* Payment Summary & Action */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Card className="border-[#EAE5EF]">
              <CardContent className="p-4">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5F5768]">
                  Total Billed
                </span>
                <div className="mt-1 text-xl font-bold text-[#18121F]">
                  {formatCurrency(financialTotals.totalMembershipAmount)}
                </div>
              </CardContent>
            </Card>
            <Card className="border-[#EAE5EF]">
              <CardContent className="p-4">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5F5768]">
                  Total Paid
                </span>
                <div className="mt-1 text-xl font-bold text-emerald-700">
                  {formatCurrency(financialTotals.totalPaid)}
                </div>
              </CardContent>
            </Card>
            <Card className="border-[#EAE5EF]">
              <CardContent className="p-4 flex items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5F5768]">
                    Pending Balance
                  </span>
                  <div
                    className={`mt-1 text-xl font-bold ${
                      financialTotals.totalPending > 0 ? "text-rose-700" : "text-emerald-700"
                    }`}
                  >
                    {formatCurrency(financialTotals.totalPending)}
                  </div>
                </div>
                <Button
                  size="sm"
                  onClick={() => openRecordPaymentModal()}
                  className="text-xs gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" /> Record Payment
                </Button>
              </CardContent>
            </Card>
          </div>

          {/* Complete Immutable Payment History Table */}
          <Card className="border-[#EAE5EF]">
            <CardHeader className="p-5 pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <CardTitle className="text-base font-bold text-[#18121F] flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-[#581C87]" />
                  Member Payment Ledger
                </CardTitle>
                <CardDescription className="text-xs text-[#5F5768]">
                  Immutable ledger of all payments. Successful payment records cannot be overwritten or silently deleted.
                </CardDescription>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => openRecordPaymentModal()}
                className="text-xs gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" /> Record New Payment
              </Button>
            </CardHeader>
            <CardContent className="p-5 pt-2">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Payment Date</TableHead>
                    <TableHead>Amount</TableHead>
                    <TableHead>Payment Method</TableHead>
                    <TableHead>Transaction / Ref ID</TableHead>
                    <TableHead>Payment Status</TableHead>
                    <TableHead>Term Pending Balance</TableHead>
                    <TableHead className="text-right">Receipt</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {memberPayments.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="h-28 text-center text-xs text-[#5F5768]">
                        No payments recorded for this member yet.
                      </TableCell>
                    </TableRow>
                  ) : (
                    memberPayments.map((pay) => {
                      const linkedMship = memberMemberships.find(
                        (ms) => ms.id === pay.membership_id
                      );
                      const termBalance = linkedMship?.balance_amount ?? 0;

                      return (
                        <TableRow key={pay.id}>
                          <TableCell className="text-xs">
                            <div className="font-medium text-[#18121F]">
                              {formatDate(pay.paid_at)}
                            </div>
                            <div className="text-[11px] text-[#5F5768]">
                              {pay.plan_name || linkedMship?.plan_name || "Membership"}
                            </div>
                          </TableCell>
                          <TableCell className="text-xs font-bold text-emerald-700">
                            {formatCurrency(pay.amount)}
                          </TableCell>
                          <TableCell>
                            <Badge variant="secondary" className="uppercase text-[10px]">
                              {pay.payment_mode}
                            </Badge>
                          </TableCell>
                          <TableCell className="font-mono text-xs text-[#18121F]">
                            {pay.transaction_ref || "—"}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                pay.status === "paid"
                                  ? "success"
                                  : pay.status === "partial"
                                    ? "warning"
                                    : "destructive"
                              }
                              className="capitalize text-[10px]"
                            >
                              {pay.status}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs">
                            {termBalance > 0 ? (
                              <span className="font-semibold text-rose-700">
                                {formatCurrency(termBalance)}
                              </span>
                            ) : (
                              <span className="text-emerald-700 font-medium">₹0 (Cleared)</span>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setViewReceiptPayment(pay)}
                              className="h-7 px-2 text-xs gap-1 text-[#581C87]"
                            >
                              <Receipt className="w-3.5 h-3.5" /> View
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ================================================================ */}
        {/* TAB 4 — ATTENDANCE */}
        {/* ================================================================ */}
        <TabsContent value="attendance">
          {!attendanceEnabled ? (
            <Card className="border-[#EAE5EF] p-8 text-center space-y-2.5">
              <UserCheck className="w-8 h-8 text-[#9333EA] mx-auto" />
              <h3 className="text-base font-bold text-[#18121F]">
                Attendance Feature Not Enabled
              </h3>
              <p className="text-xs text-[#5F5768] max-w-md mx-auto">
                Manual attendance is managed at the platform level. Please contact MemSubs support to enable attendance for your business.
              </p>
            </Card>
          ) : (
            <MemberAttendanceTab
              member={member}
              businessTimezone={businessTimezone}
              manualAttendanceEnabled={currentBusiness?.manual_attendance_enabled !== false}
              records={attendance.records}
              auditLogs={attendance.auditLogs}
              todayDate={attendance.todayDate}
              loading={attendance.loading}
              error={attendance.error}
              onCheckIn={attendance.checkIn}
              onCheckOut={attendance.checkOut}
              onCorrect={attendance.correctAttendance}
              onLogLocalActivity={(action, description) =>
                logActivity({
                  business_id: member.business_id,
                  user_name: "Business Admin",
                  entity_type: "attendance",
                  entity_id: member.id,
                  member_id: member.id,
                  action,
                  description,
                })
              }
            />
          )}
        </TabsContent>

        {/* ================================================================ */}
        {/* TAB 5 — PERSONAL DETAILS */}
        {/* ================================================================ */}
        <TabsContent value="personal">
          <Card className="border-[#EAE5EF]">
            <CardHeader className="p-5 pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <CardTitle className="text-base font-bold text-[#18121F] flex items-center gap-2">
                  <User className="w-4 h-4 text-[#581C87]" />
                  Profile Information
                </CardTitle>
                <CardDescription className="text-xs text-[#5F5768]">
                  Contact information, demographics, emergency contact, and desk notes.
                </CardDescription>
              </div>
              {!editingPersonal && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={startEditingPersonal}
                  className="text-xs gap-1.5"
                >
                  <Edit3 className="w-3.5 h-3.5 text-[#581C87]" /> Edit Profile Information
                </Button>
              )}
            </CardHeader>

            <CardContent className="p-5 pt-2">
              {personalSavedNotice && (
                <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  {personalSavedNotice}
                </div>
              )}

              {!editingPersonal ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-5 gap-y-4 text-xs">
                  <div className="min-w-0 border-b border-[#F1ECF6] pb-3">
                    <span className="text-[#5F5768] block mb-1">Mobile Number</span>
                    <span className="font-semibold text-[#18121F]">{member.phone}</span>
                  </div>
                  <div className="min-w-0 border-b border-[#F1ECF6] pb-3">
                    <span className="text-[#5F5768] block mb-1">Email Address</span>
                    <span className="font-semibold text-[#18121F]">
                      {member.email || "Not provided"}
                    </span>
                  </div>
                  <div
                    className={`min-w-0 pb-3 ${
                      hasExistingFutureDob
                        ? "border-l-2 border-amber-400 pl-3"
                        : "border-b border-[#F1ECF6]"
                    }`}
                  >
                    <span className="text-[#5F5768] block mb-1">Date of Birth</span>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`font-semibold ${
                          hasExistingFutureDob ? "text-amber-900" : "text-[#18121F]"
                        }`}
                      >
                        {member.date_of_birth ? formatDate(member.date_of_birth) : "Not provided"}
                      </span>
                      {hasExistingFutureDob && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                          <AlertTriangle className="w-3 h-3" /> Future date — please update
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="min-w-0 border-b border-[#F1ECF6] pb-3">
                    <span className="text-[#5F5768] block mb-1">Blood Group</span>
                    <span className="font-semibold text-[#18121F] inline-flex items-center gap-1">
                      <Droplets className="w-3.5 h-3.5 text-[#5F5768]" />
                      {member.blood_group || "Not provided"}
                    </span>
                  </div>
                  <div className="min-w-0 border-b border-[#F1ECF6] pb-3">
                    <span className="text-[#5F5768] block mb-1">Gender</span>
                    <span className="font-semibold text-[#18121F] capitalize">
                      {member.gender || "Not specified"}
                    </span>
                  </div>
                  <div className="min-w-0 border-b border-[#F1ECF6] pb-3">
                    <span className="text-[#5F5768] block mb-1">Joining Date</span>
                    <span className="font-semibold text-[#18121F]">
                      {formatDate(member.join_date)}
                    </span>
                  </div>
                  <div className="min-w-0 border-b border-[#F1ECF6] pb-3 sm:col-span-2">
                    <span className="text-[#5F5768] block mb-1">Address</span>
                    <span className="font-medium text-[#18121F]">
                      {member.address || "Not provided"}
                    </span>
                  </div>
                  <div className="min-w-0 border-b border-[#F1ECF6] pb-3">
                    <span className="text-[#5F5768] block mb-1">City</span>
                    <span className="font-semibold text-[#18121F] inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-[#5F5768]" />
                      {member.city || "Not provided"}
                    </span>
                  </div>
                  <div className="min-w-0 border-b border-[#F1ECF6] pb-3 sm:col-span-2 lg:col-span-3">
                    <span className="text-[#5F5768] block mb-1">Emergency Contact</span>
                    <span className="font-medium text-[#18121F]">
                      {member.emergency_contact_name || member.emergency_contact_phone
                        ? `${member.emergency_contact_name || "Contact"}${
                            member.emergency_contact_phone
                              ? ` • ${member.emergency_contact_phone}`
                              : ""
                          }`
                        : "Not provided"}
                    </span>
                  </div>
                  <div className="min-w-0 border-b border-[#F1ECF6] pb-3 sm:col-span-2 lg:col-span-3">
                    <span className="text-[#5F5768] block mb-1">Notes</span>
                    <span className="font-medium text-[#18121F] whitespace-pre-wrap">
                      {member.notes || "No notes added."}
                    </span>
                  </div>
                </div>
              ) : (
                <form onSubmit={handlePersonalSave} className="space-y-4">
                  <MemberPhotoPicker
                    fullName={personalForm.full_name || member.full_name}
                    photoUrl={personalPhotoRemoved ? "" : getMemberPhotoSrc(member)}
                    file={personalPhotoFile}
                    onFileChange={(file) => {
                      setPersonalPhotoFile(file);
                      if (file) setPersonalPhotoRemoved(false);
                      setPersonalPhotoError(null);
                    }}
                    onRemove={() => {
                      setPersonalPhotoFile(null);
                      setPersonalPhotoRemoved(true);
                      setPersonalPhotoError(null);
                    }}
                  />
                  {personalPhotoError && (
                    <p role="alert" className="text-sm font-medium text-rose-700">
                      {personalPhotoError}
                    </p>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#18121F]">Full Name *</label>
                      <Input
                        required
                        value={personalForm.full_name}
                        onChange={(e) =>
                          setPersonalForm({ ...personalForm, full_name: e.target.value })
                        }
                        className="text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#18121F]">
                        Mobile Number *
                      </label>
                      <Input
                        required
                        value={personalForm.phone}
                        onChange={(e) =>
                          setPersonalForm({ ...personalForm, phone: e.target.value })
                        }
                        className="text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#18121F]">
                        Email Address
                      </label>
                      <Input
                        type="email"
                        value={personalForm.email}
                        onChange={(e) =>
                          setPersonalForm({ ...personalForm, email: e.target.value })
                        }
                        className="text-xs"
                      />
                    </div>
                  </div>

                  {hasExistingFutureDob && (
                    <div
                      role="status"
                      className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 flex items-start gap-2"
                    >
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        This member&apos;s saved Date of Birth ({formatDate(member.date_of_birth!)}) is in the future. Please enter a valid date on or before today ({formatDate(todayLocalDate)}) or clear the field before saving.
                      </span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="space-y-1">
                      <label htmlFor="edit-member-dob" className="text-xs font-semibold text-[#18121F]">
                        Date of Birth
                      </label>
                      <Input
                        id="edit-member-dob"
                        type="date"
                        max={todayLocalDate}
                        aria-invalid={Boolean(personalDobError)}
                        value={personalForm.date_of_birth}
                        onChange={(e) => {
                          const nextDob = e.target.value;
                          setPersonalForm({ ...personalForm, date_of_birth: nextDob });
                          const check = validateDateOfBirth(nextDob, {
                            todayIso: todayLocalDate,
                          });
                          setPersonalDobError(check.ok ? null : check.error);
                        }}
                        className={`text-xs ${
                          personalDobError
                            ? "border-rose-400 focus-visible:ring-rose-400/40"
                            : ""
                        }`}
                      />
                      {personalDobError && (
                        <p role="alert" className="text-[11px] font-medium text-rose-600">
                          {personalDobError}
                        </p>
                      )}
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#18121F]">Blood Group</label>
                      <select
                        value={personalForm.blood_group}
                        onChange={(e) =>
                          setPersonalForm({
                            ...personalForm,
                            blood_group: e.target.value as "" | BloodGroup,
                          })
                        }
                        className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
                      >
                        <option value="">Not specified</option>
                        {BLOOD_GROUPS.map((bg) => (
                          <option key={bg} value={bg}>
                            {bg}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#18121F]">
                        Gender (Optional)
                      </label>
                      <select
                        value={personalForm.gender}
                        onChange={(e) =>
                          setPersonalForm({
                            ...personalForm,
                            gender: e.target.value as "" | "male" | "female" | "other",
                          })
                        }
                        className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
                      >
                        <option value="">Not specified</option>
                        <option value="male">Male</option>
                        <option value="female">Female</option>
                        <option value="other">Other</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#18121F]">Joining Date</label>
                      <Input
                        type="date"
                        value={personalForm.join_date}
                        onChange={(e) =>
                          setPersonalForm({ ...personalForm, join_date: e.target.value })
                        }
                        className="text-xs"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="space-y-1 sm:col-span-2">
                      <label className="text-xs font-semibold text-[#18121F]">Address</label>
                      <Input
                        value={personalForm.address}
                        onChange={(e) =>
                          setPersonalForm({ ...personalForm, address: e.target.value })
                        }
                        placeholder="Street, Locality, Landmark"
                        className="text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#18121F]">City</label>
                      <Input
                        value={personalForm.city}
                        onChange={(e) =>
                          setPersonalForm({ ...personalForm, city: e.target.value })
                        }
                        placeholder="e.g. Bengaluru"
                        className="text-xs"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#18121F]">
                        Emergency Contact Name (Optional)
                      </label>
                      <Input
                        value={personalForm.emergency_contact_name}
                        onChange={(e) =>
                          setPersonalForm({
                            ...personalForm,
                            emergency_contact_name: e.target.value,
                          })
                        }
                        placeholder="e.g. Spouse / Guardian name"
                        className="text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#18121F]">
                        Emergency Contact Phone (Optional)
                      </label>
                      <Input
                        value={personalForm.emergency_contact_phone}
                        onChange={(e) =>
                          setPersonalForm({
                            ...personalForm,
                            emergency_contact_phone: e.target.value,
                          })
                        }
                        placeholder="+91 98765 00000"
                        className="text-xs"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#18121F]">Notes</label>
                    <textarea
                      rows={3}
                      value={personalForm.notes}
                      onChange={(e) =>
                        setPersonalForm({ ...personalForm, notes: e.target.value })
                      }
                      placeholder="Batch preference, trainer notes, medical considerations..."
                      className="w-full rounded-lg border border-[#EAE5EF] bg-white p-2.5 text-xs text-[#18121F] focus:outline-none focus:ring-2 focus:ring-[#A855F7]/40"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[#EAE5EF]">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={savingPersonal}
                      onClick={() => {
                        setPersonalDobError(null);
                        setPersonalPhotoError(null);
                        setEditingPersonal(false);
                      }}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      size="sm"
                      disabled={savingPersonal}
                      className="gap-1.5"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {savingPersonal ? "Saving..." : "Save Profile Information"}
                    </Button>
                  </div>
                </form>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ================================================================ */}
        {/* TAB 6 — ACTIVITY & FOLLOW-UPS */}
        {/* ================================================================ */}
        <TabsContent value="activity" className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
            {/* Follow-ups Panel */}
            <Card className="border-[#EAE5EF]">
              <CardHeader className="p-5 pb-3">
                <CardTitle className="text-sm font-bold text-[#18121F] flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#9333EA]" />
                  Follow-ups & Notes
                </CardTitle>
                <CardDescription className="text-xs text-[#5F5768]">
                  Schedule renewal calls, payment reminders, or coaching check-ins.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-5 pt-2 space-y-4">
                <form onSubmit={handleAddFollowup} className="space-y-2.5">
                  <textarea
                    rows={2}
                    required
                    value={followupNote}
                    onChange={(e) => setFollowupNote(e.target.value)}
                    placeholder="Add a follow-up note..."
                    className="w-full rounded-lg border border-[#EAE5EF] bg-white p-2.5 text-xs text-[#18121F] focus:outline-none focus:ring-2 focus:ring-[#A855F7]/40"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      type="date"
                      value={followupDate}
                      onChange={(e) => setFollowupDate(e.target.value)}
                      className="h-9 text-xs flex-1"
                      aria-label="Follow-up date"
                    />
                    <Button type="submit" size="sm" className="h-9 text-xs gap-1">
                      <Plus className="w-3.5 h-3.5" /> Add
                    </Button>
                  </div>
                </form>

                {convertedFromLead && (
                  <div className="p-3 rounded-xl bg-[#FAF7FC] border border-[#E4D8F3] text-xs space-y-1">
                    <div className="font-semibold text-[#581C87]">Converted from Lead</div>
                    <p className="text-[11px] text-[#5F5768]">
                      Source: {convertedFromLead.source.replace(/_/g, " ")} • Created{" "}
                      {formatDate(convertedFromLead.created_at)}
                    </p>
                    {convertedFromLead.notes && (
                      <p className="text-[11px] text-[#18121F]">{convertedFromLead.notes}</p>
                    )}
                  </div>
                )}

                <div className="space-y-2">
                  {memberFollowups.length === 0 ? (
                    <p className="text-xs text-[#5F5768] text-center py-3">
                      No follow-ups scheduled yet.
                    </p>
                  ) : (
                    memberFollowups.map((fup) => (
                      <div
                        key={fup.id}
                        className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                          fup.status === "completed"
                            ? "border-[#EAE5EF] bg-[#FAFAFC] opacity-75"
                            : "border-purple-200 bg-white"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p
                            className={`text-[#18121F] ${
                              fup.status === "completed" ? "line-through text-[#5F5768]" : ""
                            }`}
                          >
                            {fup.note}
                          </p>
                          <Badge
                            variant={fup.status === "completed" ? "success" : "warning"}
                            className="text-[10px] shrink-0 capitalize"
                          >
                            {fup.status}
                          </Badge>
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-[#5F5768]">
                          <span>
                            {fup.followup_date
                              ? `Due: ${formatDate(fup.followup_date)}`
                              : `Added: ${formatDate(fup.created_at)}`}
                          </span>
                          <button
                            type="button"
                            onClick={async () => {
                              setOperationError("");
                              try {
                                await toggleMemberFollowupStatus(fup.id);
                              } catch (error) {
                                setOperationError(
                                  error instanceof Error ? error.message : "Could not update follow-up."
                                );
                              }
                            }}
                            className="font-semibold text-[#581C87] hover:underline cursor-pointer"
                          >
                            {fup.status === "completed" ? "Reopen" : "Mark Done"}
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Activity Timeline */}
            <Card className="lg:col-span-2 border-[#EAE5EF]">
              <CardHeader className="p-5 pb-3">
                <CardTitle className="text-base font-bold text-[#18121F] flex items-center gap-2">
                  <FileText className="w-4 h-4 text-[#581C87]" />
                  Member Activity Timeline
                </CardTitle>
                <CardDescription className="text-xs text-[#5F5768]">
                  Chronological log of creation, profile edits, renewals, payments, attendance, and follow-ups.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-5 pt-2">
                {unifiedActivities.length === 0 ? (
                  <p className="text-xs text-[#5F5768] py-6 text-center">
                    No activity events recorded yet.
                  </p>
                ) : (
                  <div className="relative pl-5 space-y-4 before:absolute before:left-1.5 before:top-2 before:bottom-2 before:w-px before:bg-[#EAE5EF]">
                    {unifiedActivities.map((act) => (
                      <div key={act.id} className="relative">
                        <span
                          className={`absolute -left-[19px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-white ${
                            act.type === "payment"
                              ? "bg-emerald-500"
                              : act.type === "renewal"
                                ? "bg-[#581C87]"
                                : act.type === "attendance"
                                  ? "bg-[#9333EA]"
                                  : act.type === "followup"
                                    ? "bg-amber-500"
                                    : "bg-blue-500"
                          }`}
                        />
                        <div className="p-3.5 rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[#18121F]">{act.title}</span>
                            <span className="text-[11px] text-[#5F5768] inline-flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {formatAttendanceDateTime(act.timestamp, businessTimezone)}
                            </span>
                          </div>
                          <p className="text-xs text-[#5F5768]">{act.description}</p>
                          <div className="text-[10px] text-[#5F5768]">By {act.actor}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>

      {/* ================================================================== */}
      {/* MODAL: PAUSE MEMBERSHIP */}
      {/* ================================================================== */}
      <Dialog
        open={pauseDialogOpen}
        onOpenChange={(open) => {
          if (!pauseBusy) setPauseDialogOpen(open);
        }}
      >
        <DialogHeader>
          <DialogTitle>Pause Membership — {member.full_name}</DialogTitle>
          <DialogDescription>
            The expected resume date is informational only and does not resume the membership. The expiry date is extended by actual paused days after manual resume.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handlePauseSubmit} className="space-y-4">
          {currentMship && (
          <div className="grid grid-cols-1 gap-2 rounded-xl border border-[#EAE5EF] bg-[#FCFAFD] p-3 text-xs sm:grid-cols-2">
            <div>
              <span className="text-[#5F5768]">Member name:</span>{" "}
              <strong className="text-[#342A3E]">{member.full_name}</strong>
            </div>
            <div>
              <span className="text-[#5F5768]">Member ID:</span>{" "}
              <strong className="text-[#342A3E]">{member.member_code}</strong>
            </div>
            <div>
              <span className="text-[#5F5768]">Current plan:</span>{" "}
              <strong className="text-[#342A3E]">
                {getMembershipDisplayName(currentMship, businessPlans)}
              </strong>
            </div>
            <div>
              <span className="text-[#5F5768]">Current status:</span>{" "}
              <strong className="text-[#342A3E]">{currentMship.status}</strong>
            </div>
            <div>
              <span className="text-[#5F5768]">Original start:</span>{" "}
              <strong className="text-[#342A3E]">{formatDate(currentMship.start_date)}</strong>
            </div>
            <div>
              <span className="text-[#5F5768]">Pause start:</span>{" "}
              <strong className="text-[#342A3E]">{formatDate(todayLocalDate)}</strong>
            </div>
            <div>
              <span className="text-[#5F5768]">Original expiry:</span>{" "}
              <strong className="text-[#342A3E]">{formatDate(currentMship.end_date)}</strong>
            </div>
            {pauseExpectedResumeDate.length === 10 && (
              <div className="sm:col-span-2">
                <span className="text-[#5F5768]">Revised expected expiry:</span>{" "}
                <strong className="text-[#342A3E]">
                  {formatDate(addIsoDateDays(
                    currentMship.end_date,
                    differenceInIsoDays(todayLocalDate, pauseExpectedResumeDate)
                  ))}
                </strong>
              </div>
            )}
          </div>
          )}
          <div className="space-y-1">
            <label htmlFor="pause-expected-resume" className="text-xs font-semibold text-[#18121F]">
              Expected Resume Date (optional)
            </label>
            <Input
              id="pause-expected-resume"
              type="date"
              min={addIsoDateDays(todayLocalDate, 1)}
              max={addIsoDateDays(todayLocalDate, effectiveMaxPauseDays)}
              value={pauseExpectedResumeDate}
              onChange={(event) => setPauseExpectedResumeDate(event.target.value)}
            />
            <p className="text-[11px] text-[#5F5768]">
              Maximum {effectiveMaxPauseDays} days per pause.
            </p>
          </div>
          <div className="space-y-1">
            <label htmlFor="pause-reason" className="text-xs font-semibold text-[#18121F]">
              Reason {pauseSettings?.reason_required ? "*" : "(optional)"}
            </label>
            <textarea
              id="pause-reason"
              rows={3}
              maxLength={1000}
              required={pauseSettings?.reason_required === true}
              value={pauseReason}
              onChange={(event) => setPauseReason(event.target.value)}
              className="w-full rounded-lg border border-[#EAE5EF] bg-white p-2.5 text-xs text-[#18121F] focus:outline-none focus:ring-2 focus:ring-[#A855F7]/40"
              placeholder="Add a short reason for the pause"
            />
          </div>
          {pauseError && (
            <p role="alert" className="text-xs text-rose-700">
              {pauseError}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={pauseBusy}
              onClick={() => setPauseDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={pauseBusy}>
              {pauseBusy ? "Saving..." : "Pause Membership"}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* ================================================================== */}
      {/* MODAL: RESUME MEMBERSHIP */}
      {/* ================================================================== */}
      <Dialog
        open={resumeDialogOpen}
        onOpenChange={(open) => {
          if (!pauseBusy) setResumeDialogOpen(open);
        }}
      >
        <DialogHeader>
          <DialogTitle>Resume Membership — {member.full_name}</DialogTitle>
          <DialogDescription>
            Confirm the actual resume date and expiry adjustment. The expected resume date does not control this action.
          </DialogDescription>
        </DialogHeader>
        {activeMembershipPause && currentMship && (
          <div className="grid grid-cols-1 gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs sm:grid-cols-2">
            <div><span className="text-emerald-800">Member:</span> <strong>{member.full_name}</strong></div>
            <div><span className="text-emerald-800">Original expiry:</span> <strong>{formatDate(activeMembershipPause.original_end_date)}</strong></div>
            <div><span className="text-emerald-800">Pause start:</span> <strong>{formatDate(activeMembershipPause.pause_start_date)}</strong></div>
            <div><span className="text-emerald-800">Expected resume:</span> <strong>{activeMembershipPause.expected_resume_date ? formatDate(activeMembershipPause.expected_resume_date) : "Not set"}</strong></div>
            <div><span className="text-emerald-800">Actual resume:</span> <strong>{formatDate(todayLocalDate)}</strong></div>
            <div><span className="text-emerald-800">Actual pause days:</span> <strong>{Math.max(0, differenceInIsoDays(activeMembershipPause.pause_start_date, todayLocalDate))}</strong></div>
            <div className="sm:col-span-2"><span className="text-emerald-800">New expiry:</span> <strong>{formatDate(addIsoDateDays(activeMembershipPause.original_end_date, Math.max(0, differenceInIsoDays(activeMembershipPause.pause_start_date, todayLocalDate))))}</strong></div>
          </div>
        )}
        {pauseError && (
          <p role="alert" className="text-xs text-rose-700">
            {pauseError}
          </p>
        )}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={pauseBusy}
            onClick={() => setResumeDialogOpen(false)}
          >
            Cancel
          </Button>
          <Button type="button" disabled={pauseBusy} onClick={handleResumeSubmit}>
            {pauseBusy ? "Saving..." : "Resume Membership"}
          </Button>
        </DialogFooter>
      </Dialog>

      {/* ================================================================== */}
      {/* MODAL 1: RENEW MEMBERSHIP / CHANGE PLAN */}
      {/* ================================================================== */}
      <Dialog
        open={!!renewModalMode}
        onOpenChange={(open) => !open && setRenewModalMode(null)}
      >
        <DialogHeader>
          <DialogTitle>
            {renewModalMode === "plan_change" ? "Change Membership Plan" : "Renew Membership"} —{" "}
            {member.full_name}
          </DialogTitle>
          <DialogDescription>
            Creates a new membership record while preserving all previous membership and payment history.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleRenewOrChangeSubmit} className="space-y-4">
          {currentMship && (
            <div className="p-3 rounded-xl bg-[#FAF7FC] border border-[#EAE5EF] text-xs space-y-0.5">
              <div className="text-[#5F5768]">Current Plan</div>
              <div className="font-semibold text-[#18121F]">
                {getMembershipDisplayName(currentMship, businessPlans)} (Expires {formatDate(currentMship.end_date)})
              </div>
            </div>
          )}

          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#18121F]">Select Plan *</label>
            <select
              required
              value={renewForm.planId}
              onChange={(e) => {
                const plan = businessPlans.find((p) => p.id === e.target.value);
                setRenewForm({
                  ...renewForm,
                  planId: e.target.value,
                  paidAmount: Math.max(0, (plan?.price || 0) - renewForm.discount),
                });
              }}
              className="w-full h-10 rounded-lg border border-[#EAE5EF] bg-white px-3 text-xs text-[#18121F]"
            >
              {businessPlans
                .filter((p) => p.is_active !== false)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {formatCurrency(p.price, currentBusiness?.currency || "INR")} ({formatPlanDuration(p.duration_days)})
                  </option>
                ))}
            </select>
            {selectedRenewPlan?.description && (
              <div className="mt-2 rounded-lg border border-[#EAE5EF] bg-[#FAF7FC] px-3 py-2 text-xs text-[#5F5768] whitespace-pre-line break-words leading-relaxed">
                {selectedRenewPlan.description}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Discount (₹)</label>
              <Input
                type="number"
                min={0}
                value={renewForm.discount}
                onChange={(e) => {
                  const disc = Math.max(0, Number(e.target.value));
                  const nextFinal = Math.max(0, (selectedRenewPlan?.price || 0) - disc);
                  setRenewForm({
                    ...renewForm,
                    discount: disc,
                    paidAmount: Math.min(renewForm.paidAmount, nextFinal),
                  });
                }}
                className="text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Amount Paid Now *</label>
              <Input
                type="number"
                min={0}
                max={renewFinalAmount}
                required
                value={renewForm.paidAmount}
                onChange={(e) =>
                  setRenewForm({ ...renewForm, paidAmount: Number(e.target.value) })
                }
                className="text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Payment Method</label>
              <select
                value={
                  getEnabledMemberPaymentModes(currentBusiness?.payment_options).some(
                    (m) => m.value === renewForm.paymentMode
                  )
                    ? renewForm.paymentMode
                    : getEnabledMemberPaymentModes(currentBusiness?.payment_options)[0].value
                }
                onChange={(e) =>
                  setRenewForm({ ...renewForm, paymentMode: e.target.value as PaymentMode })
                }
                className="w-full h-11 sm:h-10 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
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
            previousOutstandingBalance={financialTotals.totalPending}
            planPrice={selectedRenewPlan?.price || 0}
            discount={renewForm.discount || 0}
            paidAmount={renewForm.paidAmount || 0}
          />

          <label className="flex items-center gap-2 text-xs text-[#18121F] cursor-pointer">
            <input
              type="checkbox"
              checked={renewForm.extendFromPreviousExpiry}
              onChange={(e) =>
                setRenewForm({ ...renewForm, extendFromPreviousExpiry: e.target.checked })
              }
              className="rounded border-[#EAE5EF] accent-[#581C87]"
            />
            Start immediately after previous expiry date (preserves remaining days)
          </label>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#18121F]">Notes (Optional)</label>
            <Input
              value={renewForm.notes}
              onChange={(e) => setRenewForm({ ...renewForm, notes: e.target.value })}
              placeholder="e.g. Festival discount applied"
              className="text-xs"
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRenewModalMode(null)}>
              Cancel
            </Button>
            <Button type="submit">
              {renewModalMode === "plan_change" ? "Confirm Plan Change" : "Confirm Renewal"}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* ================================================================== */}
      {/* MODAL 3: VIEW MEMBERSHIP TERM DETAIL */}
      {/* ================================================================== */}
      <Dialog
        open={!!viewMembershipDetail}
        onOpenChange={(open) => !open && setViewMembershipDetail(null)}
      >
        <DialogHeader>
          <DialogTitle>Membership Term Details</DialogTitle>
          <DialogDescription>{viewMembershipDetail?.plan_name}</DialogDescription>
        </DialogHeader>

        {viewMembershipDetail && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-[#FAFAFC] border border-[#EAE5EF]">
              <div>
                <span className="text-[#5F5768] block">Start Date</span>
                <span className="font-semibold text-[#18121F]">
                  {formatDate(viewMembershipDetail.start_date)}
                </span>
              </div>
              <div>
                <span className="text-[#5F5768] block">Expiry Date</span>
                <span className="font-semibold text-[#18121F]">
                  {formatDate(viewMembershipDetail.end_date)}
                </span>
              </div>
              <div>
                <span className="text-[#5F5768] block">Original Plan Price</span>
                <span className="font-semibold text-[#18121F]">
                  {formatCurrency(viewMembershipDetail.plan_fee)}
                </span>
              </div>
              <div>
                <span className="text-[#5F5768] block">Discount</span>
                <span className="font-semibold text-[#18121F]">
                  {formatCurrency(viewMembershipDetail.discount)}
                </span>
              </div>
              <div>
                <span className="text-[#5F5768] block">Actual Charged</span>
                <span className="font-bold text-[#18121F]">
                  {formatCurrency(viewMembershipDetail.final_amount)}
                </span>
              </div>
              <div>
                <span className="text-[#5F5768] block">Pending Balance</span>
                <span className="font-bold text-rose-700">
                  {formatCurrency(viewMembershipDetail.balance_amount)}
                </span>
              </div>
            </div>

            <div>
              <h4 className="font-semibold text-[#18121F] mb-2">Payments for This Term</h4>
              {memberPayments.filter((p) => p.membership_id === viewMembershipDetail.id).length ===
              0 ? (
                <p className="text-[#5F5768] bg-[#FAFAFC] p-3 rounded-lg border border-[#EAE5EF]">
                  No payments linked to this term.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {memberPayments
                    .filter((p) => p.membership_id === viewMembershipDetail.id)
                    .map((p) => (
                      <div
                        key={p.id}
                        className="p-2.5 rounded-lg border border-[#EAE5EF] flex items-center justify-between"
                      >
                        <div>
                          <span className="font-semibold text-[#18121F]">
                            {formatCurrency(p.amount)} ({p.payment_mode.toUpperCase()})
                          </span>
                          <div className="text-[11px] text-[#5F5768]">
                            {formatDate(p.paid_at)} • {p.transaction_ref || "—"}
                          </div>
                        </div>
                        <Badge variant="success" className="text-[10px] capitalize">
                          {p.status}
                        </Badge>
                      </div>
                    ))}
                </div>
              )}
            </div>

            <DialogFooter>
              {viewMembershipDetail.balance_amount > 0 && (
                <Button
                  size="sm"
                  onClick={() => {
                    const target = viewMembershipDetail;
                    setViewMembershipDetail(null);
                    openRecordPaymentModal(target);
                  }}
                >
                  Collect Balance
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => setViewMembershipDetail(null)}>
                Close
              </Button>
            </DialogFooter>
          </div>
        )}
      </Dialog>

      {/* ================================================================== */}
      {/* MODAL 4: RECORD NEW PAYMENT */}
      {/* ================================================================== */}
      <Dialog open={recordPaymentOpen} onOpenChange={setRecordPaymentOpen}>
        <DialogHeader>
          <DialogTitle>Record Payment — {member.full_name}</DialogTitle>
          <DialogDescription>
            Record a full or partial payment against a membership term.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleRecordPaymentSubmit} className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#18121F]">Membership Term *</label>
            <select
              required
              value={paymentForm.membershipId}
              onChange={(e) => {
                const ms = memberMemberships.find((item) => item.id === e.target.value);
                setPaymentForm({
                  ...paymentForm,
                  membershipId: e.target.value,
                  amount: ms?.balance_amount || 0,
                });
              }}
              className="w-full h-11 sm:h-10 rounded-lg border border-[#EAE5EF] bg-white px-3 text-xs text-[#18121F]"
            >
              {memberMemberships.map((ms) => (
                <option key={ms.id} value={ms.id}>
                  {ms.plan_name} ({formatDate(ms.start_date)} – {formatDate(ms.end_date)}) • Due:{" "}
                  {formatCurrency(ms.balance_amount)}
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
                max={
                  memberMemberships.find((item) => item.id === paymentForm.membershipId)
                    ?.balance_amount || undefined
                }
                required
                value={paymentForm.amount}
                onChange={(e) =>
                  setPaymentForm({ ...paymentForm, amount: Number(e.target.value) })
                }
                className="text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Payment Method</label>
              <select
                value={
                  getEnabledMemberPaymentModes(currentBusiness?.payment_options).some(
                    (m) => m.value === paymentForm.paymentMode
                  )
                    ? paymentForm.paymentMode
                    : getEnabledMemberPaymentModes(currentBusiness?.payment_options)[0].value
                }
                onChange={(e) =>
                  setPaymentForm({ ...paymentForm, paymentMode: e.target.value as PaymentMode })
                }
                className="w-full h-11 sm:h-10 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
              >
                {getEnabledMemberPaymentModes(currentBusiness?.payment_options).map((mode) => (
                  <option key={mode.value} value={mode.value}>
                    {mode.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">
                Transaction / Reference ID
              </label>
              <Input
                value={paymentForm.transactionRef}
                onChange={(e) =>
                  setPaymentForm({ ...paymentForm, transactionRef: e.target.value })
                }
                placeholder="Optional UTR / Receipt No."
                className="text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Notes</label>
              <Input
                value={paymentForm.notes}
                onChange={(e) => setPaymentForm({ ...paymentForm, notes: e.target.value })}
                placeholder="e.g. Second installment"
                className="text-xs"
              />
            </div>
          </div>

          {paymentForm.paymentMode === "upi" && currentBusiness?.upi_id && paymentForm.amount > 0 && (
            <div className="p-3 rounded-xl bg-[#FAF7FC] border border-[#EAE5EF] flex items-center justify-between gap-3">
              <div className="text-xs">
                <div className="font-semibold text-[#581C87]">Static Business UPI QR</div>
                <div className="text-[11px] text-[#5F5768]">
                  VPA: <span className="font-mono">{currentBusiness.upi_id}</span>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setPaymentForm((prev) => ({ ...prev, showQr: !prev.showQr }))}
                className="text-xs"
              >
                {paymentForm.showQr ? "Hide QR" : "Show UPI QR"}
              </Button>
            </div>
          )}

          {paymentForm.showQr && currentBusiness?.upi_id && paymentForm.amount > 0 && (
            <div className="flex flex-col items-center p-4 rounded-xl border border-[#EAE5EF] bg-white">
              {currentBusiness.upi_qr_url ? <img src={currentBusiness.upi_qr_url} alt="Business UPI QR" className="h-40 w-40 rounded-xl border border-[#EAE5EF] object-contain p-2" /> : <p className="text-center text-xs text-[#5F5768]">No static QR uploaded. Share the UPI ID and verify the payment manually.</p>}
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRecordPaymentOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Payment</Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* ================================================================== */}
      {/* MODAL 5: VIEW PAYMENT RECEIPT */}
      {/* ================================================================== */}
      <Dialog
        open={!!viewReceiptPayment}
        onOpenChange={(open) => !open && setViewReceiptPayment(null)}
      >
        <DialogHeader>
          <DialogTitle>Payment Receipt</DialogTitle>
          <DialogDescription>
            {currentBusiness?.name || "MemSubs"} • Ref: {viewReceiptPayment?.transaction_ref || "—"}
          </DialogDescription>
        </DialogHeader>

        {viewReceiptPayment && (
          <div className="space-y-4 text-xs">
            <div className="p-4 rounded-xl bg-[#FAF7FC] border border-[#E4D8F3] space-y-2.5">
              <div className="flex justify-between">
                <span className="text-[#5F5768]">Member</span>
                <span className="font-semibold text-[#18121F]">
                  {member.full_name} ({member.member_code})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5F5768]">Plan</span>
                <span className="font-semibold text-[#18121F]">
                  {viewReceiptPayment.plan_name || "Membership"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5F5768]">Date</span>
                <span className="font-medium text-[#18121F]">
                  {formatAttendanceDateTime(viewReceiptPayment.paid_at, businessTimezone)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5F5768]">Method</span>
                <span className="uppercase font-semibold text-[#18121F]">
                  {viewReceiptPayment.payment_mode}
                </span>
              </div>
              <div className="flex justify-between pt-2 border-t border-[#E4D8F3] text-sm">
                <span className="font-semibold text-[#18121F]">Amount Paid</span>
                <span className="font-bold text-emerald-700">
                  {formatCurrency(viewReceiptPayment.amount)}
                </span>
              </div>
              {viewReceiptPayment.notes && (
                <div className="pt-2 border-t border-[#E4D8F3] text-[#5F5768]">
                  Note: {viewReceiptPayment.notes}
                </div>
              )}
            </div>

            <DialogFooter>
              <Button variant="outline" size="sm" onClick={() => setViewReceiptPayment(null)}>
                Close
              </Button>
            </DialogFooter>
          </div>
        )}
      </Dialog>

      {/* ================================================================== */}
      {/* MODAL 6: MEMBER PHOTO PREVIEW LIGHTBOX */}
      {/* ================================================================== */}
      <MemberPhotoPreviewModal
        open={photoPreviewOpen}
        onClose={() => setPhotoPreviewOpen(false)}
        photoUrl={memberPhotoSrc}
        memberName={member.full_name}
        memberCode={member.member_code}
        memberStatus={member.status}
      />

      {/* ================================================================== */}
      {/* MODAL 7: ARCHIVE / RESTORE MEMBER CONFIRMATION */}
      {/* ================================================================== */}
      <Dialog
        open={lifecycleConfirmOpen}
        onOpenChange={(open) => {
          setLifecycleConfirmOpen(open);
          if (!open) setLifecycleError(null);
        }}
      >
        <DialogHeader>
          <DialogTitle>
            {member.lifecycle_status === "archived" ? "Restore Member" : "Archive Member"} —{" "}
            {member.full_name}
          </DialogTitle>
          <DialogDescription>
            {member.lifecycle_status === "archived"
              ? "Restoring brings this member back into your active directory with their existing membership dates, payment ledger, and attendance history intact."
              : "Archiving removes this member from your daily active directory while preserving all memberships, payments, and attendance history."}
          </DialogDescription>
        </DialogHeader>

        {lifecycleError && (
          <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800">
            {lifecycleError}
          </p>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={lifecycleBusy}
            onClick={() => setLifecycleConfirmOpen(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={lifecycleBusy}
            onClick={async () => {
              setLifecycleBusy(true);
              setLifecycleError(null);
              try {
                if (member.lifecycle_status === "archived") {
                  await restoreMember(member.id);
                  setLifecycleConfirmOpen(false);
                } else {
                  await archiveMember(member.id);
                  setLifecycleConfirmOpen(false);
                  router.push("/business/members");
                }
              } catch (err) {
                setLifecycleError(
                  err instanceof Error ? err.message : "Could not update member status."
                );
              } finally {
                setLifecycleBusy(false);
              }
            }}
          >
            {lifecycleBusy
              ? "Saving..."
              : member.lifecycle_status === "archived"
                ? "Confirm Restore"
                : "Confirm Archive"}
          </Button>
        </DialogFooter>
      </Dialog>
    </div>
  );
}
