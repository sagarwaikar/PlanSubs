"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { formatCurrency, formatDate } from "@/lib/utils";
import { sanitizePublicEmail } from "@/lib/auth-username";
import { BusinessBrandMark } from "@/components/layout/business-brand-mark";
import { QRCodeCanvas } from "@/components/ui/qr-code";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import {
  ArrowLeft,
  Building2,
  CalendarClock,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Globe,
  KeyRound,
  Loader2,
  Phone,
  Mail,
  QrCode,
  RefreshCw,
  Shield,
  Sliders,
  User,
  Ban,
  Check,
  Receipt,
  Clock,
  AlertTriangle,
  Edit3,
} from "lucide-react";
import type {
  ActivityLog,
  BusinessCategory,
  MemberCapacitySummary,
  SaaSPayment,
  SaaSPlan,
  SaaSSubscription,
} from "@/types";
import { normalizeBusinessPaymentOptions, type BusinessPaymentOptions } from "@/lib/payment-options";
import { BusinessMemberErasurePanel } from "@/components/super-admin/business-member-erasure-panel";

interface AdminBusinessRecord {
  id: string;
  business_code: string;
  name: string;
  owner_name: string;
  category: BusinessCategory;
  phone: string;
  email: string;
  address: string;
  logo_url: string;
  upi_id: string;
  upi_name: string;
  currency: string;
  timezone: string;
  account_status: "active" | "suspended";
  status: "active" | "trial" | "past_due" | "suspended";
  subscription_plan: string;
  subscription_start_date: string;
  subscription_end_date: string;
  subscription_status: string;
  attendance_enabled: boolean;
  qr_attendance_enabled: boolean;
  manual_attendance_enabled: boolean;
  membership_pause_enabled: boolean;
  grace_period_enabled: boolean;
  leads_management_enabled: boolean;
  public_enquiry_feature_enabled?: boolean;
  public_website_enabled?: boolean;
  public_username?: string | null;
  public_website_published?: boolean;
  public_page_mode?: "enquiry_only" | "full_website";
  public_enquiry_slug?: string | null;
  payment_options?: BusinessPaymentOptions;
  grace_period_enabled_at: string | null;
  grace_period_days: number;
  attendance_qr_token: string;
  attendance_records_count?: number;
  member_count?: number | null;
  member_limit?: number | null;
  member_limit_override?: number | null;
  member_usage_percent?: number | null;
  member_capacity_remaining?: number | null;
  member_capacity_status?: MemberCapacitySummary["status"];
  member_capacity?: MemberCapacitySummary;
  last_attendance_at?: string | null;
  created_at: string;
  business_admin: {
    user_id?: string;
    email: string;
    full_name: string;
    phone: string;
    username: string;
    last_login_at?: string | null;
  };
}

interface BusinessDetailsPayload {
  business: AdminBusinessRecord;
  subscriptions: SaaSSubscription[];
  payments: SaaSPayment[];
  logs: ActivityLog[];
}

function FeatureToggle({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      disabled={disabled}
      onClick={onChange}
      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9333EA] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${
        checked ? "bg-[#581C87]" : "bg-[#D8D1DE]"
      }`}
    >
      <span
        className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
          checked ? "translate-x-6" : "translate-x-1"
        }`}
      />
    </button>
  );
}

function addDays(dateStr: string, days: number): string {
  const base = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) {
    return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
  }
  base.setUTCDate(base.getUTCDate() + Math.max(1, days));
  return base.toISOString().slice(0, 10);
}

export function BusinessDetailsView({ businessId }: { businessId: string }) {
  const [data, setData] = useState<BusinessDetailsPayload | null>(null);
  const [plans, setPlans] = useState<SaaSPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState("overview");
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );
  const [copiedQr, setCopiedQr] = useState(false);

  // Editable Business & Owner form
  const [editForm, setEditForm] = useState({
    name: "",
    ownerName: "",
    category: "gym" as BusinessCategory,
    phone: "",
    email: "",
    address: "",
    upiId: "",
    upiName: "",
  });
  const [savingInfo, setSavingInfo] = useState(false);
  const [featureBusy, setFeatureBusy] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);

  // Public Website & Super Admin-controlled Public Username state
  const [publicUsernameDraft, setPublicUsernameDraft] = useState("");
  const [checkingPublicUsername, setCheckingPublicUsername] = useState(false);
  const [publicUsernameStatus, setPublicUsernameStatus] = useState<{
    checked: boolean;
    available: boolean;
    message: string;
  } | null>(null);
  const [copiedPublicUrl, setCopiedPublicUrl] = useState(false);

  // Modals
  const [resetPwOpen, setResetPwOpen] = useState(false);
  const [pwForm, setPwForm] = useState({ newPassword: "", confirmPassword: "" });
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [copiedUsername, setCopiedUsername] = useState(false);

  const [renewOpen, setRenewOpen] = useState(false);
  const [renewMode, setRenewMode] = useState<"renewal" | "plan_change">("renewal");
  const [renewBusy, setRenewBusy] = useState(false);
  const [renewForm, setRenewForm] = useState<{
    planName: string;
    startDate: string;
    expiryDate: string;
    amount: number;
    paymentMethod: SaaSPayment["payment_method"];
    referenceNo: string;
    recordPayment: boolean;
    notes: string;
  }>({
    planName: "Growth",
    startDate: new Date().toISOString().slice(0, 10),
    expiryDate: addDays(new Date().toISOString().slice(0, 10), 30),
    amount: 1999,
    paymentMethod: "upi",
    referenceNo: "",
    recordPayment: true,
    notes: "",
  });

  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [paymentForm, setPaymentForm] = useState<{
    amount: number;
    paymentMethod: SaaSPayment["payment_method"];
    status: SaaSPayment["status"];
    referenceNo: string;
    paidAt: string;
    notes: string;
  }>({
    amount: 1999,
    paymentMethod: "upi",
    status: "completed",
    referenceNo: "",
    paidAt: new Date().toISOString().slice(0, 10),
    notes: "",
  });
  const [receiptPayment, setReceiptPayment] = useState<SaaSPayment | null>(null);

  const loadDetails = useCallback(async () => {
    setError(null);
    try {
      const [detailRes, plansRes] = await Promise.all([
        fetch(`/api/admin/businesses/${encodeURIComponent(businessId)}`, { cache: "no-store" }),
        fetch("/api/admin/saas-plans", { cache: "no-store" }),
      ]);
      if (!detailRes.ok) {
        const errBody = await detailRes.json().catch(() => ({}));
        throw new Error(errBody?.error || "Business not found.");
      }
      const payload: BusinessDetailsPayload = await detailRes.json();
      setData(payload);
      setEditForm({
        name: payload.business.name || "",
        ownerName: payload.business.owner_name || payload.business.business_admin.full_name || "",
        category: payload.business.category || "other",
        phone: payload.business.phone || "",
        email: payload.business.email || "",
        address: payload.business.address || "",
        upiId: payload.business.upi_id || "",
        upiName: payload.business.upi_name || "",
      });
      setPublicUsernameDraft(payload.business.public_username || "");
      setPublicUsernameStatus(null);

      if (plansRes.ok) {
        const planData = await plansRes.json();
        if (Array.isArray(planData?.plans)) {
          setPlans(planData.plans);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load business details.");
    } finally {
      setLoading(false);
    }
  }, [businessId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadDetails();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadDetails]);

  const showNotice = (type: "success" | "error", text: string) => {
    setFeedback({ type, text });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 5000);
  };

  const openRenewModal = (mode: "renewal" | "plan_change") => {
    if (!data) return;
    const today = new Date().toISOString().slice(0, 10);
    const currentEnd = data.business.subscription_end_date;
    const start =
      mode === "renewal" && currentEnd && currentEnd > today ? currentEnd : today;
    const matchedPlan =
      plans.find((p) => p.name.toLowerCase() === data.business.subscription_plan.toLowerCase()) ||
      plans[0];
    const duration = matchedPlan?.duration_days || 30;
    setRenewMode(mode);
    setRenewForm({
      planName: matchedPlan?.name || data.business.subscription_plan || "Starter",
      startDate: start,
      expiryDate: addDays(start, duration),
      amount: matchedPlan?.price || 999,
      paymentMethod: "upi",
      referenceNo: "",
      recordPayment: true,
      notes: "",
    });
    setRenewOpen(true);
  };

  const handleSaveBusinessInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingInfo(true);
    try {
      const res = await fetch(`/api/admin/businesses/${encodeURIComponent(businessId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editForm),
      });
      const body = await res.json();
      if (!res.ok) {
        showNotice("error", body?.error || "Could not save business information.");
        return;
      }
      window.dispatchEvent(new Event("memsubs:admin-updated"));
      await loadDetails();
      showNotice("success", "Business and owner information updated.");
    } catch {
      showNotice("error", "Network error while saving changes.");
    } finally {
      setSavingInfo(false);
    }
  };

  const handleToggleAccountStatus = async () => {
    if (!data) return;
    const nextStatus = data.business.account_status === "suspended" ? "active" : "suspended";
    setStatusBusy(true);
    try {
      const res = await fetch(`/api/admin/businesses/${encodeURIComponent(businessId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountStatus: nextStatus }),
      });
      const body = await res.json();
      if (!res.ok) {
        showNotice("error", body?.error || "Could not update account status.");
        return;
      }
      window.dispatchEvent(new Event("memsubs:admin-updated"));
      await loadDetails();
      showNotice(
        "success",
        nextStatus === "suspended"
          ? "Business account suspended. Business Admin login is now blocked."
          : "Business account reactivated."
      );
    } catch {
      showNotice("error", "Network error updating account status.");
    } finally {
      setStatusBusy(false);
    }
  };

  const handleFeatureUpdate = async (patch: Record<string, unknown>, successText: string) => {
    setFeatureBusy(true);
    try {
      const res = await fetch(`/api/admin/businesses/${encodeURIComponent(businessId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const body = await res.json();
      if (!res.ok) {
        showNotice("error", body?.error || "Could not update feature access.");
        return;
      }
      window.dispatchEvent(new Event("memsubs:admin-updated"));
      await loadDetails();
      showNotice("success", successText);
    } catch {
      showNotice("error", "Network error while updating feature access.");
    } finally {
      setFeatureBusy(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    if (pwForm.newPassword.length < 8) {
      setPwError("New password must be at least 8 characters.");
      return;
    }
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      setPwError("Passwords do not match.");
      return;
    }

    setPwBusy(true);
    try {
      const res = await fetch(
        `/api/admin/businesses/${encodeURIComponent(businessId)}/reset-password`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            password: pwForm.newPassword,
            passwordConfirm: pwForm.confirmPassword,
          }),
        }
      );
      const body = await res.json();
      if (!res.ok) {
        setPwError(body?.error || "Could not reset password.");
        return;
      }
      setPwForm({ newPassword: "", confirmPassword: "" });
      setResetPwOpen(false);
      await loadDetails();
      showNotice("success", "Business Admin password has been reset.");
    } catch {
      setPwError("Network error while resetting password.");
    } finally {
      setPwBusy(false);
    }
  };

  const handleProcessRenewal = async (e: React.FormEvent) => {
    e.preventDefault();
    setRenewBusy(true);
    try {
      const res = await fetch("/api/admin/renewals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId,
          planName: renewForm.planName,
          startDate: renewForm.startDate,
          expiryDate: renewForm.expiryDate,
          amount: Number(renewForm.amount),
          paymentMethod: renewForm.paymentMethod,
          referenceNo: renewForm.referenceNo,
          recordPayment: renewForm.recordPayment,
          actionType: renewMode,
          notes: renewForm.notes,
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        showNotice("error", body?.error || "Could not process renewal.");
        return;
      }
      window.dispatchEvent(new Event("memsubs:admin-updated"));
      setRenewOpen(false);
      await loadDetails();
      showNotice(
        "success",
        renewMode === "plan_change"
          ? `Plan changed to ${renewForm.planName}. Previous subscription preserved in history.`
          : "Subscription renewed. Previous cycle preserved in history."
      );
    } catch {
      showNotice("error", "Network error while processing renewal.");
    } finally {
      setRenewBusy(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setPaymentBusy(true);
    try {
      const res = await fetch("/api/admin/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId,
          amount: Number(paymentForm.amount),
          paymentMethod: paymentForm.paymentMethod,
          status: paymentForm.status,
          referenceNo: paymentForm.referenceNo,
          paidAt: paymentForm.paidAt ? `${paymentForm.paidAt}T12:00:00Z` : undefined,
          notes: paymentForm.notes,
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        showNotice("error", body?.error || "Could not record payment.");
        return;
      }
      window.dispatchEvent(new Event("memsubs:admin-updated"));
      setPaymentOpen(false);
      setPaymentForm((prev) => ({ ...prev, referenceNo: "", notes: "" }));
      await loadDetails();
      showNotice("success", "SaaS payment recorded successfully.");
    } catch {
      showNotice("error", "Network error recording payment.");
    } finally {
      setPaymentBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-36 rounded-2xl bg-white border border-[#EAE5EF] animate-pulse" />
        <div className="h-72 rounded-2xl bg-white border border-[#EAE5EF] animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <Card className="border-[#EAE5EF] bg-white">
        <CardContent className="p-8 text-center space-y-3">
          <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto" />
          <div className="text-base font-semibold text-[#18121F]">
            {error || "Business not found"}
          </div>
          <Link href="/super-admin/businesses">
            <Button variant="outline" size="sm">
              <ArrowLeft className="w-4 h-4 mr-1.5" /> Back to Businesses
            </Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  const { business, subscriptions, payments, logs } = data;
  const isSuspended = business.account_status === "suspended";
  const todayStr = new Date().toISOString().slice(0, 10);
  const isExpired = Boolean(business.subscription_end_date && business.subscription_end_date < todayStr);
  const totalPaid = payments
    .filter((p) => p.status === "completed")
    .reduce((sum, p) => sum + p.amount, 0);
  const pendingAmount = payments
    .filter((p) => p.status === "pending")
    .reduce((sum, p) => sum + p.amount, 0);

  const appOrigin =
    typeof window !== "undefined" ? window.location.origin : "https://memsubs.plansubs.com";
  const qrCheckInUrl = business.attendance_qr_token
    ? `${appOrigin}/a/${business.attendance_qr_token}`
    : "";

  return (
    <div className="space-y-6">
      {/* Breadcrumb */}
      <div className="flex items-center justify-between gap-3">
        <Link
          href="/super-admin/businesses"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5F5768] hover:text-[#581C87] transition"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Businesses
        </Link>
        <span className="text-xs font-mono text-[#5F5768]">{business.business_code}</span>
      </div>

      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-center gap-2 ${
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-700"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Header Card */}
      <Card className="border-[#EAE5EF] bg-white">
        <CardContent className="p-5 sm:p-6">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="flex items-start sm:items-center gap-4 min-w-0">
              <BusinessBrandMark
                name={business.name}
                logoUrl={business.logo_url}
                size="lg"
              />
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#18121F] truncate">
                    {business.name}
                  </h1>
                  <Badge
                    variant={isSuspended ? "destructive" : isExpired ? "warning" : "success"}
                    className="text-[10px] uppercase"
                  >
                    {isSuspended ? "Suspended" : isExpired ? "Expired" : "Active"}
                  </Badge>
                  <Badge className="text-[10px] bg-[#F3EFF7] text-[#581C87] border border-[#E5DAF1]">
                    {business.subscription_plan}
                  </Badge>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#5F5768]">
                  <span className="inline-flex items-center gap-1">
                    <User className="w-3.5 h-3.5 text-[#9333EA]" />
                    {business.owner_name || business.business_admin.full_name}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Phone className="w-3.5 h-3.5 text-[#9333EA]" />
                    {business.phone}
                  </span>
                  {business.email && (
                    <span className="inline-flex items-center gap-1">
                      <Mail className="w-3.5 h-3.5 text-[#9333EA]" />
                      {business.email}
                    </span>
                  )}
                  {business.business_admin.username && (
                    <span className="font-mono text-[11px] bg-[#FAFAFC] border border-[#EAE5EF] px-2 py-0.5 rounded">
                      @{business.business_admin.username}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Link href={`/super-admin/businesses/${businessId}/edit`}>
                <Button
                  size="sm"
                  variant="outline"
                  className="text-xs gap-1.5 border-[#EAE5EF] text-[#581C87] hover:bg-[#F3EFF7]"
                >
                  <Edit3 className="w-3.5 h-3.5" /> Edit Business
                </Button>
              </Link>
              <Button
                size="sm"
                onClick={() => openRenewModal("renewal")}
                className="text-xs gap-1.5 bg-[#581C87] hover:bg-[#3B0764] text-white"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Renew / Change Plan
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setPwError(null);
                  setPwForm({ newPassword: "", confirmPassword: "" });
                  setResetPwOpen(true);
                }}
                className="text-xs gap-1.5 border-[#EAE5EF] text-[#18121F] hover:bg-[#F3EFF7]"
              >
                <KeyRound className="w-3.5 h-3.5 text-[#581C87]" /> Reset Password
              </Button>
              <Button
                size="sm"
                variant={isSuspended ? "default" : "outline"}
                disabled={statusBusy}
                onClick={handleToggleAccountStatus}
                className={`text-xs gap-1.5 ${
                  isSuspended
                    ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                    : "border-rose-200 text-rose-700 hover:bg-rose-50"
                }`}
              >
                {statusBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : isSuspended ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : (
                  <Ban className="w-3.5 h-3.5" />
                )}
                {isSuspended ? "Activate" : "Suspend"}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 6 Grouped Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="flex flex-wrap h-auto gap-1 bg-white border border-[#EAE5EF] p-1.5 rounded-xl">
          <TabsTrigger value="overview" className="text-xs">
            Overview
          </TabsTrigger>
          <TabsTrigger value="info" className="text-xs">
            Business & Owner Info
          </TabsTrigger>
          <TabsTrigger value="subscription" className="text-xs">
            Subscription ({subscriptions.length})
          </TabsTrigger>
          <TabsTrigger value="payments" className="text-xs">
            Payment History ({payments.length})
          </TabsTrigger>
          <TabsTrigger value="account" className="text-xs">
            Account & Activity
          </TabsTrigger>
          <TabsTrigger value="features" className="text-xs">
            Feature Access
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: OVERVIEW */}
        <TabsContent value="overview" className="space-y-5 mt-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
            <Card className="border-[#EAE5EF] bg-white">
              <CardContent className="p-4">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#5F5768]">
                  Current SaaS Plan
                </div>
                <div className="mt-1.5 text-xl font-bold text-[#581C87]">
                  {business.subscription_plan}
                </div>
                <div className="mt-1 text-xs text-[#5F5768] capitalize">
                  Category: {business.category}
                </div>
              </CardContent>
            </Card>

            <Card className="border-[#EAE5EF] bg-white">
              <CardContent className="p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#5F5768]">
                    Member Capacity
                  </div>
                  {business.member_limit_override ? (
                    <Badge variant="secondary" className="text-[10px]">
                      Override
                    </Badge>
                  ) : null}
                </div>
                {(() => {
                  const cap = business.member_capacity;
                  if (!cap || cap.status === "unavailable" || cap.member_count === null) {
                    return (
                      <>
                        <div className="mt-1.5 text-xl font-bold text-[#5F5768]">Unavailable</div>
                        <div className="mt-1 text-xs text-[#5F5768]">
                          Could not confirm member capacity from backend.
                        </div>
                      </>
                    );
                  }
                  if (cap.is_unlimited || cap.member_limit === null) {
                    return (
                      <>
                        <div className="mt-1.5 text-xl font-bold text-[#18121F] tabular-nums">
                          {cap.member_count} / Unlimited
                        </div>
                        <div className="mt-1 text-xs text-[#5F5768]">
                          No member limit configured for this package
                        </div>
                      </>
                    );
                  }
                  const pct = cap.usage_percent ?? 0;
                  const barPct = Math.min(100, Math.max(0, pct));
                  const barColor =
                    cap.status === "exceeded" || cap.status === "limit_reached"
                      ? "bg-rose-600"
                      : cap.status === "upgrade_90" || cap.status === "warning_80"
                        ? "bg-amber-500"
                        : "bg-[#581C87]";
                  const textTone =
                    cap.status === "exceeded" || cap.status === "limit_reached"
                      ? "font-semibold text-rose-600"
                      : cap.status === "upgrade_90" || cap.status === "warning_80"
                        ? "font-semibold text-amber-700"
                        : "text-[#5F5768]";
                  return (
                    <>
                      <div className="mt-1.5 text-xl font-bold text-[#18121F] tabular-nums">
                        {cap.member_count} / {cap.member_limit} Members
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#F3EFF7]">
                        <div
                          className={`h-full rounded-full transition-all ${barColor}`}
                          style={{ width: `${barPct}%` }}
                        />
                      </div>
                      <div className={`mt-1.5 text-xs ${textTone}`}>
                        {pct}% Used ·{" "}
                        {cap.status === "exceeded"
                          ? `${cap.member_count - cap.member_limit} over limit`
                          : `${cap.remaining} Remaining`}
                      </div>
                    </>
                  );
                })()}
              </CardContent>
            </Card>

            <Card className="border-[#EAE5EF] bg-white">
              <CardContent className="p-4">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#5F5768]">
                  License Valid Till
                </div>
                <div className="mt-1.5 text-xl font-bold text-[#18121F]">
                  {business.subscription_end_date
                    ? formatDate(business.subscription_end_date)
                    : "Not set"}
                </div>
                <div className="mt-1 text-xs text-[#5F5768]">
                  Started{" "}
                  {business.subscription_start_date
                    ? formatDate(business.subscription_start_date)
                    : "—"}
                </div>
              </CardContent>
            </Card>

            <Card className="border-[#EAE5EF] bg-white">
              <CardContent className="p-4">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#5F5768]">
                  Total SaaS Fees Paid
                </div>
                <div className="mt-1.5 text-xl font-bold text-emerald-700">
                  {formatCurrency(totalPaid)}
                </div>
                <div className="mt-1 text-xs text-[#5F5768]">
                  {pendingAmount > 0
                    ? `${formatCurrency(pendingAmount)} pending`
                    : `${payments.length} recorded invoice(s)`}
                </div>
              </CardContent>
            </Card>

            <Card className="border-[#EAE5EF] bg-white">
              <CardContent className="p-4">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#5F5768]">
                  Attendance Module
                </div>
                <div className="mt-1.5 text-xl font-bold text-[#18121F]">
                  {business.attendance_records_count ?? 0} check-ins
                </div>
                <div className="mt-1 flex items-center gap-1.5 flex-wrap text-[11px]">
                  {business.attendance_enabled ? (
                    <>
                      {business.manual_attendance_enabled && (
                        <Badge variant="success" className="text-[10px]">
                          Manual
                        </Badge>
                      )}
                      {business.qr_attendance_enabled && (
                        <Badge className="text-[10px] bg-[#F3EFF7] text-[#581C87]">
                          QR Enabled
                        </Badge>
                      )}
                    </>
                  ) : (
                    <Badge variant="secondary" className="text-[10px]">
                      Disabled
                    </Badge>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <Card className="border-[#EAE5EF] bg-white">
              <CardHeader className="p-5 pb-3 flex flex-row items-center justify-between">
                <CardTitle className="text-sm font-semibold text-[#18121F]">
                  Recent SaaS Payments
                </CardTitle>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-xs text-[#581C87]"
                  onClick={() => setActiveTab("payments")}
                >
                  View all
                </Button>
              </CardHeader>
              <CardContent className="p-5 pt-0 space-y-2.5">
                {payments.length === 0 ? (
                  <p className="text-xs text-[#5F5768] py-6 text-center">
                    No SaaS payments recorded for this business yet.
                  </p>
                ) : (
                  payments.slice(0, 4).map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between rounded-lg border border-[#EAE5EF] bg-[#FAFAFC] px-3.5 py-2.5 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-[#18121F]">{p.invoice_number}</div>
                        <div className="text-[11px] text-[#5F5768]">
                          {formatDate(p.paid_at)} • {p.payment_method.toUpperCase()}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="font-bold text-[#581C87]">{formatCurrency(p.amount)}</div>
                        <Badge
                          variant={
                            p.status === "completed"
                              ? "success"
                              : p.status === "pending"
                                ? "warning"
                                : "destructive"
                          }
                          className="text-[10px]"
                        >
                          {p.status}
                        </Badge>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card className="border-[#EAE5EF] bg-white">
              <CardHeader className="p-5 pb-3 flex flex-row items-center justify-between">
                <CardTitle className="text-sm font-semibold text-[#18121F]">
                  Recent Activity
                </CardTitle>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-xs text-[#581C87]"
                  onClick={() => setActiveTab("account")}
                >
                  Full log
                </Button>
              </CardHeader>
              <CardContent className="p-5 pt-0 space-y-2.5">
                {logs.length === 0 ? (
                  <p className="text-xs text-[#5F5768] py-6 text-center">
                    No audit activity recorded yet.
                  </p>
                ) : (
                  logs.slice(0, 4).map((log) => (
                    <div
                      key={log.id}
                      className="rounded-lg border border-[#EAE5EF] bg-[#FAFAFC] px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#18121F]">{log.action}</span>
                        <span className="text-[10px] text-[#5F5768]">
                          {formatDate(log.created_at)}
                        </span>
                      </div>
                      <p className="text-[#5F5768] mt-0.5">{log.description}</p>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>

          <BusinessMemberErasurePanel
            businessId={business.id}
            businessCode={business.business_code}
            businessName={business.name}
            onPurged={loadDetails}
          />
        </TabsContent>

        {/* TAB 2: BUSINESS & OWNER INFO */}
        <TabsContent value="info" className="mt-5">
          <Card className="border-[#EAE5EF] bg-white">
            <CardHeader className="p-5 pb-3">
              <CardTitle className="text-base font-semibold text-[#18121F] flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#581C87]" />
                Business & Owner Information
              </CardTitle>
              <CardDescription className="text-xs text-[#5F5768]">
                Edit tenant business details, contact information, and UPI collection settings.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-5 pt-2">
              <form onSubmit={handleSaveBusinessInfo} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#18121F]">Business Name *</label>
                    <Input
                      required
                      value={editForm.name}
                      onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#18121F]">Business Type</label>
                    <select
                      className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
                      value={editForm.category}
                      onChange={(e) =>
                        setEditForm({ ...editForm, category: e.target.value as BusinessCategory })
                      }
                    >
                      <option value="gym">Gym & Fitness</option>
                      <option value="coaching">Tuition & Coaching</option>
                      <option value="library">Library / Reading Room</option>
                      <option value="yoga">Yoga Studio</option>
                      <option value="dance">Dance & Music</option>
                      <option value="sports">Sports Academy</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#18121F]">Owner Name *</label>
                    <Input
                      required
                      value={editForm.ownerName}
                      onChange={(e) => setEditForm({ ...editForm, ownerName: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#18121F]">Mobile Number *</label>
                    <Input
                      required
                      value={editForm.phone}
                      onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#18121F]">Email (Optional)</label>
                    <Input
                      type="email"
                      value={editForm.email}
                      onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#18121F]">Business Address</label>
                  <Input
                    value={editForm.address}
                    onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#18121F]">Merchant UPI ID</label>
                    <Input
                      value={editForm.upiId}
                      onChange={(e) => setEditForm({ ...editForm, upiId: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#18121F]">UPI Display Name</label>
                    <Input
                      value={editForm.upiName}
                      onChange={(e) => setEditForm({ ...editForm, upiName: e.target.value })}
                    />
                  </div>
                </div>

                <div className="pt-2 flex justify-end">
                  <Button
                    type="submit"
                    disabled={savingInfo}
                    className="bg-[#581C87] hover:bg-[#3B0764] text-white text-xs"
                  >
                    {savingInfo ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Saving...
                      </>
                    ) : (
                      "Save Business Info"
                    )}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 3: SUBSCRIPTION & RENEWAL HISTORY */}
        <TabsContent value="subscription" className="space-y-4 mt-5">
          <Card className="border-[#EAE5EF] bg-white">
            <CardContent className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-[#5F5768]">
                  Active Subscription Details
                </div>
                <div className="mt-1 flex items-center gap-2.5 flex-wrap">
                  <span className="text-lg font-bold text-[#18121F]">
                    {business.subscription_plan} Plan
                  </span>
                  <Badge variant={isExpired ? "destructive" : "success"} className="text-[10px]">
                    {isExpired ? "Expired" : "Active"}
                  </Badge>
                </div>
                <div className="mt-1 text-xs text-[#5F5768]">
                  Period:{" "}
                  <strong className="text-[#18121F]">
                    {business.subscription_start_date
                      ? formatDate(business.subscription_start_date)
                      : "—"}
                  </strong>{" "}
                  to{" "}
                  <strong className="text-[#18121F]">
                    {business.subscription_end_date
                      ? formatDate(business.subscription_end_date)
                      : "—"}
                  </strong>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => openRenewModal("plan_change")}
                  className="text-xs border-[#EAE5EF] text-[#581C87] hover:bg-[#F3EFF7]"
                >
                  Change Plan
                </Button>
                <Button
                  size="sm"
                  onClick={() => openRenewModal("renewal")}
                  className="text-xs bg-[#581C87] hover:bg-[#3B0764] text-white"
                >
                  <CalendarClock className="w-3.5 h-3.5 mr-1.5" /> Renew Subscription
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card className="border-[#EAE5EF] bg-white">
            <CardHeader className="p-5 pb-3">
              <CardTitle className="text-sm font-semibold text-[#18121F]">
                Subscription & Renewal History
              </CardTitle>
              <CardDescription className="text-xs text-[#5F5768]">
                Every renewal and plan change creates a new historical record without overwriting past periods.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow className="bg-[#FAFAFC]">
                    <TableHead className="text-xs">Plan</TableHead>
                    <TableHead className="text-xs">Action</TableHead>
                    <TableHead className="text-xs">Start Date</TableHead>
                    <TableHead className="text-xs">Expiry Date</TableHead>
                    <TableHead className="text-xs">Amount</TableHead>
                    <TableHead className="text-xs">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {subscriptions.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-8 text-xs text-[#5F5768]">
                        No subscription history rows recorded yet.
                      </TableCell>
                    </TableRow>
                  ) : (
                    subscriptions.map((sub) => (
                      <TableRow key={sub.id}>
                        <TableCell className="font-semibold text-xs text-[#18121F]">
                          {sub.plan_name}
                        </TableCell>
                        <TableCell className="text-xs capitalize text-[#5F5768]">
                          {(sub.action_type || "initial").replace("_", " ")}
                        </TableCell>
                        <TableCell className="text-xs text-[#18121F]">
                          {sub.start_date ? formatDate(sub.start_date) : "—"}
                        </TableCell>
                        <TableCell className="text-xs text-[#18121F]">
                          {formatDate(sub.current_period_end)}
                        </TableCell>
                        <TableCell className="text-xs font-semibold text-[#581C87]">
                          {sub.billing_amount ? formatCurrency(sub.billing_amount) : "—"}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              sub.status === "active"
                                ? "success"
                                : sub.status === "renewed"
                                  ? "secondary"
                                  : "warning"
                            }
                            className="text-[10px] capitalize"
                          >
                            {sub.status}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 4: PAYMENT HISTORY */}
        <TabsContent value="payments" className="space-y-4 mt-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[#18121F]">SaaS Payment History</h3>
              <p className="text-xs text-[#5F5768]">
                Platform billing invoices strictly isolated from tenant member payments.
              </p>
            </div>
            <Button
              size="sm"
              onClick={() => setPaymentOpen(true)}
              className="text-xs bg-[#581C87] hover:bg-[#3B0764] text-white gap-1.5"
            >
              <CreditCard className="w-3.5 h-3.5" /> Record SaaS Payment
            </Button>
          </div>

          <Card className="border-[#EAE5EF] bg-white">
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow className="bg-[#FAFAFC]">
                    <TableHead className="text-xs">Invoice</TableHead>
                    <TableHead className="text-xs">Date</TableHead>
                    <TableHead className="text-xs">Method</TableHead>
                    <TableHead className="text-xs">Reference</TableHead>
                    <TableHead className="text-xs">Amount</TableHead>
                    <TableHead className="text-xs">Status</TableHead>
                    <TableHead className="text-xs text-right">Receipt</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {payments.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-8 text-xs text-[#5F5768]">
                        No SaaS payments recorded for this business yet.
                      </TableCell>
                    </TableRow>
                  ) : (
                    payments.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell className="text-xs font-mono font-semibold text-[#18121F]">
                          {p.invoice_number}
                        </TableCell>
                        <TableCell className="text-xs text-[#5F5768]">
                          {formatDate(p.paid_at)}
                        </TableCell>
                        <TableCell className="text-xs uppercase text-[#18121F]">
                          {p.payment_method.replace("_", " ")}
                        </TableCell>
                        <TableCell className="text-xs font-mono text-[#5F5768]">
                          {p.reference_no || "—"}
                        </TableCell>
                        <TableCell className="text-xs font-bold text-[#581C87]">
                          {formatCurrency(p.amount)}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              p.status === "completed"
                                ? "success"
                                : p.status === "pending"
                                  ? "warning"
                                  : "destructive"
                            }
                            className="text-[10px] capitalize"
                          >
                            {p.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-xs h-7 px-2.5"
                            onClick={() => setReceiptPayment(p)}
                          >
                            <Receipt className="w-3 h-3 mr-1" /> Receipt
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 5: ACCOUNT & ACTIVITY */}
        <TabsContent value="account" className="space-y-5 mt-5">
          <Card className="border-[#EAE5EF] bg-white">
            <CardHeader className="p-5 pb-3">
              <CardTitle className="text-sm font-semibold text-[#18121F] flex items-center gap-2">
                <Shield className="w-4 h-4 text-[#581C87]" /> Account Information
              </CardTitle>
              <CardDescription className="text-xs text-[#5F5768]">
                Login credentials, account status, and workspace access controls for {business.name}.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-5 pt-1 grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-[#18121F]">
                    Business Admin Account
                  </div>
                  <Badge
                    variant={isSuspended ? "destructive" : "success"}
                    className="text-[10px] capitalize"
                  >
                    {business.account_status}
                  </Badge>
                </div>

                <div className="space-y-2 text-xs text-[#5F5768]">
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-[#EAE5EF] bg-white px-3 py-2">
                    <div>
                      <div className="text-[10px] font-medium uppercase tracking-wider text-[#9B93A3]">
                        Business Admin Username
                      </div>
                      <div className="font-mono text-sm font-bold text-[#581C87]">
                        {business.business_admin.username || "Not set"}
                      </div>
                    </div>
                    {business.business_admin.username && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          void navigator.clipboard
                            ?.writeText(business.business_admin.username)
                            .then(() => {
                              setCopiedUsername(true);
                              window.setTimeout(() => setCopiedUsername(false), 2000);
                            });
                        }}
                        className="h-7 px-2.5 text-[11px] gap-1 border-[#EAE5EF] text-[#581C87] hover:bg-[#F3EFF7]"
                      >
                        {copiedUsername ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-600" /> Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" /> Copy Username
                          </>
                        )}
                      </Button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-0.5">
                    <div>
                      <span className="block text-[11px] text-[#9B93A3]">Registered Mobile</span>
                      <strong className="font-mono text-[#18121F]">
                        {business.phone || business.business_admin.phone || "Not set"}
                      </strong>
                    </div>
                    <div>
                      <span className="block text-[11px] text-[#9B93A3]">Account Status</span>
                      <strong className="capitalize text-[#18121F]">
                        {business.account_status}
                      </strong>
                    </div>
                    <div>
                      <span className="block text-[11px] text-[#9B93A3]">Last Login</span>
                      <strong className="text-[#18121F]">
                        {business.business_admin.last_login_at
                          ? new Date(business.business_admin.last_login_at).toLocaleString(
                              "en-IN",
                              {
                                dateStyle: "medium",
                                timeStyle: "short",
                              }
                            )
                          : "Never logged in"}
                      </strong>
                    </div>
                    <div>
                      <span className="block text-[11px] text-[#9B93A3]">Onboarded</span>
                      <strong className="text-[#18121F]">{formatDate(business.created_at)}</strong>
                    </div>
                  </div>

                  <div>
                    <span className="text-[#9B93A3]">Contact Email: </span>
                    <strong className="text-[#18121F]">
                      {sanitizePublicEmail(business.email) ||
                        sanitizePublicEmail(business.business_admin.email) ||
                        "Not provided"}
                    </strong>
                  </div>
                </div>

                <div className="pt-1 flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setPwError(null);
                      setResetPwOpen(true);
                    }}
                    className="text-xs gap-1.5 border-[#EAE5EF] text-[#581C87] hover:bg-[#F3EFF7]"
                  >
                    <KeyRound className="w-3.5 h-3.5" /> Reset Password
                  </Button>
                  <span className="text-[11px] text-[#9B93A3]">
                    Passwords are never visible to Super Admin.
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] p-4 space-y-2">
                <div className="text-xs font-semibold text-[#18121F]">Workspace Access Control</div>
                <p className="text-xs text-[#5F5768] leading-relaxed">
                  Suspending a business blocks its Business Admin from accessing the dashboard while
                  safely preserving all members, payments, leads, and attendance history.
                </p>
                <div className="pt-2">
                  <Button
                    size="sm"
                    disabled={statusBusy}
                    onClick={handleToggleAccountStatus}
                    className={`text-xs gap-1.5 ${
                      isSuspended
                        ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                        : "bg-rose-600 hover:bg-rose-700 text-white"
                    }`}
                  >
                    {statusBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : isSuspended ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (
                      <Ban className="w-3.5 h-3.5" />
                    )}
                    {isSuspended ? "Reactivate Business Account" : "Suspend Business Account"}
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="border-[#EAE5EF] bg-white">
            <CardHeader className="p-5 pb-3">
              <CardTitle className="text-sm font-semibold text-[#18121F]">
                Business Activity History
              </CardTitle>
            </CardHeader>
            <CardContent className="p-5 pt-0 space-y-2.5">
              {logs.length === 0 ? (
                <p className="text-xs text-[#5F5768] py-6 text-center">
                  No activity entries recorded for this business yet.
                </p>
              ) : (
                logs.map((log) => (
                  <div
                    key={log.id}
                    className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 rounded-lg border border-[#EAE5EF] bg-[#FAFAFC] px-4 py-3 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-[#18121F]">{log.action}</span>
                      <p className="text-[#5F5768] mt-0.5">{log.description}</p>
                    </div>
                    <div className="text-[11px] text-[#5F5768] whitespace-nowrap flex items-center gap-1.5 shrink-0">
                      <Clock className="w-3 h-3" />
                      {formatDate(log.created_at)} • {log.user_name}
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

        </TabsContent>

        {/* TAB 6: FEATURE ACCESS */}
        <TabsContent value="features" className="space-y-5 mt-5">
          <Card className="border-[#EAE5EF] bg-white">
            <CardHeader className="p-5 pb-3">
              <CardTitle className="text-base font-semibold text-[#18121F] flex items-center gap-2">
                <Sliders className="w-4 h-4 text-[#581C87]" />
                Feature Access
              </CardTitle>
              <CardDescription className="text-xs text-[#5F5768]">
                Manage which optional features are available to this business. Existing records are retained when a feature is disabled.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-5 pt-2 space-y-5">
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-4 rounded-xl bg-[#FAFAFC] p-4">
                  <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#18121F]">
                      Attendance
                  </div>
                  <p className="text-xs text-[#5F5768] mt-0.5">
                      Controls manual and QR check-in access for this business.
                  </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-medium text-[#5F5768]">
                      {business.attendance_enabled ? "Enabled" : "Disabled"}
                    </span>
                    <FeatureToggle
                      label="Attendance"
                      checked={business.attendance_enabled}
                      disabled={featureBusy}
                      onChange={() =>
                    handleFeatureUpdate(
                      { attendanceEnabled: !business.attendance_enabled },
                      `Attendance module ${!business.attendance_enabled ? "enabled" : "disabled"} for ${business.name}.`
                    )
                  }
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="flex items-center justify-between gap-4 rounded-xl border border-[#EAE5EF] p-4">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#18121F]">Manual check-in</div>
                      <p className="text-xs text-[#5F5768] mt-0.5">
                        Staff can record attendance at the front desk.
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-xs font-medium text-[#5F5768]">
                        {business.attendance_enabled && business.manual_attendance_enabled
                          ? "Enabled"
                          : "Disabled"}
                      </span>
                      <FeatureToggle
                        label="Manual attendance"
                        checked={business.attendance_enabled && business.manual_attendance_enabled}
                        disabled={featureBusy || !business.attendance_enabled}
                        onChange={() =>
                      handleFeatureUpdate(
                        { manualAttendanceEnabled: !business.manual_attendance_enabled },
                        `Manual attendance ${!business.manual_attendance_enabled ? "enabled" : "disabled"}.`
                      )
                    }
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-4 rounded-xl border border-[#EAE5EF] p-4">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#18121F]">QR check-in</div>
                      <p className="text-xs text-[#5F5768] mt-0.5">
                        Members can check in using the business QR code.
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-xs font-medium text-[#5F5768]">
                        {business.attendance_enabled && business.qr_attendance_enabled
                          ? "Enabled"
                          : "Disabled"}
                      </span>
                      <FeatureToggle
                        label="QR attendance"
                        checked={business.attendance_enabled && business.qr_attendance_enabled}
                        disabled={featureBusy || !business.attendance_enabled}
                        onChange={() =>
                      handleFeatureUpdate(
                        { qrAttendanceEnabled: !business.qr_attendance_enabled },
                        `QR attendance ${!business.qr_attendance_enabled ? "enabled" : "disabled"}.`
                      )
                    }
                      />
                    </div>
                  </div>
                </div>
              </section>

              {/* Usage Visibility */}
              <div className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[#5F5768]">
                  Recorded Attendance Entries:{" "}
                  <strong className="text-[#18121F]">
                    {business.attendance_records_count ?? 0}
                  </strong>
                </span>
                <span className="text-[#5F5768]">
                  Last Check-In:{" "}
                  <strong className="text-[#18121F]">
                    {business.last_attendance_at ? formatDate(business.last_attendance_at) : "No check-ins yet"}
                  </strong>
                </span>
              </div>

              {/* Payment Options (Super Admin Controlled) */}
              <section className="rounded-2xl border border-[#EAE5EF] bg-white p-4 space-y-3">
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#581C87]">
                    Payment Options Enabled for This Business
                  </h4>
                  <p className="text-xs text-[#5F5768] mt-0.5">
                    Control which payment collection methods appear in Business Admin Settings and payment modals.
                  </p>
                </div>
                {(() => {
                  const payOpts = normalizeBusinessPaymentOptions(business.payment_options);
                  const items: Array<{
                    key: keyof BusinessPaymentOptions;
                    label: string;
                    description: string;
                  }> = [
                    {
                      key: "upi_enabled",
                      label: "Direct UPI Collection (Zero Gateway Fee)",
                      description:
                        "Shows UPI VPA, Merchant Display Name, Static UPI QR upload in Business Settings, and Pay via UPI QR buttons.",
                    },
                    {
                      key: "cash_enabled",
                      label: "Cash Payments",
                      description: "Allow recording cash payments in member registration and renewals.",
                    },
                    {
                      key: "card_enabled",
                      label: "Card Payments",
                      description: "Allow recording debit/credit card payments.",
                    },
                    {
                      key: "bank_transfer_enabled",
                      label: "Bank Transfer / NEFT",
                      description: "Allow recording direct bank transfer payments.",
                    },
                  ];
                  return (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {items.map((item) => {
                        const checked = payOpts[item.key];
                        return (
                          <div
                            key={item.key}
                            className="flex items-start justify-between gap-3 rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] p-3.5"
                          >
                            <div className="space-y-0.5">
                              <div className="text-xs font-semibold text-[#18121F]">
                                {item.label}
                              </div>
                              <p className="text-[11px] text-[#5F5768] leading-relaxed">
                                {item.description}
                              </p>
                            </div>
                            <FeatureToggle
                              label={`Toggle ${item.label}`}
                              checked={checked}
                              disabled={featureBusy}
                              onChange={() => {
                                const nextOptions: BusinessPaymentOptions = {
                                  ...payOpts,
                                  [item.key]: !checked,
                                };
                                handleFeatureUpdate(
                                  { paymentOptions: nextOptions },
                                  `${item.label} ${!checked ? "enabled" : "disabled"} for ${business.name}.`
                                );
                              }}
                            />
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </section>

              {/* Business QR Code Management */}
              {business.attendance_enabled && business.qr_attendance_enabled && qrCheckInUrl && (
                <div className="rounded-xl border border-[#E5DAF1] bg-[#FCFAFD] p-5 flex flex-col md:flex-row items-start md:items-center gap-5">
                  <div className="rounded-xl border border-[#EAE5EF] bg-white p-3 shrink-0">
                    <QRCodeCanvas text={qrCheckInUrl} size={136} />
                  </div>
                  <div className="space-y-2.5 flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <QrCode className="w-4 h-4 text-[#581C87]" />
                      <span className="text-sm font-semibold text-[#18121F]">
                        Business QR Check-In Link
                      </span>
                    </div>
                    <div className="rounded-lg border border-[#EAE5EF] bg-white px-3 py-2 text-xs font-mono text-[#18121F] break-all">
                      {qrCheckInUrl}
                    </div>
                    <p className="text-[11px] text-[#5F5768]">
                      Note: Static QR codes provide fast self-service check-in via mobile number + last 4 digits PIN,
                      but do not guarantee physical presence on premises. Regenerate the QR code immediately if a link is leaked.
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-xs gap-1.5"
                        onClick={() => {
                          void navigator.clipboard.writeText(qrCheckInUrl);
                          setCopiedQr(true);
                          window.setTimeout(() => setCopiedQr(false), 2000);
                        }}
                      >
                        {copiedQr ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedQr ? "Copied" : "Copy Link"}
                      </Button>
                      <a href={qrCheckInUrl} target="_blank" rel="noreferrer">
                        <Button size="sm" variant="outline" className="text-xs gap-1.5">
                          <ExternalLink className="w-3.5 h-3.5" /> Open Check-In Page
                        </Button>
                      </a>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={featureBusy}
                        className="text-xs gap-1.5 border-amber-200 text-amber-800 hover:bg-amber-50"
                        onClick={() =>
                          handleFeatureUpdate(
                            { regenerateQrToken: true },
                            "QR code regenerated. The previous QR link is now invalid."
                          )
                        }
                      >
                        <RefreshCw className="w-3.5 h-3.5" /> Regenerate QR Code
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="border-[#EAE5EF] bg-white">
            <CardHeader className="p-5 pb-3">
              <CardTitle className="text-base font-semibold text-[#18121F] flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-[#581C87]" />
                Membership Pause
              </CardTitle>
              <CardDescription className="text-xs text-[#5F5768]">
                Availability for this business is controlled by Super Admin. Business Admins configure their own pause limits in Business Settings.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-5 pt-2">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 rounded-xl bg-[#FAFAFC] p-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[#18121F]">
                      Feature availability
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        business.membership_pause_enabled
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-[#F3EFF7] text-[#5F5768]"
                      }`}
                    >
                      {business.membership_pause_enabled ? "Enabled" : "Disabled"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#5F5768]">
                    {business.membership_pause_enabled
                      ? "Business Admins can choose whether to use Membership Pause."
                      : "Disabled by default. Enabling this makes the option available in Business Settings."}
                  </p>
                  {(() => {
                    const lastChange = (data?.logs || []).find(
                      (log) =>
                        log.action === "Business Updated" &&
                        log.description.toLowerCase().includes("membership pause availability")
                    );
                    return (
                      <p className="mt-1 text-[11px] text-[#8A8192]">
                        {lastChange
                          ? `Last changed ${new Date(lastChange.created_at).toLocaleString()}`
                          : "No availability changes recorded"}
                      </p>
                    );
                  })()}
                </div>
                <FeatureToggle
                  label="Membership Pause availability"
                  checked={business.membership_pause_enabled}
                  disabled={featureBusy}
                  onChange={() =>
                    handleFeatureUpdate(
                      { membershipPauseEnabled: !business.membership_pause_enabled },
                      `Membership Pause ${!business.membership_pause_enabled ? "enabled" : "disabled"} for ${business.name}. Existing pause history is retained.`
                    )
                  }
                />
              </div>
              <p className="mt-3 text-xs text-[#5F5768]">
                Disabling availability keeps all pause history and does not modify existing membership records.
              </p>
            </CardContent>
          </Card>

          <Card className="border-[#EAE5EF] bg-white">
            <CardHeader className="p-5 pb-3">
              <CardTitle className="text-base font-semibold text-[#18121F] flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-[#581C87]" />
                Grace Period
              </CardTitle>
              <CardDescription className="text-xs text-[#5F5768]">
                Availability for this business is controlled separately from Membership Pause.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-5 pt-2">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 rounded-xl bg-[#FAFAFC] p-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[#18121F]">
                      Feature availability
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        business.grace_period_enabled
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-[#F3EFF7] text-[#5F5768]"
                      }`}
                    >
                      {business.grace_period_enabled ? "Enabled" : "Disabled"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#5F5768]">
                    {business.grace_period_enabled
                      ? "Business Admins can configure the duration for membership cycles created after activation."
                      : "Disabled by default. Existing membership records and expiry dates are retained."}
                  </p>
                  {(() => {
                    const lastChange = (data?.logs || []).find(
                      (log) =>
                        log.action === "Business Updated" &&
                        log.description.toLowerCase().includes("grace period availability")
                    );
                    return (
                      <p className="mt-1 text-[11px] text-[#8A8192]">
                        {lastChange
                          ? `Last changed ${new Date(lastChange.created_at).toLocaleString()}`
                          : "No availability changes recorded"}
                      </p>
                    );
                  })()}
                </div>
                <FeatureToggle
                  label="Grace Period availability"
                  checked={business.grace_period_enabled}
                  disabled={featureBusy}
                  onChange={() =>
                    handleFeatureUpdate(
                      { gracePeriodEnabled: !business.grace_period_enabled },
                      `Grace Period ${!business.grace_period_enabled ? "enabled" : "disabled"} for ${business.name}. Existing membership and payment history is retained.`
                    )
                  }
                />
              </div>
              <p className="mt-3 text-xs text-[#5F5768]">
                Re-enabling starts a new eligibility boundary; memberships created before that time will not enter Grace Period.
              </p>
            </CardContent>
          </Card>
          <Card className="border-[#EAE5EF] bg-white">
            <CardHeader className="p-5 pb-3">
              <CardTitle className="text-base font-semibold text-[#18121F] flex items-center gap-2">
                <User className="w-4 h-4 text-[#581C87]" />
                Leads Management
              </CardTitle>
              <CardDescription className="text-xs text-[#5F5768]">
                Control access to the Leads pipeline and enquiry follow-ups for this business.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-5 pt-2 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 rounded-xl bg-[#FAFAFC] p-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[#18121F]">Leads Management</span>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${business.leads_management_enabled !== false ? "bg-emerald-50 text-emerald-700" : "bg-[#F3EFF7] text-[#5F5768]"}`}>
                      {business.leads_management_enabled !== false ? "Enabled" : "Disabled"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#5F5768]">
                    {business.leads_management_enabled !== false
                      ? "Leads pipeline and follow-ups are available for this business."
                      : "Leads Management is disabled. Existing lead records remain preserved."}
                  </p>
                </div>
                <FeatureToggle
                  label="Leads Management availability"
                  checked={business.leads_management_enabled !== false}
                  disabled={featureBusy}
                  onChange={() =>
                    handleFeatureUpdate(
                      { leadsManagementEnabled: !(business.leads_management_enabled !== false) },
                      `Leads Management ${business.leads_management_enabled === false ? "enabled" : "disabled"} for ${business.name}. Existing leads remain preserved.`
                    )
                  }
                />
              </div>
            </CardContent>
          </Card>

          {/* PUBLIC WEBSITE & SUPER ADMIN-CONTROLLED PUBLIC USERNAME */}
          <Card className="border-[#EAE5EF] bg-white">
            <CardHeader className="p-5 pb-3">
              <CardTitle className="text-base font-semibold text-[#18121F] flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#581C87]" />
                Public Website
              </CardTitle>
              <CardDescription className="text-xs text-[#5F5768]">
                Assign the business&apos;s public URL username and control Public Website access. The enquiry form is built directly into the Public Website.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-5 pt-2 space-y-4">
              {/* Step 1: Super Admin Exclusive Public Username Management */}
              <div className="rounded-xl border border-[#EAE5EF] bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-semibold text-[#18121F]">
                      1. Public Username &amp; URL (Super Admin Only)
                    </h4>
                    <p className="text-[11px] text-[#5F5768]">
                      Lowercase letters, numbers, and hyphens only (3–50 chars, no @ or spaces). Business Admin cannot edit this username.
                    </p>
                  </div>
                  {business.public_username && (
                    <Badge variant="secondary" className="font-mono text-[11px]">
                      /{business.public_username}
                    </Badge>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="flex flex-1 items-center rounded-lg border border-[#EAE5EF] bg-white overflow-hidden focus-within:border-[#9333EA] focus-within:ring-2 focus-within:ring-[#A855F7]/25">
                    <span className="bg-[#FAFAFC] px-2.5 py-2 text-xs text-[#716879] border-r border-[#EAE5EF] shrink-0">
                      /
                    </span>
                    <input
                      type="text"
                      value={publicUsernameDraft}
                      onChange={(e) => {
                        setPublicUsernameDraft(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""));
                        setPublicUsernameStatus(null);
                      }}
                      placeholder="Enter username (e.g. elitefitness)"
                      className="h-9 w-full bg-white px-2.5 text-xs font-mono text-[#18121F] placeholder:font-sans placeholder:text-[#9B93A3] focus:outline-none"
                    />
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={checkingPublicUsername || !publicUsernameDraft.trim()}
                    onClick={async () => {
                      setCheckingPublicUsername(true);
                      setPublicUsernameStatus(null);
                      try {
                        const res = await fetch(
                          `/api/admin/businesses/check-username?username=${encodeURIComponent(publicUsernameDraft.trim())}&excludeBusinessId=${encodeURIComponent(businessId)}`
                        );
                        const body = (await res.json().catch(() => ({}))) as {
                          valid?: boolean;
                          available?: boolean;
                          error?: string;
                          username?: string;
                        };
                        if (body.valid && body.available) {
                          setPublicUsernameStatus({
                            checked: true,
                            available: true,
                            message: `"${body.username}" is available.`,
                          });
                        } else {
                          setPublicUsernameStatus({
                            checked: true,
                            available: false,
                            message: body.error || "Username is not available.",
                          });
                        }
                      } catch {
                        setPublicUsernameStatus({
                          checked: true,
                          available: false,
                          message: "Could not check availability right now.",
                        });
                      } finally {
                        setCheckingPublicUsername(false);
                      }
                    }}
                    className="h-9 text-xs shrink-0"
                  >
                    {checkingPublicUsername ? "Checking…" : "Check Availability"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={
                      featureBusy ||
                      !publicUsernameDraft.trim() ||
                      publicUsernameDraft.trim() === (business.public_username || "")
                    }
                    onClick={() =>
                      handleFeatureUpdate(
                        { publicUsername: publicUsernameDraft.trim() },
                        `Public username updated to "/${publicUsernameDraft.trim()}" for ${business.name}.`
                      )
                    }
                    className="h-9 text-xs shrink-0"
                  >
                    Save Username
                  </Button>
                </div>

                {publicUsernameStatus && (
                  <p
                    className={`text-xs font-medium ${
                      publicUsernameStatus.available ? "text-emerald-700" : "text-rose-700"
                    }`}
                  >
                    {publicUsernameStatus.message}
                  </p>
                )}

                {business.public_username && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#EAE5EF] bg-[#FAFAFC] px-3 py-2 text-xs">
                    <span className="font-mono text-[#581C87] truncate">
                      {typeof window !== "undefined"
                        ? `${window.location.origin}/${business.public_username}`
                        : `/${business.public_username}`}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 px-2.5 text-[11px] gap-1"
                        onClick={() => {
                          const url =
                            typeof window !== "undefined"
                              ? `${window.location.origin}/${business.public_username}`
                              : `/${business.public_username}`;
                          navigator.clipboard?.writeText(url);
                          setCopiedPublicUrl(true);
                          window.setTimeout(() => setCopiedPublicUrl(false), 2000);
                        }}
                      >
                        {copiedPublicUrl ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-600" /> Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" /> Copy URL
                          </>
                        )}
                      </Button>
                      <a
                        href={`/${business.public_username}?preview=1`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-[#EAE5EF] bg-white px-2.5 text-[11px] font-medium text-[#18121F] hover:bg-[#FAF7FC]"
                      >
                        <ExternalLink className="w-3 h-3 text-[#581C87]" /> Preview
                      </a>
                    </div>
                  </div>
                )}
              </div>

              {/* Step 2: Master Feature Availability Toggle */}
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 rounded-xl bg-[#FAFAFC] p-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[#18121F]">2. Public Website Access</span>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${business.public_website_enabled ? "bg-emerald-50 text-emerald-700" : "bg-[#F3EFF7] text-[#5F5768]"}`}>
                      {business.public_website_enabled ? "Enabled" : "Disabled"}
                    </span>
                    {business.public_website_enabled && (
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${business.public_website_published ? "bg-purple-50 text-[#581C87]" : "bg-amber-50 text-amber-800"}`}>
                        {business.public_website_published ? "Published" : "Unpublished"}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-[#5F5768]">
                    {!business.public_username
                      ? "Save a unique public username in Step 1 to enable Public Website."
                      : business.public_website_enabled
                        ? "Enabled. Business Admin can configure website content and publish/unpublish it. Both Super Admin access and Business Admin publication are required for public visitors."
                        : "Disabled by Super Admin. Public website is inaccessible; all saved content, images, and username remain preserved."}
                  </p>
                </div>
                <FeatureToggle
                  label="Public Website availability"
                  checked={business.public_website_enabled === true}
                  disabled={featureBusy || (!business.public_website_enabled && !business.public_username)}
                  onChange={() => {
                    const nextEnabled = !business.public_website_enabled;
                    handleFeatureUpdate(
                      { publicWebsiteEnabled: nextEnabled },
                      `Public Website ${nextEnabled ? "enabled" : "disabled"} for ${business.name}. Saved website settings remain preserved.`
                    );
                  }}
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* MODAL: RESET PASSWORD */}
      <Dialog open={resetPwOpen} onOpenChange={setResetPwOpen}>
        <DialogHeader>
          <DialogTitle className="text-[#18121F]">Reset Business Admin Password</DialogTitle>
          <DialogDescription className="text-[#5F5768]">
            Set a new password for <strong>{business.name}</strong> (@
            {business.business_admin.username || "admin"}).
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleResetPassword} className="space-y-4">
          {pwError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {pwError}
            </div>
          )}
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#18121F]">New Password *</label>
            <Input
              type="password"
              required
              minLength={8}
              placeholder="Minimum 8 characters"
              value={pwForm.newPassword}
              onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#18121F]">Confirm New Password *</label>
            <Input
              type="password"
              required
              minLength={8}
              placeholder="Re-enter new password"
              value={pwForm.confirmPassword}
              onChange={(e) => setPwForm({ ...pwForm, confirmPassword: e.target.value })}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setResetPwOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={pwBusy}
              className="bg-[#581C87] hover:bg-[#3B0764] text-white"
            >
              {pwBusy ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : null}
              Reset Password
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* MODAL: RENEW / CHANGE PLAN */}
      <Dialog open={renewOpen} onOpenChange={setRenewOpen}>
        <DialogHeader>
          <DialogTitle className="text-[#18121F]">
            {renewMode === "plan_change" ? "Change Subscription Plan" : "Renew Subscription"}
          </DialogTitle>
          <DialogDescription className="text-[#5F5768]">
            Creates a new subscription history record for {business.name} without overwriting past cycles.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleProcessRenewal} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Plan</label>
              <select
                className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
                value={renewForm.planName}
                onChange={(e) => {
                  const matched = plans.find((p) => p.name === e.target.value);
                  setRenewForm((prev) => ({
                    ...prev,
                    planName: e.target.value,
                    amount: matched?.price ?? prev.amount,
                    expiryDate: addDays(prev.startDate, matched?.duration_days || 30),
                  }));
                }}
              >
                {plans.length > 0 ? (
                  plans.map((p) => (
                    <option key={p.id} value={p.name}>
                      {p.name} ({formatCurrency(p.price)})
                    </option>
                  ))
                ) : (
                  <>
                    <option value="Starter">Starter</option>
                    <option value="Growth">Growth</option>
                    <option value="Pro">Pro</option>
                  </>
                )}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Amount (₹)</label>
              <Input
                type="number"
                min={0}
                value={renewForm.amount}
                onChange={(e) => setRenewForm({ ...renewForm, amount: Number(e.target.value) })}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Start Date *</label>
              <Input
                type="date"
                required
                value={renewForm.startDate}
                onChange={(e) => setRenewForm({ ...renewForm, startDate: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Expiry Date *</label>
              <Input
                type="date"
                required
                value={renewForm.expiryDate}
                onChange={(e) => setRenewForm({ ...renewForm, expiryDate: e.target.value })}
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-[#18121F] cursor-pointer">
            <input
              type="checkbox"
              checked={renewForm.recordPayment}
              onChange={(e) => setRenewForm({ ...renewForm, recordPayment: e.target.checked })}
              className="accent-[#581C87] h-4 w-4"
            />
            Also record SaaS payment invoice for this renewal
          </label>

          {renewForm.recordPayment && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#18121F]">Payment Method</label>
                <select
                  className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs"
                  value={renewForm.paymentMethod}
                  onChange={(e) =>
                    setRenewForm({
                      ...renewForm,
                      paymentMethod: e.target.value as SaaSPayment["payment_method"],
                    })
                  }
                >
                  <option value="upi">UPI</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="razorpay">Razorpay</option>
                  <option value="cash">Cash</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#18121F]">Reference / UTR</label>
                <Input
                  placeholder="Optional UTR"
                  value={renewForm.referenceNo}
                  onChange={(e) => setRenewForm({ ...renewForm, referenceNo: e.target.value })}
                />
              </div>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRenewOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={renewBusy}
              className="bg-[#581C87] hover:bg-[#3B0764] text-white"
            >
              {renewBusy ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : null}
              {renewMode === "plan_change" ? "Confirm Plan Change" : "Confirm Renewal"}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* MODAL: RECORD SAAS PAYMENT */}
      <Dialog open={paymentOpen} onOpenChange={setPaymentOpen}>
        <DialogHeader>
          <DialogTitle className="text-[#18121F]">Record SaaS Payment</DialogTitle>
          <DialogDescription className="text-[#5F5768]">
            Log a SaaS payment for {business.name}.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleRecordPayment} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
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
              <label className="text-xs font-semibold text-[#18121F]">Status</label>
              <select
                className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs"
                value={paymentForm.status}
                onChange={(e) =>
                  setPaymentForm({
                    ...paymentForm,
                    status: e.target.value as SaaSPayment["status"],
                  })
                }
              >
                <option value="completed">Completed</option>
                <option value="pending">Pending</option>
                <option value="failed">Failed</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Method</label>
              <select
                className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs"
                value={paymentForm.paymentMethod}
                onChange={(e) =>
                  setPaymentForm({
                    ...paymentForm,
                    paymentMethod: e.target.value as SaaSPayment["payment_method"],
                  })
                }
              >
                <option value="upi">UPI</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="razorpay">Razorpay</option>
                <option value="cash">Cash</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Date</label>
              <Input
                type="date"
                value={paymentForm.paidAt}
                onChange={(e) => setPaymentForm({ ...paymentForm, paidAt: e.target.value })}
              />
            </div>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#18121F]">Reference / UTR</label>
            <Input
              placeholder="UTR or invoice reference"
              value={paymentForm.referenceNo}
              onChange={(e) => setPaymentForm({ ...paymentForm, referenceNo: e.target.value })}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPaymentOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={paymentBusy}
              className="bg-[#581C87] hover:bg-[#3B0764] text-white"
            >
              {paymentBusy ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : null}
              Save Payment
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* MODAL: RECEIPT */}
      <Dialog
        open={Boolean(receiptPayment)}
        onOpenChange={(open) => {
          if (!open) setReceiptPayment(null);
        }}
      >
        {receiptPayment && (
          <div className="space-y-4">
            <DialogHeader>
              <DialogTitle className="text-[#18121F]">MemSubs SaaS Invoice Receipt</DialogTitle>
              <DialogDescription className="text-[#5F5768]">
                {receiptPayment.invoice_number} • {formatDate(receiptPayment.paid_at)}
              </DialogDescription>
            </DialogHeader>
            <div className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] p-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-[#5F5768]">Business</span>
                <span className="font-semibold text-[#18121F]">{receiptPayment.business_name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5F5768]">Plan</span>
                <span className="font-semibold text-[#18121F]">
                  {receiptPayment.plan_name || business.subscription_plan}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5F5768]">Method</span>
                <span className="uppercase text-[#18121F]">
                  {receiptPayment.payment_method.replace("_", " ")}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5F5768]">Reference</span>
                <span className="font-mono text-[#18121F]">{receiptPayment.reference_no || "—"}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5F5768]">Status</span>
                <span className="capitalize font-semibold text-[#18121F]">
                  {receiptPayment.status}
                </span>
              </div>
              <div className="pt-2 border-t border-[#EAE5EF] flex justify-between text-sm font-bold text-[#581C87]">
                <span>Amount</span>
                <span>{formatCurrency(receiptPayment.amount)}</span>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setReceiptPayment(null)}>
                Close
              </Button>
            </DialogFooter>
          </div>
        )}
      </Dialog>
    </div>
  );
}
