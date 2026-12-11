"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { formatCurrency, formatDate } from "@/lib/utils";
import {
  CalendarClock,
  RefreshCw,
  MessageCircle,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  History,
  ArrowRightLeft,
  Download,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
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
import { ExportDialog } from "@/components/exports/export-dialog";
import type { PlatformSettings, SaaSPayment, SaaSPlan, SaaSSubscription } from "@/types";

interface AdminBusinessSummary {
  id: string;
  business_code: string;
  name: string;
  owner_name: string;
  phone: string;
  account_status: "active" | "suspended";
  account_lifecycle_status?: "active" | "archived";
  subscription_plan: string;
  subscription_start_date: string;
  subscription_end_date: string;
  subscription_status: string;
}

function addDays(dateStr: string, days: number): string {
  const base = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) {
    return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
  }
  base.setUTCDate(base.getUTCDate() + Math.max(1, days));
  return base.toISOString().slice(0, 10);
}

export default function SuperAdminRenewalsPage() {
  const [businesses, setBusinesses] = useState<AdminBusinessSummary[]>([]);
  const [subscriptions, setSubscriptions] = useState<SaaSSubscription[]>([]);
  const [plans, setPlans] = useState<SaaSPlan[]>([]);
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("upcoming");
  const [notice, setNotice] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [modalMode, setModalMode] = useState<"renewal" | "plan_change">("renewal");
  const [selectedBiz, setSelectedBiz] = useState<AdminBusinessSummary | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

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
    planName: "Starter",
    startDate: new Date().toISOString().slice(0, 10),
    expiryDate: addDays(new Date().toISOString().slice(0, 10), 30),
    amount: 999,
    paymentMethod: "upi",
    referenceNo: "",
    recordPayment: true,
    notes: "",
  });

  const loadData = useCallback(async () => {
    try {
      const [renRes, setRes] = await Promise.all([
        fetch("/api/admin/renewals", { cache: "no-store" }),
        fetch("/api/admin/settings", { cache: "no-store" }),
      ]);
      if (renRes.ok) {
        const data = await renRes.json();
        setBusinesses(Array.isArray(data?.businesses) ? data.businesses : []);
        setSubscriptions(Array.isArray(data?.subscriptions) ? data.subscriptions : []);
        setPlans(Array.isArray(data?.plans) ? data.plans : []);
      }
      if (setRes.ok) {
        const setData = await setRes.json();
        if (setData?.settings) setSettings(setData.settings);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const [nowMs] = useState(() => Date.now());
  const reminderWindow = settings?.renewal_reminder_days || 15;

  const activePortfolioBusinesses = useMemo(
    () => businesses.filter((b) => b.account_lifecycle_status !== "archived"),
    [businesses]
  );

  const { upcomingList, expiredList } = useMemo(() => {
    const upcoming: Array<AdminBusinessSummary & { daysRemaining: number }> = [];
    const expired: Array<AdminBusinessSummary & { daysRemaining: number }> = [];

    for (const b of activePortfolioBusinesses) {
      if (b.account_status === "suspended" || !b.subscription_end_date) continue;
      const endMs = new Date(`${b.subscription_end_date}T23:59:59Z`).getTime();
      const daysRemaining = Math.ceil((endMs - nowMs) / (1000 * 60 * 60 * 24));
      if (daysRemaining < 0) {
        expired.push({ ...b, daysRemaining });
      } else if (daysRemaining <= reminderWindow) {
        upcoming.push({ ...b, daysRemaining });
      }
    }

    upcoming.sort((a, b) => a.daysRemaining - b.daysRemaining);
    expired.sort((a, b) => a.daysRemaining - b.daysRemaining);
    return { upcomingList: upcoming, expiredList: expired };
  }, [activePortfolioBusinesses, reminderWindow, nowMs]);

  const openActionModal = (biz: AdminBusinessSummary, mode: "renewal" | "plan_change") => {
    const today = new Date().toISOString().slice(0, 10);
    const start =
      mode === "renewal" && biz.subscription_end_date && biz.subscription_end_date > today
        ? biz.subscription_end_date
        : today;
    const matchedPlan =
      plans.find((p) => p.name.toLowerCase() === biz.subscription_plan.toLowerCase()) || plans[0];

    setSelectedBiz(biz);
    setModalMode(mode);
    setModalError(null);
    setRenewForm({
      planName: matchedPlan?.name || biz.subscription_plan || "Starter",
      startDate: start,
      expiryDate: addDays(start, matchedPlan?.duration_days || 30),
      amount: matchedPlan?.price || 999,
      paymentMethod: "upi",
      referenceNo: "",
      recordPayment: true,
      notes: "",
    });
    setModalOpen(true);
  };

  const handleSubmitRenewal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBiz) return;
    setModalError(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/admin/renewals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId: selectedBiz.id,
          planName: renewForm.planName,
          startDate: renewForm.startDate,
          expiryDate: renewForm.expiryDate,
          amount: Number(renewForm.amount),
          paymentMethod: renewForm.paymentMethod,
          referenceNo: renewForm.referenceNo,
          recordPayment: renewForm.recordPayment,
          actionType: modalMode,
          notes: renewForm.notes,
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        setModalError(body?.error || "Could not process renewal.");
        return;
      }
      window.dispatchEvent(new Event("waikora:admin-updated"));
      setModalOpen(false);
      setNotice(
        modalMode === "plan_change"
          ? `${selectedBiz.name} switched to ${renewForm.planName}. Previous subscription archived.`
          : `${selectedBiz.name} renewed through ${formatDate(renewForm.expiryDate)}. Previous subscription archived.`
      );
      await loadData();
    } catch {
      setModalError("Network error while processing renewal.");
    } finally {
      setSubmitting(false);
    }
  };

  const getWhatsAppUrl = (biz: AdminBusinessSummary) => {
    const cleanPhone = biz.phone.replace(/\D/g, "");
    const phone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
    const template =
      settings?.renewal_alert_template ||
      "Dear {business_name} Owner, your WAIKORA SaaS subscription ({plan_name}) is valid until {expiry_date}. Please renew to maintain uninterrupted access. Thank you!";
    const message = template
      .replaceAll("{business_name}", biz.name)
      .replaceAll("{plan_name}", biz.subscription_plan)
      .replaceAll("{expiry_date}", formatDate(biz.subscription_end_date));
    return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
  };

  const renderBusinessTable = (
    rows: Array<AdminBusinessSummary & { daysRemaining: number }>,
    emptyTitle: string
  ) => (
    <Card className="rounded-2xl border-[#EAE5EF] bg-white overflow-hidden">
      <CardContent className="p-0 md:p-0">
        <Table wrapperClassName="border-0 rounded-none" className="min-w-[840px]">
          <TableHeader>
            <TableRow className="bg-[#FAFAFC] hover:bg-[#FAFAFC]">
              <TableHead className="h-11 px-5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#716879] min-w-[240px]">
                Business
              </TableHead>
              <TableHead className="h-11 px-4 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#716879] whitespace-nowrap">
                Current Plan
              </TableHead>
              <TableHead className="h-11 px-4 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#716879] whitespace-nowrap">
                Expiry Date
              </TableHead>
              <TableHead className="h-11 px-4 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#716879] whitespace-nowrap">
                Status
              </TableHead>
              <TableHead className="h-11 px-5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#716879] text-right whitespace-nowrap">
                Actions
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={5} className="text-center py-12 px-5 text-xs text-[#716879]">
                  <CheckCircle2 className="w-7 h-7 text-emerald-500 mx-auto mb-2" />
                  <p className="font-medium text-[#342A3E]">{emptyTitle}</p>
                </TableCell>
              </TableRow>
            ) : (
              rows.map((biz) => (
                <TableRow key={biz.id}>
                  <TableCell className="px-5 py-4 align-middle">
                    <div className="space-y-0.5 min-w-0">
                      <Link
                        href={`/super-admin/businesses/${biz.id}`}
                        className="font-semibold text-sm text-[#18121F] hover:text-[#581C87] transition-colors block leading-snug"
                      >
                        {biz.name}
                      </Link>
                      <span className="text-xs text-[#716879] block leading-snug">
                        {biz.owner_name} • <span className="tabular-nums">{biz.phone}</span>
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="px-4 py-4 align-middle whitespace-nowrap">
                    <Badge className="px-2.5 py-1 text-[11px] font-semibold bg-[#F3EFF7] text-[#581C87] border border-[#E5DAF1]">
                      {biz.subscription_plan}
                    </Badge>
                  </TableCell>
                  <TableCell className="px-4 py-4 align-middle whitespace-nowrap text-[13px] font-medium text-[#18121F] tabular-nums">
                    {formatDate(biz.subscription_end_date)}
                  </TableCell>
                  <TableCell className="px-4 py-4 align-middle whitespace-nowrap">
                    <Badge
                      variant={
                        biz.daysRemaining < 0
                          ? "destructive"
                          : biz.daysRemaining <= reminderWindow
                            ? "warning"
                            : "success"
                      }
                      className="px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap"
                    >
                      {biz.daysRemaining < 0
                        ? `Expired ${Math.abs(biz.daysRemaining)}d ago`
                        : `Expires in ${biz.daysRemaining}d`}
                    </Badge>
                  </TableCell>
                  <TableCell className="px-5 py-4 align-middle text-right whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-2 flex-nowrap">
                      <a
                        href={getWhatsAppUrl(biz)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex"
                      >
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 px-3 rounded-lg text-xs font-semibold gap-1.5 border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50 hover:border-emerald-300"
                        >
                          <MessageCircle className="w-3.5 h-3.5 shrink-0" /> Alert
                        </Button>
                      </a>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openActionModal(biz, "plan_change")}
                        className="h-8 px-3 rounded-lg text-xs font-semibold gap-1.5 border-[#E5DAF1] bg-white text-[#581C87] hover:bg-[#F3EFF7]"
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5 shrink-0" /> Change Plan
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => openActionModal(biz, "renewal")}
                        className="h-8 px-3.5 rounded-lg text-xs font-semibold gap-1.5 bg-[#581C87] hover:bg-[#3B0764] text-white shadow-xs"
                      >
                        <RefreshCw className="w-3.5 h-3.5 shrink-0" /> Renew
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );

  return (
    <div className="space-y-6">
      {/* Page Title & Export Control */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-[#18121F]">
            SaaS Subscription Renewals
          </h1>
          <p className="mt-1.5 text-sm text-[#716879] leading-relaxed max-w-2xl">
            Manage upcoming renewals, expired subscriptions, plan upgrades, and non-destructive subscription history.
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={() => setExportOpen(true)}
          className="h-9 px-3.5 rounded-lg text-xs font-semibold gap-2 border-[#EAE5EF] bg-white text-[#18121F] hover:bg-[#FAF7FC] hover:border-[#D9CCE6] shrink-0 w-full sm:w-auto justify-center"
        >
          <Download className="w-3.5 h-3.5 shrink-0 text-[#581C87]" /> Export Subscriptions
        </Button>
      </div>

      {notice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800 flex items-center gap-2.5"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          <span>{notice}</span>
        </div>
      )}

      {/* Summary Statistics Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="rounded-2xl border-amber-200/90 bg-amber-50/40 min-h-[96px] flex flex-col justify-center">
          <CardContent className="p-5 sm:p-6 md:p-6 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-amber-900">
                Upcoming ({reminderWindow}d Window)
              </div>
              <div className="mt-2 text-[28px] leading-none font-bold tabular-nums text-amber-950">
                {upcomingList.length}
              </div>
            </div>
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-100/80 border border-amber-200/80 text-amber-700">
              <CalendarClock className="w-5 h-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-rose-200/90 bg-rose-50/40 min-h-[96px] flex flex-col justify-center">
          <CardContent className="p-5 sm:p-6 md:p-6 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-rose-900">
                Expired Subscriptions
              </div>
              <div className="mt-2 text-[28px] leading-none font-bold tabular-nums text-rose-950">
                {expiredList.length}
              </div>
            </div>
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-rose-100/80 border border-rose-200/80 text-rose-700">
              <AlertTriangle className="w-5 h-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-[#EAE5EF] bg-white min-h-[96px] flex flex-col justify-center">
          <CardContent className="p-5 sm:p-6 md:p-6 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#716879]">
                Subscription History Records
              </div>
              <div className="mt-2 text-[28px] leading-none font-bold tabular-nums text-[#581C87]">
                {subscriptions.length}
              </div>
            </div>
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#F3EFF7] border border-[#E5DAF1] text-[#9333EA]">
              <History className="w-5 h-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-[#EAE5EF] bg-white p-12 text-center text-xs text-[#716879] flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-[#581C87]" /> Loading renewals...
        </div>
      ) : (
        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
          <div className="w-full overflow-x-auto pb-1">
            <TabsList className="flex-nowrap w-max bg-[#F3EFF7] border border-[#EAE5EF] p-1 gap-1">
              <TabsTrigger
                value="upcoming"
                className="h-9 px-3.5 text-xs"
                badge={
                  <span className="rounded-full bg-amber-100 text-amber-800 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums">
                    {upcomingList.length}
                  </span>
                }
              >
                Upcoming Renewals
              </TabsTrigger>
              <TabsTrigger
                value="expired"
                className="h-9 px-3.5 text-xs"
                badge={
                  <span className="rounded-full bg-rose-100 text-rose-800 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums">
                    {expiredList.length}
                  </span>
                }
              >
                Expired Subscriptions
              </TabsTrigger>
              <TabsTrigger
                value="all"
                className="h-9 px-3.5 text-xs"
                badge={
                  <span className="rounded-full bg-[#E9E0F2] text-[#581C87] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums">
                    {activePortfolioBusinesses.length}
                  </span>
                }
              >
                All Active Businesses
              </TabsTrigger>
              <TabsTrigger
                value="history"
                className="h-9 px-3.5 text-xs"
                badge={
                  <span className="rounded-full bg-[#E9E0F2] text-[#581C87] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums">
                    {subscriptions.length}
                  </span>
                }
              >
                Renewal History
              </TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="upcoming">
            {renderBusinessTable(
              upcomingList,
              `No businesses expiring in the next ${reminderWindow} days.`
            )}
          </TabsContent>

          <TabsContent value="expired">
            {renderBusinessTable(expiredList, "No expired business subscriptions right now.")}
          </TabsContent>

          <TabsContent value="all">
            {renderBusinessTable(
              activePortfolioBusinesses.map((b) => {
                const endMs = b.subscription_end_date
                  ? new Date(`${b.subscription_end_date}T23:59:59Z`).getTime()
                  : nowMs;
                return {
                  ...b,
                  daysRemaining: Math.ceil((endMs - nowMs) / (1000 * 60 * 60 * 24)),
                };
              }),
              "No registered businesses found."
            )}
          </TabsContent>

          <TabsContent value="history">
            <Card className="rounded-2xl border-[#EAE5EF] bg-white overflow-hidden">
              <CardContent className="p-0 md:p-0">
                <Table wrapperClassName="border-0 rounded-none" className="min-w-[820px]">
                  <TableHeader>
                    <TableRow className="bg-[#FAFAFC] hover:bg-[#FAFAFC]">
                      <TableHead className="h-11 px-5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#716879] min-w-[200px]">
                        Business
                      </TableHead>
                      <TableHead className="h-11 px-4 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#716879] whitespace-nowrap">
                        Plan
                      </TableHead>
                      <TableHead className="h-11 px-4 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#716879] whitespace-nowrap">
                        Action
                      </TableHead>
                      <TableHead className="h-11 px-4 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#716879] whitespace-nowrap">
                        Start Date
                      </TableHead>
                      <TableHead className="h-11 px-4 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#716879] whitespace-nowrap">
                        Expiry Date
                      </TableHead>
                      <TableHead className="h-11 px-4 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#716879] whitespace-nowrap">
                        Amount
                      </TableHead>
                      <TableHead className="h-11 px-5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#716879] whitespace-nowrap">
                        Status
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {subscriptions.length === 0 ? (
                      <TableRow className="hover:bg-transparent">
                        <TableCell colSpan={7} className="text-center py-12 px-5 text-xs text-[#716879]">
                          No subscription history records yet.
                        </TableCell>
                      </TableRow>
                    ) : (
                      subscriptions.map((sub) => (
                        <TableRow key={sub.id}>
                          <TableCell className="px-5 py-4 align-middle">
                            <Link
                              href={`/super-admin/businesses/${sub.business_id}`}
                              className="text-sm font-semibold text-[#18121F] hover:text-[#581C87] transition-colors"
                            >
                              {sub.business_name || sub.business_id}
                            </Link>
                          </TableCell>
                          <TableCell className="px-4 py-4 align-middle whitespace-nowrap">
                            <Badge className="px-2.5 py-1 text-[11px] font-semibold bg-[#F3EFF7] text-[#581C87] border border-[#E5DAF1]">
                              {sub.plan_name}
                            </Badge>
                          </TableCell>
                          <TableCell className="px-4 py-4 align-middle whitespace-nowrap text-xs capitalize text-[#716879]">
                            {(sub.action_type || "initial").replace("_", " ")}
                          </TableCell>
                          <TableCell className="px-4 py-4 align-middle whitespace-nowrap text-[13px] text-[#18121F] tabular-nums">
                            {sub.start_date ? formatDate(sub.start_date) : "—"}
                          </TableCell>
                          <TableCell className="px-4 py-4 align-middle whitespace-nowrap text-[13px] text-[#18121F] tabular-nums">
                            {formatDate(sub.current_period_end)}
                          </TableCell>
                          <TableCell className="px-4 py-4 align-middle whitespace-nowrap text-[13px] font-bold text-[#18121F] tabular-nums">
                            {sub.billing_amount ? formatCurrency(sub.billing_amount) : "—"}
                          </TableCell>
                          <TableCell className="px-5 py-4 align-middle whitespace-nowrap">
                            <Badge
                              variant={
                                sub.status === "active"
                                  ? "success"
                                  : sub.status === "renewed"
                                    ? "secondary"
                                    : "warning"
                              }
                              className="px-2.5 py-1 text-[11px] font-semibold capitalize"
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
        </Tabs>
      )}

      {/* Renew / Change Plan Modal */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogHeader>
          <DialogTitle className="text-[#18121F]">
            {modalMode === "plan_change" ? "Change SaaS Plan" : "Renew SaaS Subscription"}
          </DialogTitle>
          <DialogDescription className="text-[#716879]">
            {selectedBiz
              ? `Create a new subscription cycle for ${selectedBiz.name}. Previous records remain preserved in Renewal History.`
              : ""}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmitRenewal} className="space-y-4">
          {modalError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {modalError}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">SaaS Plan</label>
              <select
                className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs"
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
                {plans.map((p) => (
                  <option key={p.id} value={p.name}>
                    {p.name} ({formatCurrency(p.price)})
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Renewal Amount (₹)</label>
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
            Record completed SaaS payment invoice simultaneously
          </label>

          {renewForm.recordPayment && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#18121F]">Method</label>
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

          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#18121F]">Notes (Optional)</label>
            <Input
              placeholder="e.g. Annual upgrade approved"
              value={renewForm.notes}
              onChange={(e) => setRenewForm({ ...renewForm, notes: e.target.value })}
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={submitting}
              className="bg-[#581C87] hover:bg-[#3B0764] text-white"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : null}
              {modalMode === "plan_change" ? "Apply Plan Change" : "Confirm Renewal"}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      <ExportDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        scope="platform"
        module="saas_subscriptions"
        title="Export Subscriptions & Renewals"
        description="Download current subscriptions, upcoming renewals, expired tenants, or complete subscription history."
        totalCount={subscriptions.length}
        filteredCount={upcomingList.length + expiredList.length}
        enableDateRange
        presets={[
          {
            value: "history",
            label: "Full Subscription History",
            description: "All initial, renewal, and plan-change billing periods",
            statusFilterOverride: "history",
          },
          {
            value: "upcoming",
            label: "Upcoming Renewals",
            description: `Businesses expiring within ${reminderWindow} days`,
            statusFilterOverride: "upcoming",
          },
          {
            value: "expired",
            label: "Expired Subscriptions",
            description: "Businesses past their subscription expiry date",
            statusFilterOverride: "expired",
          },
          {
            value: "current",
            label: "All Current Subscriptions",
            description: "Active subscription dates for all registered businesses",
            statusFilterOverride: "current",
          },
        ]}
        buildPayload={({ dateFrom, dateTo, selectedPreset }) => ({
          statusFilter: selectedPreset?.statusFilterOverride || "history",
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
        })}
      />
    </div>
  );
}
