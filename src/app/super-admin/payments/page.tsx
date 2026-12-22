"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { formatCurrency, formatDate } from "@/lib/utils";
import {
  Receipt,
  Search,
  Plus,
  Download,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Loader2,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
const ExportDialog = dynamic(
  () => import("@/components/exports/export-dialog").then((m) => m.ExportDialog),
  { ssr: false }
);
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { PaginationBar } from "@/components/ui/pagination-bar";
import { TableSkeleton } from "@/components/ui/skeleton";
import { StatCard } from "@/components/ui/stat-card";
import { AnimatedNumber, MotionFadeIn } from "@/components/ui/motion-primitives";
import { useToast } from "@/components/ui/toast";
import { toast as sonnerToast } from "sonner";
import { celebratePayment } from "@/lib/celebrate";
import type { SaaSPayment } from "@/types";

interface BusinessOption {
  id: string;
  name: string;
  subscription_plan: string;
}

export default function SuperAdminPaymentsPage() {
  const { toast } = useToast();
  const [payments, setPayments] = useState<SaaSPayment[]>([]);
  const [businesses, setBusinesses] = useState<BusinessOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | "completed" | "pending" | "failed">("all");
  const [methodFilter, setMethodFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const [recordOpen, setRecordOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [receiptPayment, setReceiptPayment] = useState<SaaSPayment | null>(null);
  const [failTarget, setFailTarget] = useState<SaaSPayment | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 12;

  const [form, setForm] = useState<{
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

  const loadData = useCallback(async () => {
    setError(null);
    try {
      const [payRes, bizRes] = await Promise.all([
        fetch("/api/admin/payments", { cache: "no-store" }),
        fetch("/api/admin/businesses", { cache: "no-store" }),
      ]);
      if (!payRes.ok) throw new Error("Failed to load SaaS payments.");
      const payData = await payRes.json();
      setPayments(Array.isArray(payData?.payments) ? payData.payments : []);

      if (bizRes.ok) {
        const bizData = await bizRes.json();
        const list: BusinessOption[] = Array.isArray(bizData?.businesses)
          ? bizData.businesses
          : [];
        setBusinesses(list);
        if (list.length > 0) {
          setForm((prev) => ({ ...prev, businessId: prev.businessId || list[0].id }));
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load payments.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadData();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadData]);

  const metrics = useMemo(() => {
    let completedTotal = 0;
    let completedCount = 0;
    let pendingTotal = 0;
    let pendingCount = 0;
    let failedCount = 0;

    for (const p of payments) {
      if (p.status === "completed") {
        completedTotal += p.amount;
        completedCount++;
      } else if (p.status === "pending") {
        pendingTotal += p.amount;
        pendingCount++;
      } else if (p.status === "failed") {
        failedCount++;
      }
    }
    return {
      completedTotal,
      completedCount,
      pendingTotal,
      pendingCount,
      failedCount,
      totalCount: payments.length,
    };
  }, [payments]);

  const filtered = useMemo(() => {
    return payments.filter((p) => {
      if (statusFilter !== "all" && p.status !== statusFilter) return false;
      if (methodFilter !== "all" && p.payment_method !== methodFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = [
          p.business_name,
          p.invoice_number,
          p.reference_no || "",
          p.plan_name || "",
          p.notes || "",
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [payments, statusFilter, methodFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedPayments = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, safePage]);

  const hasActiveFilters =
    statusFilter !== "all" || methodFilter !== "all" || searchQuery.trim().length > 0;

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!form.businessId || form.amount <= 0) {
      setFormError("Please select a business and enter a valid amount.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/admin/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId: form.businessId,
          amount: Number(form.amount),
          paymentMethod: form.paymentMethod,
          status: form.status,
          referenceNo: form.referenceNo,
          paidAt: form.paidAt ? `${form.paidAt}T12:00:00Z` : undefined,
          notes: form.notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data?.error || "Could not record payment.");
        return;
      }
      window.dispatchEvent(new Event("memsubs:admin-updated"));
      setRecordOpen(false);
      celebratePayment();
      sonnerToast.success("Payment saved ✅", {
        description: `${formatCurrency(Number(form.amount))} saved successfully.`,
      });
      setForm((prev) => ({ ...prev, referenceNo: "", notes: "" }));
      await loadData();
    } catch {
      setFormError("Network error recording SaaS payment.");
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (paymentId: string, status: SaaSPayment["status"]) => {
    setUpdatingId(paymentId);
    try {
      const res = await fetch("/api/admin/payments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentId, status }),
      });
      if (res.ok) {
        window.dispatchEvent(new Event("memsubs:admin-updated"));
        if (status === "completed") {
          celebratePayment();
          sonnerToast.success("Payment saved ✅", { description: "Invoice marked as paid." });
        } else {
          sonnerToast.info("Payment marked failed");
        }
        await loadData();
      } else {
        toast({ variant: "error", title: "Could not update payment status" });
      }
    } finally {
      setUpdatingId(null);
      setFailTarget(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <PageHeader
        icon={<Receipt className="w-5 h-5" />}
        title="SaaS Payments & Invoices"
        description="Track platform subscription collections, pending invoices, and payment receipts."
        actions={
          <>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setExportOpen(true)}
              className="text-xs gap-1.5 border-[#E5DAF1] hover:border-[#C9B0E3]"
            >
              <Download className="w-3.5 h-3.5" /> Export (Excel / CSV)
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setFormError(null);
                setRecordOpen(true);
              }}
              className="text-xs gap-1.5 bg-[#581C87] hover:bg-[#3B0764] text-white shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" /> Record SaaS Payment
            </Button>
          </>
        }
      />

      {/* Isolation notice */}
      <div className="rounded-xl border border-[#E5DAF1] border-l-4 border-l-[#581C87] bg-[#F8F5FC] px-4 py-3 flex items-center gap-2.5 text-xs text-[#4C1D95] shadow-2xs">
        <ShieldCheck className="w-4 h-4 shrink-0 text-[#581C87]" />
        <span>
          <strong className="font-semibold text-[#3B0764]">SaaS Billing Ledger:</strong> Records here reflect MemSubs platform subscription fees only and remain strictly isolated from tenant member payments.
        </span>
      </div>

      {/* KPI Summary */}
      <MotionFadeIn delay={0.05}>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
          <StatCard
            label="Total Collected"
            value={
              <AnimatedNumber
                value={metrics.completedTotal}
                formatter={formatCurrency}
                className="text-[#581C87]"
              />
            }
            icon={<CheckCircle2 className="w-5 h-5" />}
            tone="emerald"
            progressPercent={
              metrics.totalCount > 0 ? (metrics.completedCount / metrics.totalCount) * 100 : 0
            }
            subtitle={`${metrics.completedCount} completed payment(s)`}
          />

          <StatCard
            label="Pending Payments"
            value={<AnimatedNumber value={metrics.pendingTotal} formatter={formatCurrency} />}
            icon={<Clock className="w-5 h-5" />}
            tone={metrics.pendingCount > 0 ? "amber" : "brand"}
            subtitle={`${metrics.pendingCount} awaiting confirmation`}
          />

          <StatCard
            label="Failed Transactions"
            value={
              <AnimatedNumber
                value={metrics.failedCount}
                className={metrics.failedCount > 0 ? "text-rose-700" : "text-[#18121F]"}
              />
            }
            icon={<AlertTriangle className="w-5 h-5" />}
            tone={metrics.failedCount > 0 ? "rose" : "brand"}
            subtitle="Marked as failed"
          />

          <StatCard
            label="Total SaaS Invoices"
            value={<AnimatedNumber value={metrics.totalCount} />}
            icon={<Receipt className="w-5 h-5" />}
            tone="brand"
            subtitle="All platform billing records"
          />
        </div>
      </MotionFadeIn>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
          {error}
        </div>
      )}

      {/* Unified Filters + Payments Table */}
      <Card className="border-[#E6DDF0] bg-white overflow-hidden">
        <div className="p-4 bg-[#FCFBFD] border-b border-[#EAE5EF] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <Tabs
            value={statusFilter}
            onValueChange={(v) => {
              setStatusFilter(v as "all" | "completed" | "pending" | "failed");
              setCurrentPage(1);
            }}
            className="w-auto space-y-0"
          >
            <TabsList>
              <TabsTrigger value="all" className="text-xs">
                All ({metrics.totalCount})
              </TabsTrigger>
              <TabsTrigger value="completed" className="text-xs">
                Completed ({metrics.completedCount})
              </TabsTrigger>
              <TabsTrigger value="pending" className="text-xs">
                Pending ({metrics.pendingCount})
              </TabsTrigger>
              <TabsTrigger value="failed" className="text-xs">
                Failed ({metrics.failedCount})
              </TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1">
              <Search className="w-4 h-4 text-[#5F5768] absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                placeholder="Search business, invoice, UTR..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                className="pl-9 h-10 sm:h-9 text-xs bg-white border-[#E5DAF1]"
              />
            </div>

            <select
              aria-label="Filter by payment method"
              value={methodFilter}
              onChange={(e) => {
                setMethodFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="h-10 sm:h-9 rounded-lg border border-[#E5DAF1] bg-white px-3 text-xs font-medium text-[#18121F] focus:outline-none focus:ring-2 focus:ring-[#A855F7]/30"
            >
              <option value="all">All Methods</option>
              <option value="upi">UPI</option>
              <option value="bank_transfer">Bank Transfer</option>
              <option value="razorpay">Razorpay</option>
              <option value="cash">Cash</option>
            </select>
          </div>
        </div>

        <CardContent className="p-0">
          {loading ? (
            <div className="p-4">
              <TableSkeleton rows={6} columns={7} />
            </div>
          ) : (
            <>
              <div className="divide-y divide-[#EAE5EF] lg:hidden">
                {filtered.length === 0 ? (
                  <EmptyState
                    icon={<Receipt className="w-6 h-6" />}
                    title={
                      hasActiveFilters ? "No SaaS payments match your filters" : "No SaaS payments yet"
                    }
                    description={
                      hasActiveFilters
                        ? "Try clearing your search or status filter."
                        : "Record your first platform subscription payment to track collections."
                    }
                    actionLabel={hasActiveFilters ? "Clear Filters" : "Record SaaS Payment"}
                    onAction={() => {
                      if (hasActiveFilters) {
                        setStatusFilter("all");
                        setMethodFilter("all");
                        setSearchQuery("");
                        setCurrentPage(1);
                      } else {
                        setFormError(null);
                        setRecordOpen(true);
                      }
                    }}
                  />
                ) : (
                  paginatedPayments.map((p) => (
                    <div key={p.id} className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <Link
                            href={`/super-admin/businesses/${p.business_id}`}
                            className="text-sm font-semibold text-[#18121F] hover:text-[#581C87] block truncate"
                          >
                            {p.business_name}
                          </Link>
                          <div className="text-[11px] font-mono text-[#5F5768]">
                            {p.invoice_number} • {formatDate(p.paid_at)}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-sm font-bold text-[#581C87]">
                            {formatCurrency(p.amount)}
                          </div>
                          <Badge
                            variant={
                              p.status === "completed"
                                ? "success"
                                : p.status === "pending"
                                  ? "warning"
                                  : "destructive"
                            }
                            className="text-[10px] capitalize gap-1 mt-0.5"
                          >
                            {p.status}
                          </Badge>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5F5768]">
                        <span>
                          {p.plan_name || "—"} •{" "}
                          <span className="uppercase">{p.payment_method.replace("_", " ")}</span>
                        </span>
                        <span className="font-mono text-[11px]">{p.reference_no || "—"}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {p.status === "pending" && (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={updatingId === p.id}
                              onClick={() => handleStatusChange(p.id, "completed")}
                              className="h-9 px-3 text-xs border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Mark Paid
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={updatingId === p.id}
                              onClick={() => setFailTarget(p)}
                              aria-label="Mark payment failed"
                              className="h-9 px-3 text-xs border-rose-200 text-rose-700 hover:bg-rose-50"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                            </Button>
                          </>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setReceiptPayment(p)}
                          className="h-9 px-3 text-xs border-[#EAE5EF]"
                        >
                          <Receipt className="w-3.5 h-3.5 mr-1" /> Receipt
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="hidden lg:block">
                <Table embedded>
                  <TableHeader>
                    <TableRow className="hover:bg-[#F6F3FA]">
                      <TableHead className="text-[11px]">Invoice</TableHead>
                      <TableHead className="text-[11px]">Business</TableHead>
                      <TableHead className="text-[11px]">Plan</TableHead>
                      <TableHead className="text-[11px]">Method & Reference</TableHead>
                      <TableHead className="text-[11px]">Date</TableHead>
                      <TableHead className="text-[11px]">Status</TableHead>
                      <TableHead className="text-[11px] text-right">Amount</TableHead>
                      <TableHead className="text-[11px] text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filtered.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={8} className="p-0">
                          <EmptyState
                            icon={<Receipt className="w-6 h-6" />}
                            title={
                              hasActiveFilters
                                ? "No SaaS payments match your filters"
                                : "No SaaS payments yet"
                            }
                            description={
                              hasActiveFilters
                                ? "Try clearing your search or status filter."
                                : "Record your first platform subscription payment to track collections."
                            }
                            actionLabel={hasActiveFilters ? "Clear Filters" : "Record SaaS Payment"}
                            onAction={() => {
                              if (hasActiveFilters) {
                                setStatusFilter("all");
                                setMethodFilter("all");
                                setSearchQuery("");
                                setCurrentPage(1);
                              } else {
                                setFormError(null);
                                setRecordOpen(true);
                              }
                            }}
                          />
                        </TableCell>
                      </TableRow>
                    ) : (
                      paginatedPayments.map((p) => (
                        <TableRow key={p.id}>
                          <TableCell className="text-xs font-mono font-semibold text-[#18121F]">
                            {p.invoice_number}
                          </TableCell>
                          <TableCell>
                            <Link
                              href={`/super-admin/businesses/${p.business_id}`}
                              className="text-xs font-semibold text-[#18121F] hover:text-[#581C87]"
                            >
                              {p.business_name}
                            </Link>
                          </TableCell>
                          <TableCell className="text-xs text-[#5F5768]">
                            {p.plan_name || "—"}
                          </TableCell>
                          <TableCell>
                            <div className="inline-flex items-center rounded-md border border-[#E5DAF1] bg-[#F8F5FC] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#581C87]">
                              {p.payment_method.replace("_", " ")}
                            </div>
                            <div className="mt-1 text-[11px] font-mono text-[#5F5768]">
                              {p.reference_no || "—"}
                            </div>
                          </TableCell>
                          <TableCell className="text-xs text-[#5F5768] whitespace-nowrap">
                            {formatDate(p.paid_at)}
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
                              className="text-[10px] capitalize gap-1"
                            >
                              {p.status === "completed" ? (
                                <CheckCircle2 className="w-3 h-3" />
                              ) : p.status === "pending" ? (
                                <Clock className="w-3 h-3" />
                              ) : (
                                <AlertTriangle className="w-3 h-3" />
                              )}
                              {p.status}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right text-sm font-bold tabular-nums text-[#581C87] whitespace-nowrap">
                            {formatCurrency(p.amount)}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {p.status === "pending" && (
                                <>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={updatingId === p.id}
                                    onClick={() => handleStatusChange(p.id, "completed")}
                                    className="h-8 px-2.5 text-[11px] border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                                  >
                                    <CheckCircle2 className="w-3 h-3 mr-1" /> Mark Paid
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={updatingId === p.id}
                                    onClick={() => setFailTarget(p)}
                                    aria-label="Mark payment failed"
                                    className="h-8 px-2.5 text-[11px] border-rose-200 text-rose-700 hover:bg-rose-50"
                                  >
                                    <XCircle className="w-3 h-3" />
                                  </Button>
                                </>
                              )}
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setReceiptPayment(p)}
                                className="h-8 px-2.5 text-[11px] border-[#EAE5EF]"
                              >
                                <Receipt className="w-3 h-3 mr-1" /> Receipt
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
              <PaginationBar
                page={safePage}
                pageSize={PAGE_SIZE}
                totalItems={filtered.length}
                onPageChange={setCurrentPage}
                itemLabel="payments"
              />
            </>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={Boolean(failTarget)}
        onOpenChange={(open) => {
          if (!open) setFailTarget(null);
        }}
        title="Mark payment as failed?"
        description={
          failTarget
            ? `Invoice ${failTarget.invoice_number} (${formatCurrency(failTarget.amount)}) for ${failTarget.business_name} will be marked as failed.`
            : ""
        }
        confirmLabel="Mark Failed"
        destructive
        loading={Boolean(failTarget && updatingId === failTarget.id)}
        onConfirm={() => {
          if (failTarget) void handleStatusChange(failTarget.id, "failed");
        }}
      />

      {/* Record SaaS Payment Modal */}
      <Dialog open={recordOpen} onOpenChange={setRecordOpen}>
        <DialogHeader>
          <DialogTitle className="text-[#18121F]">Record SaaS Payment</DialogTitle>
          <DialogDescription className="text-[#5F5768]">
            Log a completed, pending, or failed platform subscription payment.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleRecordPayment} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {formError}
            </div>
          )}

          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#18121F]">Business *</label>
            <select
              required
              className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs"
              value={form.businessId}
              onChange={(e) => setForm({ ...form, businessId: e.target.value })}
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
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Payment Status</label>
              <select
                className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs"
                value={form.status}
                onChange={(e) =>
                  setForm({ ...form, status: e.target.value as SaaSPayment["status"] })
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
              <label className="text-xs font-semibold text-[#18121F]">Payment Method</label>
              <select
                className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs"
                value={form.paymentMethod}
                onChange={(e) =>
                  setForm({
                    ...form,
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
                value={form.paidAt}
                onChange={(e) => setForm({ ...form, paidAt: e.target.value })}
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#18121F]">UTR / Reference No.</label>
            <Input
              placeholder="e.g. UTR-4510291"
              value={form.referenceNo}
              onChange={(e) => setForm({ ...form, referenceNo: e.target.value })}
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#18121F]">Notes</label>
            <Input
              placeholder="Optional billing note"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRecordOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={saving}
              className="bg-[#581C87] hover:bg-[#3B0764] text-white"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : null}
              Save Payment
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      {/* Receipt Modal */}
      <Dialog
        open={Boolean(receiptPayment)}
        onOpenChange={(open) => {
          if (!open) setReceiptPayment(null);
        }}
      >
        {receiptPayment && (
          <div className="space-y-4">
            <DialogHeader>
              <DialogTitle className="text-[#18121F]">MemSubs SaaS Receipt</DialogTitle>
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
                  {receiptPayment.plan_name || "Standard"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5F5768]">Method</span>
                <span className="uppercase">{receiptPayment.payment_method.replace("_", " ")}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5F5768]">Reference</span>
                <span className="font-mono">{receiptPayment.reference_no || "—"}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5F5768]">Status</span>
                <span className="capitalize font-semibold">{receiptPayment.status}</span>
              </div>
              {receiptPayment.notes && (
                <div className="flex justify-between gap-4">
                  <span className="text-[#5F5768]">Notes</span>
                  <span className="text-right text-[#18121F]">{receiptPayment.notes}</span>
                </div>
              )}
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

      <ExportDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        scope="platform"
        module="saas_payments"
        title="Export SaaS Payments"
        description="Download all or filtered platform subscription payments by status, method, or date range."
        totalCount={payments.length}
        filteredCount={filtered.length}
        enableDateRange
        buildPayload={({ recordScope, dateFrom, dateTo }) => ({
          statusFilter: recordScope === "filtered" ? statusFilter : "all",
          methodFilter: recordScope === "filtered" ? methodFilter : "all",
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
        })}
      />
    </div>
  );
}
