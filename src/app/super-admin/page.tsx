"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { formatCurrency, formatDate } from "@/lib/utils";
import {
  Building2,
  Receipt,
  CalendarClock,
  TrendingUp,
  Plus,
  ArrowUpRight,
  Clock,
  CheckCircle2,
  QrCode,
  Loader2,
  Activity,
  BarChart3,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { MiniBarChart, DonutChart } from "@/components/ui/analytics-charts";
import { ReportsCenterDialog } from "@/components/exports/reports-center-dialog";
import type { ActivityLog, SaaSPayment, SaaSPlan } from "@/types";

interface OverviewResponse {
  metrics: {
    totalBusinesses: number;
    activeBusinesses: number;
    trialBusinesses: number;
    expiredBusinesses: number;
    suspendedBusinesses: number;
    estimatedMRR: number;
    totalFeesCollected: number;
    completedInvoicesCount: number;
    pendingPaymentsCount: number;
    pendingFeesAmount: number;
    upcomingRenewalsCount: number;
    reminderWindowDays: number;
    attendanceEnabledCount: number;
    qrAttendanceCount: number;
  };
  subscriptionOverview: Array<{ label: string; value: number; color: string }>;
  revenueChart: Array<{ label: string; value: number }>;
  upcomingRenewals: Array<{
    id: string;
    name: string;
    category: string;
    plan: string;
    expiryDate: string;
    daysRemaining: number;
    status: string;
    phone: string;
  }>;
  recentActivity: ActivityLog[];
}

interface SimpleBusinessOption {
  id: string;
  name: string;
  subscription_plan: string;
}

export default function SuperAdminDashboardPage() {
  const router = useRouter();
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [businesses, setBusinesses] = useState<SimpleBusinessOption[]>([]);
  const [plans, setPlans] = useState<SaaSPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [recordPaymentOpen, setRecordPaymentOpen] = useState(false);
  const [reportsOpen, setReportsOpen] = useState(false);
  const [submittingPayment, setSubmittingPayment] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  const [saasPayForm, setSaasPayForm] = useState<{
    businessId: string;
    amount: number;
    paymentMethod: SaaSPayment["payment_method"];
    status: SaaSPayment["status"];
    referenceNo: string;
    paidAt: string;
    notes: string;
  }>({
    businessId: "",
    amount: 1999,
    paymentMethod: "upi",
    status: "completed",
    referenceNo: "",
    paidAt: new Date().toISOString().slice(0, 10),
    notes: "",
  });

  const loadDashboard = useCallback(async () => {
    setError(null);
    try {
      const [overviewRes, bizRes, planRes] = await Promise.all([
        fetch("/api/admin/overview", { cache: "no-store" }),
        fetch("/api/admin/businesses", { cache: "no-store" }),
        fetch("/api/admin/saas-plans", { cache: "no-store" }),
      ]);

      if (!overviewRes.ok) {
        throw new Error("Could not load Super Admin dashboard metrics.");
      }
      const overviewData: OverviewResponse = await overviewRes.json();
      setOverview(overviewData);

      if (bizRes.ok) {
        const bizData = await bizRes.json();
        const list: SimpleBusinessOption[] = Array.isArray(bizData?.businesses)
          ? bizData.businesses
          : [];
        setBusinesses(list);
        if (list.length > 0) {
          setSaasPayForm((prev) => ({
            ...prev,
            businessId: prev.businessId || list[0].id,
          }));
        }
      }

      if (planRes.ok) {
        const planData = await planRes.json();
        if (Array.isArray(planData?.plans)) {
          setPlans(planData.plans);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load dashboard.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadDashboard();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadDashboard]);

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setPaymentError(null);
    if (!saasPayForm.businessId || saasPayForm.amount <= 0) {
      setPaymentError("Please choose a business and enter a valid amount.");
      return;
    }

    setSubmittingPayment(true);
    try {
      const res = await fetch("/api/admin/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId: saasPayForm.businessId,
          amount: Number(saasPayForm.amount),
          paymentMethod: saasPayForm.paymentMethod,
          status: saasPayForm.status,
          referenceNo: saasPayForm.referenceNo,
          paidAt: saasPayForm.paidAt ? `${saasPayForm.paidAt}T12:00:00Z` : undefined,
          notes: saasPayForm.notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPaymentError(data?.error || "Could not record SaaS payment.");
        return;
      }

      window.dispatchEvent(new Event("waikora:admin-updated"));
      setRecordPaymentOpen(false);
      setSaasPayForm((prev) => ({
        ...prev,
        referenceNo: "",
        notes: "",
      }));
      await loadDashboard();
    } catch {
      setPaymentError("Network error while recording payment.");
    } finally {
      setSubmittingPayment(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-10 w-64 rounded-lg bg-white border border-[#EAE5EF] animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-xl bg-white border border-[#EAE5EF] animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 h-64 rounded-xl bg-white border border-[#EAE5EF] animate-pulse" />
          <div className="h-64 rounded-xl bg-white border border-[#EAE5EF] animate-pulse" />
        </div>
      </div>
    );
  }

  const metrics = overview?.metrics;

  return (
    <div className="space-y-6">
      {/* Header & Quick Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-bold tracking-tight text-[#18121F]">
              Super Admin Dashboard
            </h1>
            <Badge className="text-[11px] bg-[#581C87] text-white border-0">
              Platform Overview
            </Badge>
          </div>
          <p className="text-sm text-[#716879] mt-0.5">
            Live SaaS subscription revenue, registered business health, and renewal alerts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setReportsOpen(true)}
            className="w-full sm:w-auto text-xs gap-1.5 border-[#EAE5EF] text-[#18121F]"
          >
            <BarChart3 className="w-3.5 h-3.5 text-[#581C87]" /> Platform Reports
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setPaymentError(null);
              setRecordPaymentOpen(true);
            }}
            className="w-full sm:w-auto text-xs gap-1.5 border-[#EAE5EF] text-[#581C87] hover:bg-[#F3EFF7]"
          >
            <Receipt className="w-3.5 h-3.5" /> Record SaaS Payment
          </Button>

          <Button
            size="sm"
            onClick={() => router.push("/super-admin/businesses/new")}
            className="w-full sm:w-auto text-xs gap-1.5 bg-[#581C87] hover:bg-[#3B0764] text-white shadow-sm"
          >
            <Plus className="w-3.5 h-3.5" /> Add Business
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {/* 4 Core KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="border-[#EAE5EF] bg-white hover:border-[#D8C9E8] transition">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#716879] uppercase tracking-wider">
                Total Businesses
              </span>
              <div className="h-8 w-8 rounded-lg bg-[#F3EFF7] text-[#581C87] flex items-center justify-center">
                <Building2 className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2 text-2xl font-bold text-[#18121F]">
              {metrics?.totalBusinesses ?? 0}
            </div>
            <div className="mt-1 text-xs text-[#716879]">
              <span className="text-emerald-600 font-semibold">
                {metrics?.activeBusinesses ?? 0} active
              </span>{" "}
              • {metrics?.trialBusinesses ?? 0} trial • {metrics?.suspendedBusinesses ?? 0} suspended
            </div>
          </CardContent>
        </Card>

        <Card className="border-[#EAE5EF] bg-white hover:border-[#D8C9E8] transition">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#716879] uppercase tracking-wider">
                Estimated MRR
              </span>
              <div className="h-8 w-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
                <TrendingUp className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2 text-2xl font-bold text-[#18121F]">
              {formatCurrency(metrics?.estimatedMRR ?? 0)}
            </div>
            <div className="mt-1 text-xs text-[#716879]">
              Active SaaS plans normalized monthly
            </div>
          </CardContent>
        </Card>

        <Card className="border-[#EAE5EF] bg-white hover:border-[#D8C9E8] transition">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#716879] uppercase tracking-wider">
                Total SaaS Fees Collected
              </span>
              <div className="h-8 w-8 rounded-lg bg-[#F3EFF7] text-[#9333EA] flex items-center justify-center">
                <ArrowUpRight className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2 text-2xl font-bold text-[#581C87]">
              {formatCurrency(metrics?.totalFeesCollected ?? 0)}
            </div>
            <div className="mt-1 text-xs text-[#716879]">
              {metrics?.completedInvoicesCount ?? 0} paid invoices
              {(metrics?.pendingPaymentsCount ?? 0) > 0 && (
                <span className="text-amber-700 font-medium">
                  {" "}
                  • {metrics?.pendingPaymentsCount} pending
                </span>
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="border-amber-200 bg-amber-50/30 hover:border-amber-300 transition">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-amber-900 uppercase tracking-wider">
                Upcoming Renewals
              </span>
              <div className="h-8 w-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center">
                <CalendarClock className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2 text-2xl font-bold text-amber-950">
              {metrics?.upcomingRenewalsCount ?? 0}
            </div>
            <div className="mt-1 text-xs text-amber-800">
              Due within {metrics?.reminderWindowDays ?? 15} days or expired
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Charts Row: SaaS Revenue Chart + Business Subscription Status Overview */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2 border-[#EAE5EF] bg-white">
          <CardHeader className="p-5 pb-2 flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-sm font-semibold text-[#18121F]">
                SaaS Revenue Chart
              </CardTitle>
              <CardDescription className="text-xs text-[#716879]">
                Recent completed platform subscription collections from server records.
              </CardDescription>
            </div>
            <Link
              href="/super-admin/payments"
              className="text-xs font-semibold text-[#581C87] hover:text-[#3B0764]"
            >
              View Payments →
            </Link>
          </CardHeader>
          <CardContent className="p-5 pt-2">
            {overview && overview.revenueChart.length > 0 ? (
              <MiniBarChart data={overview.revenueChart} color="#581C87" />
            ) : (
              <div className="py-12 text-center text-xs text-[#716879]">
                No completed SaaS payments recorded yet.
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="border-[#EAE5EF] bg-white">
          <CardHeader className="p-5 pb-2">
            <CardTitle className="text-sm font-semibold text-[#18121F]">
              Business Subscription Status Overview
            </CardTitle>
            <CardDescription className="text-xs text-[#716879]">
              Active, trial, expired, and suspended tenant accounts.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-5 pt-3 space-y-4">
            <DonutChart values={overview?.subscriptionOverview || []} />
            <div className="pt-3 border-t border-[#EAE5EF] flex items-center justify-between text-xs">
              <span className="text-[#716879] flex items-center gap-1.5">
                <QrCode className="w-3.5 h-3.5 text-[#9333EA]" />
                Attendance Adoption
              </span>
              <span className="font-semibold text-[#18121F]">
                {metrics?.attendanceEnabledCount ?? 0}/{metrics?.totalBusinesses ?? 0} enabled
                {(metrics?.qrAttendanceCount ?? 0) > 0
                  ? ` (${metrics?.qrAttendanceCount} QR)`
                  : ""}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Bottom Row: Upcoming Renewals Summary + Recent Activity (Latest 5) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2 border-[#EAE5EF] bg-white">
          <CardHeader className="p-5 pb-3 flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-sm font-semibold text-[#18121F]">
                Upcoming Renewals Summary
              </CardTitle>
              <CardDescription className="text-xs text-[#716879]">
                Businesses nearing subscription expiry or already overdue.
              </CardDescription>
            </div>
            <Link
              href="/super-admin/renewals"
              className="text-xs font-semibold text-[#581C87] hover:text-[#3B0764]"
            >
              Manage Renewals →
            </Link>
          </CardHeader>
          <CardContent className="p-5 pt-0">
            {overview && overview.upcomingRenewals.length > 0 ? (
              <div className="divide-y divide-[#EAE5EF]">
                {overview.upcomingRenewals.map((item) => {
                  const isOverdue = item.daysRemaining < 0;
                  return (
                    <Link
                      key={item.id}
                      href={`/super-admin/businesses/${item.id}`}
                      className="flex items-center justify-between gap-3 py-3 px-2 -mx-2 rounded-lg hover:bg-[#FAFAFC] transition"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-sm text-[#18121F] truncate">
                            {item.name}
                          </span>
                          <Badge
                            variant={isOverdue ? "destructive" : "warning"}
                            className="text-[10px]"
                          >
                            {isOverdue
                              ? `Expired ${Math.abs(item.daysRemaining)}d ago`
                              : `Expires in ${item.daysRemaining}d`}
                          </Badge>
                        </div>
                        <div className="text-xs text-[#716879] mt-0.5">
                          Plan: <strong className="text-[#18121F]">{item.plan}</strong> • Valid till{" "}
                          {formatDate(item.expiryDate)}
                        </div>
                      </div>
                      <span className="text-xs font-semibold text-[#581C87] shrink-0">
                        Open →
                      </span>
                    </Link>
                  );
                })}
              </div>
            ) : (
              <div className="py-10 text-center space-y-1.5">
                <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
                <div className="text-sm font-medium text-[#18121F]">
                  All active subscriptions are healthy
                </div>
                <p className="text-xs text-[#716879]">
                  No businesses are expiring in the next {metrics?.reminderWindowDays ?? 15} days.
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="border-[#EAE5EF] bg-white">
          <CardHeader className="p-5 pb-3 flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-sm font-semibold text-[#18121F] flex items-center gap-1.5">
                <Activity className="w-4 h-4 text-[#9333EA]" />
                Recent Activity
              </CardTitle>
              <CardDescription className="text-xs text-[#716879]">
                Latest 5 platform actions
              </CardDescription>
            </div>
            <Link
              href="/super-admin/settings"
              className="text-xs font-semibold text-[#581C87] hover:text-[#3B0764]"
            >
              Audit Logs
            </Link>
          </CardHeader>
          <CardContent className="p-5 pt-0">
            {overview && overview.recentActivity.length > 0 ? (
              <div className="space-y-3">
                {overview.recentActivity.slice(0, 5).map((log) => (
                  <div
                    key={log.id}
                    className="rounded-lg border border-[#EAE5EF] bg-[#FAFAFC] p-3 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#18121F] truncate">
                        {log.action}
                      </span>
                      <span className="text-[10px] text-[#716879] whitespace-nowrap inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {formatDate(log.created_at)}
                      </span>
                    </div>
                    <p className="text-[#716879] leading-relaxed">{log.description}</p>
                    <div className="text-[10px] text-[#9b93a3]">By {log.user_name}</div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-10 text-center text-xs text-[#716879]">
                No recent platform activity recorded yet.
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Record SaaS Payment Modal */}
      <Dialog open={recordPaymentOpen} onOpenChange={setRecordPaymentOpen}>
        <DialogHeader>
          <DialogTitle className="text-[#18121F]">Record SaaS Payment</DialogTitle>
          <DialogDescription className="text-[#716879]">
            Log a platform subscription payment received from a tenant business.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleRecordPayment} className="space-y-4">
          {paymentError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {paymentError}
            </div>
          )}

          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#18121F]">Business *</label>
            <select
              required
              className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
              value={saasPayForm.businessId}
              onChange={(e) => setSaasPayForm({ ...saasPayForm, businessId: e.target.value })}
            >
              {businesses.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.subscription_plan})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Amount (₹) *</label>
              <Input
                type="number"
                min={1}
                required
                value={saasPayForm.amount}
                onChange={(e) =>
                  setSaasPayForm({ ...saasPayForm, amount: Number(e.target.value) })
                }
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Payment Status</label>
              <select
                className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
                value={saasPayForm.status}
                onChange={(e) =>
                  setSaasPayForm({
                    ...saasPayForm,
                    status: e.target.value as SaaSPayment["status"],
                  })
                }
              >
                <option value="completed">Completed (Paid)</option>
                <option value="pending">Pending</option>
                <option value="failed">Failed</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Payment Method</label>
              <select
                className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
                value={saasPayForm.paymentMethod}
                onChange={(e) =>
                  setSaasPayForm({
                    ...saasPayForm,
                    paymentMethod: e.target.value as SaaSPayment["payment_method"],
                  })
                }
              >
                <option value="upi">UPI</option>
                <option value="bank_transfer">Bank Transfer / NEFT</option>
                <option value="razorpay">Razorpay</option>
                <option value="cash">Cash</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Payment Date</label>
              <Input
                type="date"
                value={saasPayForm.paidAt}
                onChange={(e) => setSaasPayForm({ ...saasPayForm, paidAt: e.target.value })}
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#18121F]">
              Transaction / UTR Reference
            </label>
            <Input
              placeholder="e.g. UTR-98124981"
              value={saasPayForm.referenceNo}
              onChange={(e) => setSaasPayForm({ ...saasPayForm, referenceNo: e.target.value })}
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#18121F]">Notes (Optional)</label>
            <Input
              placeholder="e.g. Quarterly renewal invoice"
              value={saasPayForm.notes}
              onChange={(e) => setSaasPayForm({ ...saasPayForm, notes: e.target.value })}
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setRecordPaymentOpen(false)}
              disabled={submittingPayment}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={submittingPayment}
              className="bg-[#581C87] hover:bg-[#3B0764] text-white"
            >
              {submittingPayment ? (
                <>
                  <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> Saving...
                </>
              ) : (
                "Save SaaS Payment"
              )}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      <ReportsCenterDialog
        open={reportsOpen}
        onOpenChange={setReportsOpen}
        scope="platform"
      />
    </div>
  );
}
