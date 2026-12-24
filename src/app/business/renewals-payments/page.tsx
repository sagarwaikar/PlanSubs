"use client";

import React, { useState, useMemo, useRef, useEffect } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useDataStore } from "@/lib/use-store";
import {
  formatCurrency,
  formatDate,
  buildWhatsAppLink,
} from "@/lib/utils";
import {
  RefreshCw,
  CreditCard,
  QrCode,
  Search,
  Download,
  Upload,
  CheckCircle2,
  Receipt,
  Printer,
  Copy,
  Check,
  MessageSquare,
  Eye,
  MoreHorizontal,
  IndianRupee,
  Wallet,
  CalendarClock,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { PaginationBar } from "@/components/ui/pagination-bar";
import { AnimatedNumber, MotionFadeIn } from "@/components/ui/motion-primitives";
import { useToast } from "@/components/ui/toast";
import { toast as sonnerToast } from "sonner";
import { celebratePayment } from "@/lib/celebrate";
import { RenewalBalanceSummary } from "@/components/members/renewal-balance-summary";
import { getMemberAuthoritativeFinancialTotals } from "@/lib/member-financials";
import { getEnabledMemberPaymentModes, isDirectUpiEnabled } from "@/lib/payment-options";
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
const ExportDialog = dynamic(
  () => import("@/components/exports/export-dialog").then((m) => m.ExportDialog),
  { ssr: false }
);
const DataImportWizard = dynamic(
  () => import("@/components/imports/data-import-wizard").then((m) => m.DataImportWizard),
  { ssr: false }
);
import { MemberStatusBadge } from "@/components/members/member-status-badge";
import { getBusinessLocalDateString } from "@/lib/attendance-utils";
import { differenceInIsoCalendarDays } from "@/lib/membership-grace-period";
import type { Member, MemberPayment, PaymentMode } from "@/types";

type PaymentModeOption = PaymentMode;

function addLocalDays(date: string, days: number): string {
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) return date;
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}

export default function RenewalsPaymentsPage() {
  const toast = useToast();
  const [ledgerPage, setLedgerPage] = useState(1);
  const LEDGER_PAGE_SIZE = 15;
  const searchParams = useSearchParams();
  const {
    currentBusiness,
    businessMembers,
    businessMemberships,
    businessPlans,
    businessPayments,
    memberDataMode,
    memberDataError,
    refreshBusinessMemberData,
    renewMembership,
    recordPayment,
    applyImportedHistoricalPayments,
  } = useDataStore();

  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [importPaymentsOpen, setImportPaymentsOpen] = useState(false);
  const [importBanner, setImportBanner] = useState<string | null>(null);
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

  const urlTabParam = searchParams.get("tab");
  const urlFromParam = searchParams.get("from") || "";
  const urlToParam = searchParams.get("to") || "";
  const urlStatusParam = searchParams.get("status");
  const urlQuerySig = `${urlTabParam || ""}|${urlFromParam}|${urlToParam}|${urlStatusParam || ""}`;

  const [manualTabState, setManualTabState] = useState<{ sig: string; tab: string } | null>(null);
  const derivedUrlTab =
    urlTabParam === "renewals" || urlTabParam === "balances" || urlTabParam === "ledger"
      ? urlTabParam
      : urlStatusParam === "outstanding"
        ? "balances"
        : urlFromParam || urlToParam
          ? "ledger"
          : "balances";
  const activeTab =
    manualTabState && manualTabState.sig === urlQuerySig ? manualTabState.tab : derivedUrlTab;
  const setActiveTab = (tab: string) => setManualTabState({ sig: urlQuerySig, tab });

  const nonArchivedMembers = useMemo(
    () => businessMembers.filter((m) => m.lifecycle_status !== "archived"),
    [businessMembers]
  );

  const existingMemberSummaries = useMemo(
    () =>
      nonArchivedMembers.map((m) => ({
        id: m.id,
        member_code: m.member_code,
        full_name: m.full_name,
        phone: m.phone,
        membership_count: m.current_membership ? 1 : 0,
        current_membership_id: m.current_membership?.id,
        current_plan_name: m.current_membership?.plan_name,
      })),
    [nonArchivedMembers]
  );

  const existingPaymentSummaries = useMemo(
    () =>
      businessPayments.map((p) => ({
        id: p.id,
        member_id: p.member_id,
        amount: p.amount,
        paid_date: (p.paid_at || "").slice(0, 10),
        transaction_ref: p.transaction_ref,
      })),
    [businessPayments]
  );

  const businessToday = getBusinessLocalDateString(
    new Date(),
    currentBusiness?.timezone || "Asia/Kolkata"
  );
  const businessTimezone = currentBusiness?.timezone || "Asia/Kolkata";

  // Renewals Pipeline state
  const [renewalFilter, setRenewalFilter] = useState("all_urgent");
  const [renewalSearch, setRenewalSearch] = useState("");
  const [renewModalMember, setRenewModalMember] = useState<Member | null>(null);
  const [renewalError, setRenewalError] = useState<string | null>(null);
  const [renewalForm, setRenewalForm] = useState({
    planId: businessPlans[0]?.id || "",
    paidAmount: businessPlans[0]?.price || 0,
    paymentMode: "upi" as PaymentModeOption,
    discount: 0,
    extendFromPreviousExpiry: true,
    startDate: businessToday,
    notes: "",
  });
  const effectiveRenewalPlanId = renewalForm.planId || businessPlans[0]?.id || "";

  // Payments tab filters & balances (exclude archived members)
  type PaymentStatusFilter = "all" | "pending" | "partial" | "paid";
  const [manualPaymentFilter, setManualPaymentFilter] = useState<{
    sig: string;
    filter: PaymentStatusFilter;
  } | null>(null);
  const paymentStatusFilter: PaymentStatusFilter =
    manualPaymentFilter && manualPaymentFilter.sig === urlQuerySig
      ? manualPaymentFilter.filter
      : urlStatusParam === "outstanding"
        ? "pending"
        : "all";
  const setPaymentStatusFilter = (filter: PaymentStatusFilter) =>
    setManualPaymentFilter({ sig: urlQuerySig, filter });
  const [paymentSearch, setPaymentSearch] = useState("");

  const memberFinancialsMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof getMemberAuthoritativeFinancialTotals>>();
    for (const m of nonArchivedMembers) {
      map.set(m.id, getMemberAuthoritativeFinancialTotals(m, businessMemberships, businessPayments));
    }
    return map;
  }, [nonArchivedMembers, businessMemberships, businessPayments]);

  const membersWithMembership = useMemo(
    () => nonArchivedMembers.filter((m) => Boolean(m.current_membership)),
    [nonArchivedMembers]
  );
  const membersWithBalance = useMemo(() => {
    return nonArchivedMembers.filter((m) => (memberFinancialsMap.get(m.id)?.totalPending || 0) > 0);
  }, [nonArchivedMembers, memberFinancialsMap]);

  const paymentFilterCounts = useMemo(() => {
    let pending = 0;
    let partial = 0;
    let paid = 0;
    for (const m of membersWithMembership) {
      const totals = memberFinancialsMap.get(m.id);
      const pendingAmt = totals?.totalPending || 0;
      const paidAmt = totals?.totalPaid || 0;
      if (pendingAmt <= 0) paid++;
      else if (paidAmt > 0) partial++;
      else pending++;
    }
    return { all: membersWithMembership.length, pending, partial, paid };
  }, [membersWithMembership, memberFinancialsMap]);

  const filteredPaymentMembers = useMemo(() => {
    const q = paymentSearch.trim().toLowerCase();
    return membersWithMembership
      .filter((m) => {
        const mship = m.current_membership;
        if (!mship) return false;
        const totals = memberFinancialsMap.get(m.id);
        const pendingAmt = totals?.totalPending || 0;
        const paidAmt = totals?.totalPaid || 0;
        if (paymentStatusFilter === "pending" && !(pendingAmt > 0 && paidAmt <= 0)) {
          return false;
        }
        if (paymentStatusFilter === "partial" && !(pendingAmt > 0 && paidAmt > 0)) {
          return false;
        }
        if (paymentStatusFilter === "paid" && pendingAmt > 0) {
          return false;
        }
        if (q) {
          const hay = `${m.full_name} ${m.phone} ${m.member_code} ${mship.plan_name}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          (memberFinancialsMap.get(b.id)?.totalPending || 0) -
          (memberFinancialsMap.get(a.id)?.totalPending || 0)
      );
  }, [membersWithMembership, memberFinancialsMap, paymentStatusFilter, paymentSearch]);

  const gracePeriodEnabled = currentBusiness?.grace_period_enabled === true;

  // Collect balance modal
  const [collectBalanceModal, setCollectBalanceModal] = useState<Member | null>(null);
  const [collectAmount, setCollectAmount] = useState<number>(0);
  const [collectMode, setCollectMode] = useState<PaymentModeOption>("upi");
  const [collectRef, setCollectRef] = useState("");
  const [collectNotes, setCollectNotes] = useState("");
  const [collectBalanceError, setCollectBalanceError] = useState<string | null>(null);
  const [recentPaymentReceipt, setRecentPaymentReceipt] = useState<{
    memberName: string;
    memberPhone: string;
    planName: string;
    amount: number;
    mode: string;
    ref: string;
    date: string;
  } | null>(null);

  // Ledger state
  const [ledgerSearch, setLedgerSearch] = useState("");
  const [ledgerModeFilter, setLedgerModeFilter] = useState("all");
  const [clearedDateRangeSig, setClearedDateRangeSig] = useState<string | null>(null);
  const activeLedgerDateRange = useMemo(
    () =>
      (urlFromParam || urlToParam) && clearedDateRangeSig !== urlQuerySig
        ? { from: urlFromParam, to: urlToParam }
        : null,
    [urlFromParam, urlToParam, clearedDateRangeSig, urlQuerySig]
  );
  const [viewReceiptModal, setViewReceiptModal] = useState<MemberPayment | null>(null);
  const [copiedReceipt, setCopiedReceipt] = useState(false);

  // Summary metrics for 3-card strip above tabs
  const renewalBreakdown = useMemo(() => {
    let expiring = 0;
    let grace = 0;
    let expired = 0;
    for (const m of nonArchivedMembers) {
      if (m.status === "paused" || m.status === "inactive") continue;
      if (m.status === "expiring_soon") expiring++;
      else if (gracePeriodEnabled && m.status === "grace_period") grace++;
      else if (m.status === "expired") expired++;
    }
    return { expiring, grace, expired, total: expiring + grace + expired };
  }, [nonArchivedMembers, gracePeriodEnabled]);

  const monthlyCollectionSummary = useMemo(() => {
    const monthPrefix = businessToday.slice(0, 7);
    let total = 0;
    let upi = 0;
    let cash = 0;
    let other = 0;
    let count = 0;
    for (const p of businessPayments) {
      if (p.status === "refunded") continue;
      const localDay = getBusinessLocalDateString(new Date(p.paid_at), businessTimezone);
      if (!localDay.startsWith(monthPrefix)) continue;
      const amt = Math.max(0, p.amount);
      total += amt;
      count++;
      if (p.payment_mode === "upi") upi += amt;
      else if (p.payment_mode === "cash") cash += amt;
      else other += amt;
    }
    return { total, upi, cash, other, count };
  }, [businessPayments, businessToday, businessTimezone]);

  // Compute Renewals (exclude archived members)
  const urgentRenewals = useMemo(() => {
    const matches = nonArchivedMembers.filter((m) => {
      if (m.status === "paused" || m.status === "inactive") return false;
      if (renewalFilter === "expiring_soon") return m.status === "expiring_soon";
      if (renewalFilter === "grace_period") {
        return gracePeriodEnabled && m.status === "grace_period";
      }
      if (renewalFilter === "expired") return m.status === "expired";
      return (
        m.status === "expiring_soon" ||
        (gracePeriodEnabled && m.status === "grace_period") ||
        m.status === "expired"
      );
    });
    if (!renewalSearch.trim()) return matches.sort((a, b) =>
      (a.current_membership?.end_date || "9999").localeCompare(b.current_membership?.end_date || "9999")
    );
    const query = renewalSearch.toLowerCase();
    return matches
      .filter((m) =>
        m.full_name.toLowerCase().includes(query) ||
        m.phone.includes(query) ||
        m.member_code.toLowerCase().includes(query)
      )
      .sort((a, b) =>
        (a.current_membership?.end_date || "9999").localeCompare(b.current_membership?.end_date || "9999")
      );
  }, [nonArchivedMembers, gracePeriodEnabled, renewalFilter, renewalSearch]);

  const totalOutstanding = membersWithBalance.reduce(
    (acc, m) => acc + (memberFinancialsMap.get(m.id)?.totalPending || 0),
    0
  );

  // Filtered Ledger
  const filteredPayments = useMemo(() => {
    return businessPayments.filter((p) => {
      if (ledgerModeFilter !== "all" && p.payment_mode !== ledgerModeFilter) return false;
      if (activeLedgerDateRange) {
        const localDay = getBusinessLocalDateString(new Date(p.paid_at), businessTimezone);
        if (activeLedgerDateRange.from && localDay < activeLedgerDateRange.from) return false;
        if (activeLedgerDateRange.to && localDay > activeLedgerDateRange.to) return false;
      }
      if (ledgerSearch.trim() !== "") {
        const q = ledgerSearch.toLowerCase();
        return (
          (p.member_name && p.member_name.toLowerCase().includes(q)) ||
          (p.transaction_ref && p.transaction_ref.toLowerCase().includes(q)) ||
          (p.plan_name && p.plan_name.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [businessPayments, ledgerModeFilter, ledgerSearch, activeLedgerDateRange, businessTimezone]);

  const filteredTotal = useMemo(
    () =>
      filteredPayments
        .filter((p) => p.status !== "refunded")
        .reduce((sum, p) => sum + p.amount, 0),
    [filteredPayments]
  );

  const openRenewForMember = (member: Member) => {
    const plan =
      businessPlans.find((p) => p.id === member.current_membership?.plan_id) || businessPlans[0];
    setRenewalError(null);
    setRenewModalMember(member);
    setRenewalForm({
      planId: plan?.id || "",
      paidAmount: plan?.price || 0,
      paymentMode: "upi",
      discount: 0,
      extendFromPreviousExpiry: true,
      startDate:
        member.current_membership &&
        member.current_membership.end_date >= businessToday
          ? addLocalDays(member.current_membership.end_date, 1)
          : businessToday,
      notes: "",
    });
  };

  // Renewal submit
  const handleRenewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renewModalMember) return;
    setRenewalError(null);
    try {
      await renewMembership({
        memberId: renewModalMember.id,
        planId: effectiveRenewalPlanId,
        paidAmount: renewalForm.paidAmount,
        paymentMode: renewalForm.paymentMode,
        discount: renewalForm.discount,
        extendFromPreviousExpiry: renewalForm.extendFromPreviousExpiry,
        startDate: renewalForm.extendFromPreviousExpiry ? undefined : renewalForm.startDate,
        notes: renewalForm.notes,
      });
      if (renewalForm.paidAmount > 0) {
        celebratePayment();
        sonnerToast.success("Payment saved ✅", {
          description: `${renewModalMember.full_name} renewed with ${formatCurrency(renewalForm.paidAmount)}.`,
        });
      } else {
        sonnerToast.success("Membership renewed ✅", {
          description: `${renewModalMember.full_name} has been renewed.`,
        });
      }
      setRenewModalMember(null);
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Could not renew membership.";
      setRenewalError(msg);
      toast.error("Renewal failed", msg);
    }
  };

  const getTargetUnpaidMembership = (member: Member | null) => {
    if (!member) return undefined;
    if (member.current_membership && member.current_membership.balance_amount > 0) {
      return member.current_membership;
    }
    const unpaidOlderTerm = businessMemberships
      .filter((ms) => ms.member_id === member.id && ms.balance_amount > 0)
      .sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
    return unpaidOlderTerm || member.current_membership;
  };

  // Collect balance submit
  const handleCollectBalanceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetMember = collectBalanceModal;
    const targetMembership = getTargetUnpaidMembership(targetMember);
    if (!targetMember || !targetMembership) return;
    setCollectBalanceError(null);
    const planName = targetMembership.plan_name || "Membership";
    try {
      const payment = await recordPayment({
        membershipId: targetMembership.id,
        amount: collectAmount,
        paymentMode: collectMode,
        transactionRef: collectRef.trim() || undefined,
        notes: collectNotes.trim() || "Balance collection payment",
      });
      if (!payment) {
        setCollectBalanceError("Payment was saved, but its details could not be loaded. Refresh before continuing.");
        return;
      }
      setRecentPaymentReceipt({
        memberName: targetMember.full_name,
        memberPhone: targetMember.phone,
        planName,
        amount: payment.amount,
        mode: payment.payment_mode,
        ref: payment.transaction_ref || payment.id,
        date: formatDate(payment.paid_at),
      });
      celebratePayment();
      sonnerToast.success("Payment saved ✅", {
        description: `${formatCurrency(payment.amount)} received from ${targetMember.full_name}.`,
      });
      setCollectBalanceModal(null);
      setCollectRef("");
      setCollectNotes("");
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Could not record payment.";
      setCollectBalanceError(msg);
      toast.error("Payment failed", msg);
    }
  };

  const handleSendPaymentReminder = (member: Member) => {
    const due =
      memberFinancialsMap.get(member.id)?.totalPending ??
      member.current_membership?.balance_amount ??
      0;
    const planName = member.current_membership?.plan_name || "your membership";
    const upiNote =
      isDirectUpiEnabled(currentBusiness?.payment_options) && currentBusiness?.upi_id
        ? ` You can pay via UPI ID: ${currentBusiness.upi_id}.`
        : "";
    const msg = `Hi ${member.full_name}, this is a quick reminder regarding your pending balance of ${formatCurrency(due)} for ${planName} at ${currentBusiness?.name || "our centre"}.${upiNote} Thank you!`;
    window.open(buildWhatsAppLink(member.phone, msg), "_blank");
  };

  const handlePrintReceipt = (receipt: {
    memberName: string;
    planName: string;
    amount: number;
    mode: string;
    ref: string;
    date: string;
  }) => {
    const win = window.open("", "_blank", "width=520,height=640");
    if (!win) return;
    const doc = win.document;
    doc.open();
    doc.write("<!doctype html><html><head><meta charset=\"utf-8\"></head><body></body></html>");
    doc.close();

    doc.title = `Payment Receipt - ${receipt.ref}`;
    const style = doc.createElement("style");
    style.textContent = `
      body { font-family: Inter, system-ui, sans-serif; padding: 32px; color: #18121F; margin: 0; }
      .box { max-width: 420px; margin: 0 auto; border: 1px solid #EAE5EF; border-radius: 16px; padding: 24px; }
      .hdr { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 1px solid #EAE5EF; padding-bottom: 14px; margin-bottom: 16px; gap: 12px; }
      .biz { font-size: 18px; font-weight: 700; color: #581C87; word-break: break-word; }
      .sub { font-size: 12px; color: #5F5768; margin-top: 2px; }
      .paid { background: #DCFCE7; color: #166534; font-size: 11px; font-weight: 700; padding: 4px 10px; border-radius: 999px; flex-shrink: 0; }
      .row { display: flex; justify-content: space-between; font-size: 13px; margin: 8px 0; gap: 12px; }
      .lbl { color: #5F5768; }
      .val { font-weight: 600; text-align: right; word-break: break-word; }
      .total { border-top: 1px solid #EAE5EF; margin-top: 16px; padding-top: 14px; display: flex; justify-content: space-between; font-size: 16px; font-weight: 800; color: #581C87; }
      .ft { margin-top: 20px; text-align: center; font-size: 11px; color: #5F5768; }
    `;
    doc.head.appendChild(style);

    const box = doc.createElement("div");
    box.className = "box";

    const hdr = doc.createElement("div");
    hdr.className = "hdr";
    const bizWrap = doc.createElement("div");
    const bizEl = doc.createElement("div");
    bizEl.className = "biz";
    bizEl.textContent = currentBusiness?.name || "MemSubs";
    const phoneEl = doc.createElement("div");
    phoneEl.className = "sub";
    phoneEl.textContent = currentBusiness?.phone || "";
    bizWrap.append(bizEl, phoneEl);

    const paidBadge = doc.createElement("span");
    paidBadge.className = "paid";
    paidBadge.textContent = "PAID";
    hdr.append(bizWrap, paidBadge);
    box.appendChild(hdr);

    const rows: [string, string][] = [
      ["Receipt Ref", receipt.ref],
      ["Date", receipt.date],
      ["Member", receipt.memberName],
      ["Plan", receipt.planName],
      ["Payment Mode", receipt.mode.toUpperCase()],
    ];
    for (const [label, value] of rows) {
      const row = doc.createElement("div");
      row.className = "row";
      const lbl = doc.createElement("span");
      lbl.className = "lbl";
      lbl.textContent = label;
      const val = doc.createElement("span");
      val.className = "val";
      val.textContent = value;
      row.append(lbl, val);
      box.appendChild(row);
    }

    const totalRow = doc.createElement("div");
    totalRow.className = "total";
    const totalLbl = doc.createElement("span");
    totalLbl.textContent = "Amount Paid";
    const totalVal = doc.createElement("span");
    totalVal.textContent = formatCurrency(receipt.amount);
    totalRow.append(totalLbl, totalVal);
    box.appendChild(totalRow);

    const footer = doc.createElement("div");
    footer.className = "ft";
    footer.textContent = "Thank you for your payment • Powered by MemSubs";
    box.appendChild(footer);

    doc.body.appendChild(box);
    win.focus();
    win.setTimeout(() => win.print(), 150);
  };

  return (
    <div className="space-y-6">
      {/* Title & Overview */}
      <MotionFadeIn>
        <PageHeader
          icon={<RefreshCw className="w-5 h-5" />}
          title="Renewals & Payments"
          description="Collect pending balances, track upcoming renewals, and view payment receipts."
          actions={
            <>
              <Link
                href="/business/reports"
                className="inline-flex h-10 sm:h-8 items-center gap-1.5 rounded-lg border border-[#EAE5EF] bg-white px-3 text-xs font-medium text-[#18121F] hover:bg-[#FAFAFC] transition"
              >
                Reports
              </Link>
              <div className="relative" ref={moreActionsRef}>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setMoreActionsOpen((open) => !open)}
                  aria-expanded={moreActionsOpen}
                  aria-haspopup="menu"
                  className="text-xs gap-1.5 border-[#EAE5EF] text-[#18121F]"
                >
                  <MoreHorizontal className="w-3.5 h-3.5" aria-hidden="true" /> More
                </Button>
                {moreActionsOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 mt-1.5 w-48 rounded-xl border border-[#EAE5EF] bg-white p-1 shadow-lg z-30"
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
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreActionsOpen(false);
                        setImportPaymentsOpen(true);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#18121F] hover:bg-[#FAF7FC] transition cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5 text-[#581C87]" aria-hidden="true" />
                      Import Payments
                    </button>
                  </div>
                )}
              </div>
              <Button
                size="sm"
                disabled={membersWithBalance.length === 0}
                title={
                  membersWithBalance.length === 0
                    ? "All member balances are currently cleared."
                    : "Collect a pending member balance"
                }
                onClick={() => {
                  setActiveTab("balances");
                  if (membersWithBalance.length > 0) {
                    const target = membersWithBalance[0];
                    const targetMembership = getTargetUnpaidMembership(target);
                    setCollectBalanceModal(target);
                    setCollectAmount(
                      targetMembership?.balance_amount ||
                        memberFinancialsMap.get(target.id)?.totalPending ||
                        0
                    );
                    setCollectMode("upi");
                    setCollectRef("");
                    setCollectNotes("");
                    setCollectBalanceError(null);
                  }
                }}
                className="text-xs gap-1.5 bg-[#581C87] text-white hover:bg-[#3B0764] shadow-sm"
              >
                <CreditCard className="w-3.5 h-3.5" /> Record Payment
              </Button>
            </>
          }
        />
      </MotionFadeIn>

      {recentPaymentReceipt && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-xs text-emerald-950 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
        >
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              Recorded <strong>{formatCurrency(recentPaymentReceipt.amount)}</strong> from{" "}
              <strong>{recentPaymentReceipt.memberName}</strong> ({recentPaymentReceipt.mode.toUpperCase()} •{" "}
              <span className="font-mono">{recentPaymentReceipt.ref}</span>).
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => handlePrintReceipt(recentPaymentReceipt)}
              className="h-8 text-xs gap-1 bg-white"
            >
              <Printer className="w-3.5 h-3.5" /> Print Receipt
            </Button>
            <Button
              type="button"
              size="sm"
              variant="whatsapp"
              onClick={() => {
                const msg = `Hi ${recentPaymentReceipt.memberName}, payment receipt for ${formatCurrency(recentPaymentReceipt.amount)} at ${currentBusiness?.name || "our centre"} (${recentPaymentReceipt.planName}). Ref: ${recentPaymentReceipt.ref}. Thank you!`;
                window.open(buildWhatsAppLink(recentPaymentReceipt.memberPhone, msg), "_blank");
              }}
              className="h-8 text-xs gap-1"
            >
              <MessageSquare className="w-3.5 h-3.5" /> WhatsApp Receipt
            </Button>
            <button
              type="button"
              onClick={() => setRecentPaymentReceipt(null)}
              className="text-[11px] font-semibold underline px-1 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {importBanner && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900 flex items-center justify-between gap-2"
        >
          <span>{importBanner}</span>
          <button
            type="button"
            onClick={() => setImportBanner(null)}
            className="text-[11px] font-semibold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Compact 3-Card Operations Strip */}
      <MotionFadeIn delay={0.05}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Card
            onClick={() => setActiveTab("ledger")}
            className="relative overflow-hidden border-emerald-200/80 bg-white cursor-pointer hover:border-emerald-300 hover:shadow-[var(--memsubs-shadow-card-hover)] transition-all"
          >
            <span aria-hidden="true" className="absolute inset-x-0 top-0 h-[3px] bg-emerald-600" />
            <CardContent className="p-4 !pt-5 sm:p-5 sm:!pt-6 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.07em] text-[#5F5768]">
                    Collected This Month
                  </p>
                  <div className="mt-1.5 text-2xl font-bold tabular-nums text-[#18121F]">
                    <AnimatedNumber value={monthlyCollectionSummary.total} formatter={formatCurrency} />
                  </div>
                </div>
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200">
                  <IndianRupee className="h-5 w-5" />
                </span>
              </div>
              <div className="space-y-1.5">
                <div className="flex h-2 w-full overflow-hidden rounded-full bg-emerald-50">
                  {monthlyCollectionSummary.total > 0 && (
                    <>
                      <div
                        style={{ width: `${(monthlyCollectionSummary.upi / monthlyCollectionSummary.total) * 100}%` }}
                        className="bg-[#581C87] transition-all duration-300"
                      />
                      <div
                        style={{ width: `${(monthlyCollectionSummary.cash / monthlyCollectionSummary.total) * 100}%` }}
                        className="bg-emerald-500 transition-all duration-300"
                      />
                      <div
                        style={{ width: `${(monthlyCollectionSummary.other / monthlyCollectionSummary.total) * 100}%` }}
                        className="bg-[#A855F7] transition-all duration-300"
                      />
                    </>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-medium text-[#5F5768] tabular-nums">
                  <span>UPI {formatCurrency(monthlyCollectionSummary.upi)}</span>
                  <span>Cash {formatCurrency(monthlyCollectionSummary.cash)}</span>
                  <span>Other {formatCurrency(monthlyCollectionSummary.other)}</span>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card
            onClick={() => {
              setActiveTab("balances");
              setPaymentStatusFilter("pending");
            }}
            className={`relative overflow-hidden cursor-pointer transition-all ${
              totalOutstanding > 0
                ? "border-rose-300 bg-rose-50/45 ring-1 ring-rose-200 shadow-[0_8px_24px_-12px_rgba(225,29,72,0.22)] hover:shadow-[0_12px_28px_-12px_rgba(225,29,72,0.3)]"
                : "border-emerald-200/80 bg-white hover:border-emerald-300"
            }`}
          >
            <span
              aria-hidden="true"
              className={`absolute inset-x-0 top-0 ${
                totalOutstanding > 0 ? "h-1 bg-rose-600" : "h-[3px] bg-emerald-600"
              }`}
            />
            <CardContent className="p-4 !pt-5 sm:p-5 sm:!pt-6 flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.07em] text-[#5F5768]">
                  Outstanding Dues
                </p>
                <div className={`mt-1.5 text-2xl font-bold tabular-nums ${totalOutstanding > 0 ? "text-rose-700" : "text-[#18121F]"}`}>
                  <AnimatedNumber value={totalOutstanding} formatter={formatCurrency} />
                </div>
                <p className="mt-1.5 text-xs font-medium text-[#5F5768]">
                  {totalOutstanding > 0
                    ? `${membersWithBalance.length} member${membersWithBalance.length === 1 ? "" : "s"} pending`
                    : "All balances cleared!"}
                </p>
              </div>
              <span
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ${
                  totalOutstanding > 0
                    ? "bg-rose-100/80 text-rose-700 ring-rose-200"
                    : "bg-emerald-50 text-emerald-700 ring-emerald-200"
                }`}
              >
                <Wallet className="h-5 w-5" />
              </span>
            </CardContent>
          </Card>

          <Card
            onClick={() => {
              setActiveTab("renewals");
              setRenewalFilter("all_urgent");
            }}
            className="relative overflow-hidden border-amber-200/90 bg-white cursor-pointer hover:border-amber-300 hover:shadow-[var(--memsubs-shadow-card-hover)] transition-all"
          >
            <span
              aria-hidden="true"
              className={`absolute inset-x-0 top-0 h-[3px] ${
                renewalBreakdown.total > 0 ? "bg-amber-500" : "bg-emerald-600"
              }`}
            />
            <CardContent className="p-4 !pt-5 sm:p-5 sm:!pt-6 flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.07em] text-[#5F5768]">
                  Renewals Due
                </p>
                <div className="mt-1.5 text-2xl font-bold tabular-nums text-[#581C87]">
                  <AnimatedNumber value={renewalBreakdown.total} />
                </div>
                <p className="mt-1.5 text-xs font-medium text-[#5F5768]">
                  {renewalBreakdown.expiring} expiring
                  {gracePeriodEnabled ? ` · ${renewalBreakdown.grace} grace` : ""} · {renewalBreakdown.expired} expired
                </p>
              </div>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700 ring-1 ring-amber-200">
                <CalendarClock className="h-5 w-5" />
              </span>
            </CardContent>
          </Card>
        </div>
      </MotionFadeIn>

      {/* Three main operational tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          <TabsTrigger
            value="renewals"
            badge={
              urgentRenewals.length > 0 ? (
                <Badge variant="warning" className="text-[10px] px-1.5 py-0">
                  {urgentRenewals.length}
                </Badge>
              ) : undefined
            }
          >
            Renewals
          </TabsTrigger>
          <TabsTrigger
            value="balances"
            badge={
              membersWithBalance.length > 0 ? (
                <Badge variant="destructive" className="text-[10px] px-1.5 py-0">
                  {membersWithBalance.length}
                </Badge>
              ) : undefined
            }
          >
            Payments
          </TabsTrigger>
          <TabsTrigger value="ledger">Transaction Ledger</TabsTrigger>
        </TabsList>

        {/* ============================================================== */}
        {/* TAB 1: RENEWALS PIPELINE */}
        {/* ============================================================== */}
        <TabsContent value="renewals" className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-[#5F5768]">Filter Stage:</span>
              <select
                value={renewalFilter}
                onChange={(e) => setRenewalFilter(e.target.value)}
                className="h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
              >
                <option value="all_urgent">
                  {gracePeriodEnabled
                    ? "All Urgent (Expiring, Grace & Expired)"
                    : "All Urgent (Expiring & Expired)"}
                </option>
                <option value="expiring_soon">Expiring Soon</option>
                {gracePeriodEnabled && <option value="grace_period">In Grace Period</option>}
                <option value="expired">Lapsed / Expired</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5F5768]" />
                <Input
                  value={renewalSearch}
                  onChange={(e) => setRenewalSearch(e.target.value)}
                  placeholder="Name, mobile or Member ID"
                  className="h-9 w-full pl-9 text-xs sm:w-64"
                />
              </div>
              {(renewalSearch || renewalFilter !== "all_urgent") && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setRenewalSearch("");
                    setRenewalFilter("all_urgent");
                  }}
                >
                  Clear
                </Button>
              )}
            </div>

            <div className="text-xs text-[#5F5768]">
              Showing <strong className="text-[#18121F]">{urgentRenewals.length}</strong> member(s) needing renewal
            </div>
          </div>

          {urgentRenewals.length === 0 ? (
            <Card className="border-[#EAE5EF] bg-white">
              <CardContent className="flex min-h-32 flex-col items-center justify-center p-6 text-center">
                <CheckCircle2 className="mb-2 h-8 w-8 text-emerald-500" />
                <p className="text-sm font-medium text-[#18121F]">
                  No memberships due for renewal in this filter.
                </p>
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
              {urgentRenewals.map((member) => {
                const mship = member.current_membership;
                const isGrace = member.status === "grace_period";
                const graceDaysRemaining =
                  isGrace && mship
                    ? Math.max(0, differenceInIsoCalendarDays(businessToday, mship.grace_until_date))
                    : null;

                return (
                  <Card key={member.id} className="border-[#EAE5EF] bg-white">
                    <CardContent className="flex h-full flex-col gap-4 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-[#18121F]">
                            {member.full_name}
                          </p>
                          <p className="mt-0.5 text-xs font-mono text-[#5F5768]">
                            {member.member_code}
                          </p>
                        </div>
                        <MemberStatusBadge status={member.status} />
                      </div>

                      <div className="space-y-2 border-t border-[#EAE5EF] pt-3 text-xs">
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-[#5F5768]">Current plan</span>
                          <span className="truncate text-right font-medium text-[#18121F]">
                            {mship?.plan_name || "No current plan"}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-[#5F5768]">Expiry date</span>
                          <span className="font-medium text-[#18121F]">
                            {formatDate(mship?.end_date)}
                          </span>
                        </div>
                        {isGrace && mship && graceDaysRemaining !== null && (
                          <div className="flex items-center justify-between gap-3 text-amber-800">
                            <span>Grace period ends</span>
                            <span className="text-right font-semibold">
                              {formatDate(mship.grace_until_date)}
                              <span className="block text-[11px] font-medium">
                                {graceDaysRemaining === 0
                                  ? "Ends today"
                                  : `${graceDaysRemaining} days remaining`}
                              </span>
                            </span>
                          </div>
                        )}
                        {(mship?.balance_amount || 0) > 0 && (
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-[#5F5768]">Pending balance</span>
                            <span className="font-semibold text-rose-700">
                              {formatCurrency(mship?.balance_amount || 0)}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="mt-auto flex items-center gap-2">
                        <Button
                          size="sm"
                          onClick={() => openRenewForMember(member)}
                          className="h-10 flex-1 gap-1.5 bg-[#581C87] text-xs text-white hover:bg-[#3B0764]"
                        >
                          <RefreshCw className="h-3.5 w-3.5" /> Renew Membership
                        </Button>
                        <Link href={`/business/members/${member.id}`}>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-10 border-[#EAE5EF] px-3 text-xs text-[#18121F]"
                          >
                            View Profile
                          </Button>
                        </Link>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>

        {/* ============================================================== */}
        {/* TAB 2: PAYMENTS (BALANCES & COLLECTION) */}
        {/* ============================================================== */}
        <TabsContent value="balances" className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { key: "all", label: "All", count: paymentFilterCounts.all },
                  { key: "pending", label: "Pending", count: paymentFilterCounts.pending },
                  { key: "partial", label: "Partially Paid", count: paymentFilterCounts.partial },
                  { key: "paid", label: "Paid", count: paymentFilterCounts.paid },
                ] as const
              ).map((chip) => {
                const active = paymentStatusFilter === chip.key;
                return (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={() => setPaymentStatusFilter(chip.key)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                      active
                        ? "border-[#581C87] bg-[#581C87] text-white"
                        : "border-[#EAE5EF] bg-white text-[#5F5768] hover:text-[#18121F]"
                    }`}
                  >
                    <span>{chip.label}</span>
                    <span
                      className={`rounded-full px-1.5 py-0 text-[10px] font-semibold ${
                        active ? "bg-white/20 text-white" : "bg-[#F3EFF7] text-[#581C87]"
                      }`}
                    >
                      {chip.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5F5768]" />
              <Input
                value={paymentSearch}
                onChange={(e) => setPaymentSearch(e.target.value)}
                placeholder="Search member or plan..."
                className="h-9 pl-9 text-xs"
              />
            </div>
          </div>

          {filteredPaymentMembers.length === 0 ? (
            <Card className="border-[#EAE5EF] bg-white">
              <CardContent className="flex min-h-32 flex-col items-center justify-center p-6 text-center">
                <CheckCircle2 className="mb-2 h-8 w-8 text-emerald-500" />
                <p className="text-sm font-medium text-[#18121F]">
                  {membersWithBalance.length === 0 && paymentStatusFilter === "pending"
                    ? "All member balances are cleared. There are no pending dues."
                    : "No member payment records match your filter."}
                </p>
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
              {filteredPaymentMembers.map((member) => {
                const mship = member.current_membership;
                const totals = memberFinancialsMap.get(member.id);
                const balance = totals?.totalPending ?? (mship?.balance_amount || 0);
                const totalCharged = totals?.totalMembershipAmount ?? (mship?.final_amount || 0);
                const totalPaid = totals?.totalPaid ?? (mship?.paid_amount || 0);
                const hasPartialPayment = totalPaid > 0 && balance > 0;
                const isPaid = balance <= 0;

                return (
                  <Card key={member.id} className="border-[#EAE5EF] bg-white">
                    <CardContent className="flex h-full flex-col gap-4 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <Link
                            href={`/business/members/${member.id}`}
                            className="block truncate text-sm font-semibold text-[#18121F] hover:text-[#581C87]"
                          >
                            {member.full_name}
                          </Link>
                          <p className="mt-0.5 text-xs font-mono text-[#5F5768]">
                            {member.member_code}
                          </p>
                        </div>
                        <Badge
                          variant={isPaid ? "success" : hasPartialPayment ? "warning" : "destructive"}
                          className="shrink-0 text-[10px]"
                        >
                          {isPaid ? "Paid" : hasPartialPayment ? "Partially Paid" : "Pending"}
                        </Badge>
                      </div>

                      <div className="space-y-2 border-t border-[#EAE5EF] pt-3 text-xs">
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-[#5F5768]">Membership plan</span>
                          <span className="truncate text-right font-medium text-[#18121F]">
                            {mship?.plan_name || "Membership"}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <span className="block text-[#5F5768]">Total amount</span>
                            <span className="mt-0.5 block font-medium text-[#18121F]">
                              {formatCurrency(totalCharged)}
                            </span>
                          </div>
                          <div>
                            <span className="block text-[#5F5768]">Amount paid</span>
                            <span className="mt-0.5 block font-medium text-emerald-700">
                              {formatCurrency(totalPaid)}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-3 border-t border-[#EAE5EF] pt-2">
                          <span className="font-semibold text-[#5F5768]">Outstanding</span>
                          <span className={`font-bold ${isPaid ? "text-emerald-700" : "text-rose-700"}`}>
                            {isPaid ? "Cleared (₹0)" : formatCurrency(balance)}
                          </span>
                        </div>
                      </div>

                      <div className="mt-auto flex flex-wrap items-center gap-2">
                        {!isPaid ? (
                          <Button
                            size="sm"
                            onClick={() => {
                              setCollectBalanceModal(member);
                              setCollectAmount(balance);
                              setCollectMode("upi");
                              setCollectRef("");
                              setCollectNotes("");
                              setCollectBalanceError(null);
                            }}
                            className="h-10 flex-1 gap-1.5 bg-[#581C87] text-xs text-white hover:bg-[#3B0764]"
                          >
                            <CreditCard className="h-3.5 w-3.5" /> Record Payment
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openRenewForMember(member)}
                            className="h-10 flex-1 gap-1.5 text-xs text-[#18121F]"
                          >
                            <RefreshCw className="h-3.5 w-3.5" /> Renew
                          </Button>
                        )}
                        {!isPaid && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleSendPaymentReminder(member)}
                            title="Send WhatsApp due reminder"
                            aria-label={`Send WhatsApp reminder to ${member.full_name}`}
                            className="h-10 px-3 text-xs text-[#128A45]"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        <Link
                          href={`/business/members/${member.id}`}
                          className="inline-flex h-10 items-center gap-1 rounded-lg border border-[#EAE5EF] px-3 text-xs font-medium text-[#18121F] hover:bg-[#FAFAFC]"
                        >
                          <Eye className="h-3.5 w-3.5 text-[#581C87]" /> Details
                        </Link>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>

        {/* ============================================================== */}
        {/* TAB 3: TRANSACTION LEDGER */}
        {/* ============================================================== */}
        <TabsContent value="ledger" className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#5F5768]" />
                <Input
                  placeholder="Search receipt, member, plan..."
                  value={ledgerSearch}
                  onChange={(e) => setLedgerSearch(e.target.value)}
                  className="pl-9 h-9 text-xs"
                />
              </div>

              <select
                value={ledgerModeFilter}
                onChange={(e) => setLedgerModeFilter(e.target.value)}
                className="h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
              >
                <option value="all">All Modes</option>
                <option value="upi">UPI</option>
                <option value="cash">Cash</option>
              </select>

              {activeLedgerDateRange && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setClearedDateRangeSig(urlQuerySig)}
                  className="h-9 text-xs text-[#581C87]"
                >
                  Clear dates ({activeLedgerDateRange.from || "..."} to {activeLedgerDateRange.to || "..."})
                </Button>
              )}
            </div>

            <div className="text-xs text-[#5F5768]">
              Showing <strong>{filteredPayments.length}</strong> transaction(s) • Total:{" "}
              <strong className="text-[#581C87]">{formatCurrency(filteredTotal)}</strong>
            </div>
          </div>

          {/* Mobile Cards for Transaction Ledger */}
          <div className="grid gap-3 md:hidden">
            {filteredPayments.length === 0 ? (
              <Card className="border-[#EAE5EF] bg-white">
                <CardContent className="p-8 text-center text-xs text-[#5F5768]">
                  No payment transactions match your filters.
                </CardContent>
              </Card>
            ) : (
              filteredPayments
                .slice(
                  (Math.min(
                    ledgerPage,
                    Math.max(1, Math.ceil(filteredPayments.length / LEDGER_PAGE_SIZE))
                  ) -
                    1) *
                    LEDGER_PAGE_SIZE,
                  Math.min(
                    ledgerPage,
                    Math.max(1, Math.ceil(filteredPayments.length / LEDGER_PAGE_SIZE))
                  ) * LEDGER_PAGE_SIZE
                )
                .map((p) => (
                <Card key={p.id} className="border-[#EAE5EF] bg-white">
                  <CardContent className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <Link
                          href={`/business/members/${p.member_id}`}
                          className="font-semibold text-sm text-[#18121F] hover:text-[var(--brand-primary,#581C87)] block truncate"
                        >
                          {p.member_name}
                        </Link>
                        <div className="text-[11px] text-[#5F5768]">
                          {formatDate(p.paid_at)} • {p.plan_name}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-sm font-bold text-emerald-700">
                          +{formatCurrency(p.amount)}
                        </div>
                        <div className="mt-1 flex items-center justify-end gap-1.5">
                          <Badge
                            variant={
                              p.status === "paid"
                                ? "success"
                                : p.status === "partial"
                                  ? "warning"
                                  : "destructive"
                            }
                            className="text-[10px] capitalize"
                          >
                            {p.status}
                          </Badge>
                          <Badge
                            variant="secondary"
                            className="text-[10px] uppercase font-semibold bg-[#F3EFF7] text-[#581C87]"
                          >
                            {p.payment_mode}
                          </Badge>
                        </div>
                      </div>
                    </div>
                    {p.notes && <p className="text-[11px] text-[#5F5768]">{p.notes}</p>}
                    <div className="flex items-center justify-between gap-2 border-t border-[#F0ECF3] pt-2.5 text-[11px] text-[#5F5768]">
                      <span className="font-mono truncate">{p.transaction_ref || "N/A"}</span>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setViewReceiptModal(p)}
                        className="h-9 text-xs gap-1.5 text-[#581C87] shrink-0"
                      >
                        <Receipt className="w-3.5 h-3.5" /> View Receipt
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))
            )}
            <PaginationBar
              page={Math.min(
                ledgerPage,
                Math.max(1, Math.ceil(filteredPayments.length / LEDGER_PAGE_SIZE))
              )}
              pageSize={LEDGER_PAGE_SIZE}
              totalItems={filteredPayments.length}
              onPageChange={setLedgerPage}
              itemLabel="transactions"
            />
          </div>

          <Card className="hidden md:block border-[#EAE5EF] bg-white overflow-hidden">
            <CardContent className="p-0">
              <Table embedded>
                <TableHeader>
                  <TableRow className="hover:bg-[#F6F3FA]">
                    <TableHead className="whitespace-nowrap">Date</TableHead>
                    <TableHead className="whitespace-nowrap">Member</TableHead>
                    <TableHead className="whitespace-nowrap">Plan & Note</TableHead>
                    <TableHead className="whitespace-nowrap">Amount</TableHead>
                    <TableHead className="whitespace-nowrap">Status</TableHead>
                    <TableHead className="whitespace-nowrap">Mode</TableHead>
                    <TableHead className="whitespace-nowrap">Reference / UTR</TableHead>
                    <TableHead className="text-right whitespace-nowrap">Receipt</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredPayments.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={8} className="p-6">
                        <EmptyState
                          icon={<Receipt className="h-5 w-5" />}
                          title="No payment transactions found"
                          description="Adjust your search or filters, or record a new member payment to see transactions here."
                        />
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredPayments
                      .slice(
                        (Math.min(
                          ledgerPage,
                          Math.max(1, Math.ceil(filteredPayments.length / LEDGER_PAGE_SIZE))
                        ) -
                          1) *
                          LEDGER_PAGE_SIZE,
                        Math.min(
                          ledgerPage,
                          Math.max(1, Math.ceil(filteredPayments.length / LEDGER_PAGE_SIZE))
                        ) * LEDGER_PAGE_SIZE
                      )
                      .map((p) => (
                      <TableRow key={p.id}>
                        <TableCell className="text-xs text-[#5F5768] whitespace-nowrap">
                          {formatDate(p.paid_at)}
                        </TableCell>
                        <TableCell className="font-semibold text-[#18121F] text-xs">
                          <Link
                            href={`/business/members/${p.member_id}`}
                            className="hover:text-[var(--brand-primary,#581C87)]"
                          >
                            {p.member_name}
                          </Link>
                        </TableCell>
                        <TableCell className="text-xs">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[#18121F] font-medium">{p.plan_name}</span>
                            {p.data_source === "import" && (
                              <Badge
                                variant="secondary"
                                className="text-[9px] px-1.5 py-0 bg-blue-50 text-blue-700 border border-blue-200"
                              >
                                Imported Historical
                              </Badge>
                            )}
                          </div>
                          {p.notes && (
                            <div className="text-[11px] text-[#5F5768] truncate max-w-[220px]">
                              {p.notes}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-xs font-bold text-emerald-700 whitespace-nowrap">
                          +{formatCurrency(p.amount)}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={p.status === "paid" ? "success" : "warning"}
                            className="text-[10px] capitalize"
                          >
                            {p.status}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="secondary"
                            className="text-[10px] uppercase font-semibold bg-[#F3EFF7] text-[#581C87]"
                          >
                            {p.payment_mode}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs font-mono text-[#5F5768]">
                          {p.transaction_ref || "N/A"}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setViewReceiptModal(p)}
                            className="h-8 text-xs gap-1 text-[#581C87] hover:bg-[#F3EFF7]"
                          >
                            <Receipt className="w-3.5 h-3.5" /> View
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
              <PaginationBar
                page={Math.min(
                  ledgerPage,
                  Math.max(1, Math.ceil(filteredPayments.length / LEDGER_PAGE_SIZE))
                )}
                pageSize={LEDGER_PAGE_SIZE}
                totalItems={filteredPayments.length}
                onPageChange={setLedgerPage}
                itemLabel="transactions"
              />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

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
            Preserves past history and creates a new membership cycle.
          </DialogDescription>
        </DialogHeader>

        {renewModalMember && (
          <form onSubmit={handleRenewSubmit} className="space-y-4">
            <div className="p-3 bg-[#FAFAFC] rounded-xl text-xs space-y-1 border border-[#EAE5EF]">
              <div className="text-[#5F5768]">Current Plan:</div>
              <div className="font-semibold text-[#18121F]">
                {renewModalMember.current_membership?.plan_name} (End date:{" "}
                {formatDate(renewModalMember.current_membership?.end_date)})
              </div>
            </div>

            {renewalError && (
              <p role="alert" className="text-sm font-medium text-rose-700">
                {renewalError}
              </p>
            )}

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Renewal Plan *</label>
              <select
                className="w-full h-11 sm:h-10 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
                value={effectiveRenewalPlanId}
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#18121F]">New Start Date</label>
                <Input
                  type="date"
                  value={renewalForm.startDate}
                  onChange={(e) =>
                    setRenewalForm({ ...renewalForm, startDate: e.target.value, extendFromPreviousExpiry: false })
                  }
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#18121F]">New Expiry Date</label>
                <div className="flex h-9 items-center rounded-lg border border-[#EAE5EF] bg-[#FAFAFC] px-3 text-xs font-medium text-[#18121F]">
                  {renewalForm.startDate
                    ? formatDate(
                        addLocalDays(
                          renewalForm.startDate,
                          businessPlans.find((p) => p.id === effectiveRenewalPlanId)?.duration_days || 30
                        )
                      )
                    : "—"}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#18121F]">Discount (₹)</label>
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
                <label className="text-xs font-semibold text-[#18121F]">Amount Paid Now *</label>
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
                <label className="text-xs font-semibold text-[#18121F]">Payment Mode</label>
                <select
                  className="w-full h-11 sm:h-10 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
                  value={renewalForm.paymentMode}
                  onChange={(e) =>
                    setRenewalForm({
                      ...renewalForm,
                      paymentMode: e.target.value as PaymentModeOption,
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
                  businessMemberships,
                  businessPayments
                ).totalPending
              }
              planPrice={
                businessPlans.find((p) => p.id === effectiveRenewalPlanId)?.price || 0
              }
              discount={renewalForm.discount || 0}
              paidAmount={renewalForm.paidAmount || 0}
            />

            <div className="flex items-center gap-2 pt-1">
              <input
                type="checkbox"
                id="extendFromPreviousRenew"
                checked={renewalForm.extendFromPreviousExpiry}
                onChange={(e) =>
                  setRenewalForm({
                    ...renewalForm,
                    extendFromPreviousExpiry: e.target.checked,
                  })
                }
                className="accent-[#581C87] h-4 w-4"
              />
              <label
                htmlFor="extendFromPreviousRenew"
                className="text-xs text-[#18121F] font-medium"
              >
                Continue billing immediately after previous expiry date (no missed days)
              </label>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setRenewModalMember(null)}
              >
                Cancel
              </Button>
              <Button type="submit" className="bg-[#581C87] hover:bg-[#3B0764] text-white">
                Confirm & Renew
              </Button>
            </DialogFooter>
          </form>
        )}
      </Dialog>

      {/* ============================================================== */}
      {/* MODAL: COLLECT BALANCE */}
      {/* ============================================================== */}
      <Dialog
        open={!!collectBalanceModal}
        onOpenChange={(open) => !open && setCollectBalanceModal(null)}
      >
        <DialogHeader>
          <DialogTitle>Collect Balance — {collectBalanceModal?.full_name}</DialogTitle>
          <DialogDescription>
            Outstanding balance:{" "}
            {formatCurrency(
              collectBalanceModal
                ? memberFinancialsMap.get(collectBalanceModal.id)?.totalPending || 0
                : 0
            )}
          </DialogDescription>
        </DialogHeader>

        {collectBalanceModal && (() => {
          const activeTargetMembership = getTargetUnpaidMembership(collectBalanceModal);
          const maxCollectable =
            activeTargetMembership?.balance_amount ||
            memberFinancialsMap.get(collectBalanceModal.id)?.totalPending ||
            undefined;
          return (
          <form onSubmit={handleCollectBalanceSubmit} className="space-y-4">
            {membersWithBalance.length > 1 && (
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#18121F]">Member</label>
                <select
                  className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
                  value={collectBalanceModal.id}
                  onChange={(e) => {
                    const nextMember = membersWithBalance.find((m) => m.id === e.target.value);
                    if (nextMember) {
                      const nextTarget = getTargetUnpaidMembership(nextMember);
                      setCollectBalanceModal(nextMember);
                      setCollectAmount(
                        nextTarget?.balance_amount ||
                          memberFinancialsMap.get(nextMember.id)?.totalPending ||
                          0
                      );
                      setCollectBalanceError(null);
                    }
                  }}
                >
                  {membersWithBalance.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.full_name} ({m.member_code}) — Due{" "}
                      {formatCurrency(memberFinancialsMap.get(m.id)?.totalPending || 0)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#18121F]">
                  Amount to Collect (₹) *
                </label>
                <Input
                  type="number"
                  min={1}
                  max={maxCollectable}
                  required
                  value={collectAmount}
                  onChange={(e) => setCollectAmount(Number(e.target.value))}
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#18121F]">Mode</label>
                <select
                  className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
                  value={collectMode}
                  onChange={(e) => setCollectMode(e.target.value as PaymentModeOption)}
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
                  Reference / UTR (Optional)
                </label>
                <Input
                  placeholder={collectMode === "upi" ? "e.g. UPI/62189381" : "e.g. Receipt #104"}
                  value={collectRef}
                  onChange={(e) => setCollectRef(e.target.value)}
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#18121F]">
                  Payment Note (Optional)
                </label>
                <Input
                  placeholder="e.g. Balance clearance"
                  value={collectNotes}
                  onChange={(e) => setCollectNotes(e.target.value)}
                />
              </div>
            </div>

            {collectMode === "upi" && (
              <div className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] p-3.5 text-center space-y-2">
                <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#581C87]">
                  <QrCode className="w-3.5 h-3.5" /> Static Business UPI QR
                </div>
                {currentBusiness?.upi_qr_url ? (
                  <img
                    src={currentBusiness.upi_qr_url}
                    alt="Business UPI QR"
                    className="mx-auto h-36 w-36 rounded-lg border border-[#EAE5EF] bg-white object-contain p-1.5"
                  />
                ) : (
                  <p className="text-xs text-[#5F5768]">
                    No static UPI QR uploaded yet.{" "}
                    <Link href="/business/settings" className="font-semibold text-[#581C87] underline">
                      Upload in Settings
                    </Link>
                  </p>
                )}
                {currentBusiness?.upi_id && (
                  <p className="text-[11px] text-[#5F5768] font-mono">
                    UPI ID: {currentBusiness.upi_id}
                  </p>
                )}
              </div>
            )}

            {collectBalanceError && (
              <p role="alert" className="text-sm font-medium text-rose-700">
                {collectBalanceError}
              </p>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCollectBalanceModal(null)}
              >
                Cancel
              </Button>
              <Button type="submit" className="bg-[#581C87] hover:bg-[#3B0764] text-white">
                Record Payment
              </Button>
            </DialogFooter>
          </form>
          );
        })()}
      </Dialog>

      {/* ============================================================== */}
      {/* MODAL: VIEW SHAREABLE RECEIPT */}
      {/* ============================================================== */}
      <Dialog
        open={!!viewReceiptModal}
        onOpenChange={(open) => !open && setViewReceiptModal(null)}
      >
        <DialogHeader>
          <DialogTitle>Payment Receipt</DialogTitle>
          <DialogDescription>
            Receipt Ref: {viewReceiptModal?.transaction_ref}
          </DialogDescription>
        </DialogHeader>

        {viewReceiptModal && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] space-y-3 text-xs">
              <div className="flex items-center justify-between border-b border-[#EAE5EF] pb-2.5">
                <div>
                  <div className="font-bold text-sm text-[#581C87]">
                    {currentBusiness?.name}
                  </div>
                  <div className="text-[#5F5768]">{currentBusiness?.phone}</div>
                </div>
                <Badge variant="success">PAID</Badge>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <span className="text-[#5F5768] block">Member Name</span>
                  <span className="font-semibold text-[#18121F]">
                    {viewReceiptModal.member_name}
                  </span>
                </div>
                <div>
                  <span className="text-[#5F5768] block">Date</span>
                  <span className="font-medium text-[#18121F]">
                    {formatDate(viewReceiptModal.paid_at)}
                  </span>
                </div>
                <div>
                  <span className="text-[#5F5768] block">Plan</span>
                  <span className="font-semibold text-[#18121F]">
                    {viewReceiptModal.plan_name}
                  </span>
                </div>
                <div>
                  <span className="text-[#5F5768] block">Mode</span>
                  <span className="font-bold text-[#581C87] uppercase">
                    {viewReceiptModal.payment_mode}
                  </span>
                </div>
              </div>

              {viewReceiptModal.notes && (
                <div className="text-[11px] text-[#5F5768]">
                  Note: <span className="text-[#18121F]">{viewReceiptModal.notes}</span>
                </div>
              )}

              <div className="pt-2.5 border-t border-[#EAE5EF] flex items-center justify-between text-sm">
                <span className="font-bold text-[#18121F]">Total Amount Received:</span>
                <span className="font-extrabold text-[#581C87] text-base">
                  {formatCurrency(viewReceiptModal.amount)}
                </span>
              </div>
            </div>

            <DialogFooter>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  handlePrintReceipt({
                    memberName: viewReceiptModal.member_name || "Member",
                    planName: viewReceiptModal.plan_name || "Membership",
                    amount: viewReceiptModal.amount,
                    mode: viewReceiptModal.payment_mode,
                    ref: viewReceiptModal.transaction_ref || viewReceiptModal.id,
                    date: formatDate(viewReceiptModal.paid_at),
                  })
                }
                className="text-xs gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" /> Print
              </Button>
              <Button
                variant="whatsapp"
                size="sm"
                onClick={() => {
                  const msg = `Payment Receipt: Received ${formatCurrency(
                    viewReceiptModal.amount
                  )} at ${currentBusiness?.name} for ${viewReceiptModal.plan_name}. Ref: ${
                    viewReceiptModal.transaction_ref
                  }. Thank you!`;
                  void navigator.clipboard.writeText(msg);
                  setCopiedReceipt(true);
                  window.setTimeout(() => setCopiedReceipt(false), 2000);
                }}
                className="text-xs gap-1.5"
              >
                {copiedReceipt ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedReceipt ? "Copied!" : "Copy Receipt"}
              </Button>
              <Button size="sm" variant="outline" onClick={() => setViewReceiptModal(null)}>
                Close
              </Button>
            </DialogFooter>
          </div>
        )}
      </Dialog>

      {/* COMMON EXCEL / CSV EXPORT DIALOG (PAYMENTS, BALANCES, RENEWALS, MEMBERSHIP HISTORY) */}
      <ExportDialog
        open={exportModalOpen}
        onOpenChange={setExportModalOpen}
        scope="business"
        module="member_payments"
        title="Export Renewals, Balances & Payments"
        description="Choose the dataset, optional date range, and Excel (.xlsx) or CSV format."
        totalCount={businessPayments.length}
        filteredCount={filteredPayments.length}
        enableDateRange
        enableSourceFilter
        sourceOptions={[
          { value: "all", label: "All Payment Origins (MemSubs Live + Imported)" },
          { value: "manual", label: "MemSubs Live Collections Only" },
          { value: "import", label: "Imported Historical Payments Only" },
        ]}
        presets={[
          {
            value: "payments",
            label: "Member Payments Ledger",
            description: "All or date-filtered collections (Cash, UPI, Bank, Razorpay)",
            moduleOverride: "member_payments",
          },
          {
            value: "pending_balances",
            label: "Pending Balances List",
            description: "Members with unpaid balance dues",
            moduleOverride: "pending_balances",
          },
          {
            value: "renewals",
            label: "Upcoming & Expired Renewals",
            description: gracePeriodEnabled
              ? "Expiring Soon, Grace Period, and Expired memberships"
              : "Expiring Soon and Expired memberships",
            moduleOverride: "renewals",
          },
          {
            value: "memberships",
            label: "Full Membership History",
            description: "All current and archived historical membership terms",
            moduleOverride: "memberships",
          },
        ]}
        buildPayload={({ dateFrom, dateTo, preset, sourceFilter }) => ({
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          modeFilter: preset === "payments" ? ledgerModeFilter : undefined,
          sourceFilter: preset === "payments" ? sourceFilter : undefined,
          statusFilter: preset === "renewals" ? renewalFilter : undefined,
          localData: {
            businessName: currentBusiness?.name,
            timezone: currentBusiness?.timezone || "Asia/Kolkata",
            members: businessMembers,
            memberships: businessMemberships,
            payments: businessPayments,
          },
        })}
      />

      {/* CONTROLLED HISTORICAL MEMBER PAYMENT IMPORT WIZARD */}
      <DataImportWizard
        open={importPaymentsOpen}
        onOpenChange={setImportPaymentsOpen}
        type="member_payments"
        plans={businessPlans}
        existingMembers={existingMemberSummaries}
        existingPayments={existingPaymentSummaries}
        timezone={currentBusiness?.timezone || "Asia/Kolkata"}
        onPaymentsCommitted={({ job, importedPayments }) => {
          applyImportedHistoricalPayments({
            jobId: job.id,
            fileName: job.file_name,
            importedPayments,
          });
          setImportBanner(
            `Historical payments imported: ${job.imported_rows} added (tagged Imported Historical)${
              job.skipped_rows > 0 ? `, ${job.skipped_rows} skipped` : ""
            }${job.failed_rows > 0 ? `, ${job.failed_rows} failed` : ""}.`
          );
        }}
      />
    </div>
  );
}
