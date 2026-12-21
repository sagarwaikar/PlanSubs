"use client";

import React, { useState, useMemo, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { formatDate } from "@/lib/utils";
import {
  Search,
  Plus,
  Download,
  CheckCircle2,
  Ban,
  Eye,
  QrCode,
  Loader2,
  Building2,
  Archive,
  RotateCcw,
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
import { BusinessBrandMark } from "@/components/layout/business-brand-mark";
import { ExportDialog } from "@/components/exports/export-dialog";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { PaginationBar } from "@/components/ui/pagination-bar";
import { TableSkeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import type { BusinessCategory, MemberCapacitySummary, SaaSPlan } from "@/types";

interface AdminBusinessRow {
  id: string;
  business_code: string;
  name: string;
  owner_name: string;
  category: BusinessCategory;
  phone: string;
  email: string;
  address: string;
  logo_url: string;
  account_status: "active" | "suspended";
  account_lifecycle_status: "active" | "suspended" | "archived";
  deleted_at?: string | null;
  deleted_by?: string | null;
  deletion_reason?: string | null;
  status: "active" | "trial" | "past_due" | "suspended";
  subscription_plan: string;
  subscription_start_date: string;
  subscription_end_date: string;
  subscription_status: string;
  attendance_enabled: boolean;
  qr_attendance_enabled: boolean;
  manual_attendance_enabled: boolean;
  attendance_records_count?: number;
  member_count?: number | null;
  member_limit?: number | null;
  member_limit_override?: number | null;
  member_usage_percent?: number | null;
  member_capacity_status?: MemberCapacitySummary["status"];
  member_capacity?: MemberCapacitySummary;
  business_admin?: {
    username?: string;
    full_name?: string;
    email?: string;
  };
}

export default function SuperAdminBusinessesPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [businesses, setBusinesses] = useState<AdminBusinessRow[]>([]);
  const [plans, setPlans] = useState<SaaSPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const [statusTab, setStatusTab] = useState("all");
  const [planFilter, setPlanFilter] = useState("all");
  const [attendanceFilter, setAttendanceFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  const [selectedBizIds, setSelectedBizIds] = useState<string[]>([]);
  const [archiveBiz, setArchiveBiz] = useState<AdminBusinessRow | null>(null);
  const [restoreBiz, setRestoreBiz] = useState<AdminBusinessRow | null>(null);
  const [suspendBiz, setSuspendBiz] = useState<AdminBusinessRow | null>(null);
  const [archiveReason, setArchiveReason] = useState("");
  const [actionError, setActionError] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 10;

  const reloadBusinesses = useCallback(async () => {
    try {
      const [bizRes, planRes] = await Promise.all([
        fetch("/api/admin/businesses", { cache: "no-store" }),
        fetch("/api/admin/saas-plans", { cache: "no-store" }),
      ]);
      if (!bizRes.ok) {
        setLoadError("Business records could not be loaded.");
        return;
      }
      const data = await bizRes.json();
      setBusinesses(Array.isArray(data?.businesses) ? data.businesses : []);
      if (planRes.ok) {
        const planData = await planRes.json();
        if (Array.isArray(planData?.plans)) setPlans(planData.plans);
      }
      setLoadError("");
    } catch {
      setLoadError("Could not connect to server to load businesses.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void reloadBusinesses();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [reloadBusinesses]);

  const todayStr = new Date().toISOString().slice(0, 10);

  const filteredBusinesses = useMemo(() => {
    return businesses.filter((b) => {
      const isSuspended = b.account_status === "suspended";
      const isArchived = b.account_lifecycle_status === "archived";
      const isExpired =
        !isSuspended && Boolean(b.subscription_end_date && b.subscription_end_date < todayStr);
      const isTrial = !isSuspended && !isExpired && b.status === "trial";

      if (statusTab === "archived" && !isArchived) return false;
      if (statusTab !== "archived" && isArchived) return false;
      if (statusTab === "active" && (isSuspended || isExpired || isTrial)) return false;
      if (statusTab === "trial" && !isTrial) return false;
      if (statusTab === "expired" && !isExpired) return false;
      if (statusTab === "suspended" && !isSuspended) return false;

      if (
        planFilter !== "all" &&
        b.subscription_plan.toLowerCase() !== planFilter.toLowerCase()
      ) {
        return false;
      }

      if (attendanceFilter === "enabled" && !b.attendance_enabled) return false;
      if (attendanceFilter === "disabled" && b.attendance_enabled) return false;
      if (attendanceFilter === "qr" && !(b.attendance_enabled && b.qr_attendance_enabled)) {
        return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = [
          b.name,
          b.owner_name,
          b.phone,
          b.email,
          b.business_code,
          b.business_admin?.username || "",
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [businesses, statusTab, planFilter, attendanceFilter, searchQuery, todayStr]);

  const counts = useMemo(() => {
    let active = 0;
    let trial = 0;
    let expired = 0;
    let suspended = 0;
    let archived = 0;
    for (const b of businesses) {
      if (b.account_lifecycle_status === "archived") {
        archived++;
        continue;
      }
      if (b.account_status === "suspended") suspended++;
      else if (b.subscription_end_date && b.subscription_end_date < todayStr) expired++;
      else if (b.status === "trial") trial++;
      else active++;
    }
    return { all: businesses.length - archived, active, trial, expired, suspended, archived };
  }, [businesses, todayStr]);

  const totalPages = Math.max(1, Math.ceil(filteredBusinesses.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedBusinesses = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredBusinesses.slice(start, start + PAGE_SIZE);
  }, [filteredBusinesses, safePage]);

  const hasActiveFilters =
    statusTab !== "all" ||
    planFilter !== "all" ||
    attendanceFilter !== "all" ||
    searchQuery.trim().length > 0;

  const quickToggleStatus = async (biz: AdminBusinessRow) => {
    setBusyId(biz.id);
    const nextStatus = biz.account_status === "suspended" ? "active" : "suspended";
    try {
      const res = await fetch(`/api/admin/businesses/${encodeURIComponent(biz.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountStatus: nextStatus }),
      });
      if (res.ok) {
        window.dispatchEvent(new Event("memsubs:admin-updated"));
        toast({
          variant: "success",
          title: nextStatus === "suspended" ? "Business suspended" : "Business activated",
          description: `${biz.name} is now ${nextStatus}.`,
        });
        await reloadBusinesses();
      } else {
        toast({ variant: "error", title: "Could not update business status" });
      }
    } finally {
      setBusyId(null);
      setSuspendBiz(null);
    }
  };

  const archiveBusiness = async () => {
    if (!archiveBiz || !archiveReason.trim()) return;
    setBusyId(archiveBiz.id);
    setActionError("");
    try {
      const res = await fetch(`/api/admin/businesses/${encodeURIComponent(archiveBiz.id)}/archive`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: archiveReason.trim() }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(payload?.error || "Business could not be archived.");
        return;
      }
      setArchiveBiz(null);
      setArchiveReason("");
      toast({
        variant: "success",
        title: "Business archived",
        description: `${archiveBiz.name} has been archived and its data preserved.`,
      });
      await reloadBusinesses();
    } finally {
      setBusyId(null);
    }
  };

  const restoreBusiness = async () => {
    if (!restoreBiz) return;
    setBusyId(restoreBiz.id);
    setActionError("");
    try {
      const res = await fetch(`/api/admin/businesses/${encodeURIComponent(restoreBiz.id)}/restore`, { method: "POST" });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(payload?.error || "Business could not be restored.");
        return;
      }
      setRestoreBiz(null);
      toast({
        variant: "success",
        title: "Business restored",
        description: `${restoreBiz.name} has been restored.`,
      });
      await reloadBusinesses();
    } finally {
      setBusyId(null);
    }
  };

  const toggleBizSelection = (id: string) => {
    setSelectedBizIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const allFilteredBizSelected =
    filteredBusinesses.length > 0 &&
    filteredBusinesses.every((b) => selectedBizIds.includes(b.id));

  const toggleSelectAllBiz = () => {
    if (allFilteredBizSelected) {
      const fSet = new Set(filteredBusinesses.map((b) => b.id));
      setSelectedBizIds((prev) => prev.filter((id) => !fSet.has(id)));
    } else {
      setSelectedBizIds((prev) =>
        Array.from(new Set([...prev, ...filteredBusinesses.map((b) => b.id)]))
      );
    }
  };

  const renderAttendancePill = (b: AdminBusinessRow) => {
    if (!b.attendance_enabled) {
      return (
        <Badge variant="secondary" className="text-[10px]">
          Disabled
        </Badge>
      );
    }
    if (b.manual_attendance_enabled && b.qr_attendance_enabled) {
      return (
        <Badge className="text-[10px] bg-[#F3EFF7] text-[#581C87] border border-[#E5DAF1] gap-1">
          <QrCode className="w-3 h-3" /> Manual + QR
        </Badge>
      );
    }
    if (b.qr_attendance_enabled) {
      return (
        <Badge className="text-[10px] bg-[#F3EFF7] text-[#581C87] border border-[#E5DAF1] gap-1">
          <QrCode className="w-3 h-3" /> QR Only
        </Badge>
      );
    }
    return (
      <Badge variant="success" className="text-[10px]">
        Manual Only
      </Badge>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <PageHeader
        icon={<Building2 className="w-5 h-5" />}
        title="Registered Businesses"
        description="Click any business row to manage subscriptions, payments, credentials, and feature controls."
        actions={
          <>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setExportOpen(true)}
              className="text-xs gap-1.5 border-[#EAE5EF] text-[#18121F]"
            >
              <Download className="w-3.5 h-3.5" /> Export
              {selectedBizIds.length > 0 ? ` (${selectedBizIds.length})` : ""}
            </Button>
            <Button
              size="sm"
              onClick={() => router.push("/super-admin/businesses/new")}
              className="text-xs gap-1.5 bg-[#581C87] hover:bg-[#3B0764] text-white shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" /> Add Business
            </Button>
          </>
        }
      />

      {loadError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
          {loadError}
        </div>
      )}

      {/* Filter Bar */}
      <Card className="border-[#EAE5EF] bg-white">
        <CardContent className="p-4 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <Tabs value={statusTab} onValueChange={setStatusTab}>
              <TabsList className="bg-[#FAFAFC] border border-[#EAE5EF]">
                <TabsTrigger value="all" className="text-xs">
                  All ({counts.all})
                </TabsTrigger>
                <TabsTrigger value="active" className="text-xs">
                  Active ({counts.active})
                </TabsTrigger>
                <TabsTrigger value="trial" className="text-xs">
                  Trial ({counts.trial})
                </TabsTrigger>
                <TabsTrigger value="expired" className="text-xs">
                  Expired ({counts.expired})
                </TabsTrigger>
                <TabsTrigger value="suspended" className="text-xs">
                  Suspended ({counts.suspended})
                </TabsTrigger>
                <TabsTrigger value="archived" className="text-xs">
                  Archived ({counts.archived})
                </TabsTrigger>
              </TabsList>
            </Tabs>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-[#5F5768] absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  placeholder="Search business, owner, phone, code..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 h-9 text-xs"
                />
              </div>

              <select
                aria-label="Filter by SaaS plan"
                value={planFilter}
                onChange={(e) => setPlanFilter(e.target.value)}
                className="h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
              >
                <option value="all">All Plans</option>
                {plans.map((p) => (
                  <option key={p.id} value={p.name}>
                    {p.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by attendance access"
                value={attendanceFilter}
                onChange={(e) => setAttendanceFilter(e.target.value)}
                className="h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
              >
                <option value="all">All Attendance</option>
                <option value="enabled">Attendance Enabled</option>
                <option value="qr">QR Enabled</option>
                <option value="disabled">Attendance Disabled</option>
              </select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Table */}
      <Card className="border-[#EAE5EF] bg-white overflow-hidden">
        <CardContent className="p-0">
          {loading ? (
            <div className="p-4">
              <TableSkeleton rows={6} columns={7} />
            </div>
          ) : (
            <Table embedded>
              <TableHeader>
                <TableRow className="hover:bg-[#F6F3FA]">
                  <TableHead className="w-9">
                    <input
                      type="checkbox"
                      aria-label="Select all filtered businesses"
                      checked={allFilteredBizSelected}
                      onChange={toggleSelectAllBiz}
                      className="h-3.5 w-3.5 accent-[#581C87] cursor-pointer"
                    />
                  </TableHead>
                  <TableHead className="text-xs">Business Name</TableHead>
                  <TableHead className="text-xs hidden lg:table-cell">Owner</TableHead>
                  <TableHead className="text-xs hidden md:table-cell">Category</TableHead>
                  <TableHead className="text-xs">Subscription Package</TableHead>
                  <TableHead className="text-xs">Current Members</TableHead>
                  <TableHead className="text-xs">Member Capacity</TableHead>
                  <TableHead className="text-xs">Subscription Status</TableHead>
                  <TableHead className="text-xs text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredBusinesses.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={9} className="p-0">
                      <EmptyState
                        icon={<Building2 className="w-6 h-6" />}
                        title={
                          hasActiveFilters
                            ? "No businesses match your filters"
                            : "No businesses registered yet"
                        }
                        description={
                          hasActiveFilters
                            ? "Try adjusting your search or filter criteria."
                            : "Onboard your first tenant business to start managing subscriptions."
                        }
                        actionLabel={hasActiveFilters ? "Clear Filters" : "Add Business"}
                        onAction={() => {
                          if (hasActiveFilters) {
                            setStatusTab("all");
                            setPlanFilter("all");
                            setAttendanceFilter("all");
                            setSearchQuery("");
                            setCurrentPage(1);
                          } else {
                            router.push("/super-admin/businesses/new");
                          }
                        }}
                      />
                    </TableCell>
                  </TableRow>
                ) : (
                  paginatedBusinesses.map((biz) => {
                    const isSuspended = biz.account_status === "suspended";
                    const isArchived = biz.account_lifecycle_status === "archived";
                    const isExpired =
                      !isSuspended &&
                      Boolean(biz.subscription_end_date && biz.subscription_end_date < todayStr);
                    const cap = biz.member_capacity;
                    const countDisplay =
                      cap?.status === "unavailable" || biz.member_count === null || biz.member_count === undefined
                        ? "—"
                        : biz.member_count;
                    const isUnlimited = cap?.is_unlimited ?? (biz.member_limit === null && cap?.status !== "unavailable");
                    const capSubText =
                      cap?.status === "unavailable"
                        ? "Unavailable"
                        : isUnlimited
                          ? "Unlimited"
                          : cap?.status === "exceeded"
                            ? "Limit exceeded"
                            : cap?.status === "limit_reached"
                              ? "Limit reached (100%)"
                              : `${biz.member_usage_percent ?? 0}% used`;
                    const capTone =
                      cap?.status === "exceeded" || cap?.status === "limit_reached"
                        ? "text-rose-600 font-semibold"
                        : cap?.status === "upgrade_90" || cap?.status === "warning_80"
                          ? "text-amber-700 font-medium"
                          : "text-[#5F5768]";
                    return (
                      <TableRow
                        key={biz.id}
                        onClick={() => router.push(`/super-admin/businesses/${biz.id}`)}
                        className="cursor-pointer hover:bg-[#FAFAFC] transition"
                      >
                        <TableCell onClick={(e) => e.stopPropagation()} className="w-9">
                          <input
                            type="checkbox"
                            aria-label={`Select ${biz.name}`}
                            checked={selectedBizIds.includes(biz.id)}
                            onChange={() => toggleBizSelection(biz.id)}
                            className="h-3.5 w-3.5 accent-[#581C87] cursor-pointer"
                          />
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-3">
                            <BusinessBrandMark
                              name={biz.name}
                              logoUrl={biz.logo_url}
                              size="sm"
                            />
                            <div className="min-w-0">
                              <div className="font-semibold text-sm text-[#18121F] hover:text-[#581C87] truncate">
                                {biz.name}
                              </div>
                              <div className="text-[11px] text-[#5F5768] flex items-center gap-1.5">
                                <span className="font-mono">{biz.business_code}</span>
                                <span className="md:hidden">•</span>
                                <span className="md:hidden capitalize">{biz.category}</span>
                              </div>
                            </div>
                          </div>
                        </TableCell>

                        <TableCell className="hidden lg:table-cell">
                          <div className="text-xs font-medium text-[#18121F]">
                            {biz.owner_name || biz.business_admin?.full_name || "—"}
                          </div>
                          <div className="text-[11px] text-[#5F5768]">{biz.phone}</div>
                          {biz.business_admin?.username && (
                            <div className="text-[10px] font-mono text-[#9333EA]">
                              @{biz.business_admin.username}
                            </div>
                          )}
                        </TableCell>

                        <TableCell className="hidden md:table-cell">
                          <div className="text-xs capitalize text-[#18121F] font-medium">
                            {biz.category}
                          </div>
                          <div>{renderAttendancePill(biz)}</div>
                        </TableCell>

                        <TableCell>
                          <div className="text-xs font-semibold text-[#581C87]">
                            {biz.subscription_plan}
                          </div>
                          <div className="text-[11px] text-[#5F5768]">
                            Ends{" "}
                            {biz.subscription_end_date
                              ? formatDate(biz.subscription_end_date)
                              : "—"}
                          </div>
                        </TableCell>

                        <TableCell>
                          <div className="text-xs font-bold text-[#18121F] tabular-nums">
                            {countDisplay}
                          </div>
                          <div className="text-[11px] text-[#5F5768]">members</div>
                        </TableCell>

                        <TableCell>
                          <div className="text-xs font-semibold text-[#18121F] tabular-nums">
                            {countDisplay} /{" "}
                            {cap?.status === "unavailable"
                              ? "—"
                              : isUnlimited
                                ? "Unlimited"
                                : biz.member_limit}
                          </div>
                          {!isUnlimited && cap?.status !== "unavailable" && (
                            <div className="mt-1.5 h-1.5 w-24 overflow-hidden rounded-full bg-[#F3EFF7]">
                              <div
                                className={`h-full rounded-full ${
                                  cap?.status === "exceeded" || cap?.status === "limit_reached"
                                    ? "bg-rose-600"
                                    : cap?.status === "upgrade_90" || cap?.status === "warning_80"
                                      ? "bg-amber-500"
                                      : "bg-[#581C87]"
                                }`}
                                style={{
                                  width: `${Math.min(100, Math.max(0, biz.member_usage_percent ?? 0))}%`,
                                }}
                              />
                            </div>
                          )}
                          <div className={`mt-1 text-[11px] ${capTone}`}>
                            {capSubText}
                            {biz.member_limit_override ? " · Override" : ""}
                          </div>
                        </TableCell>

                        <TableCell>
                          <Badge
                            variant={isArchived ? "secondary" : isSuspended ? "destructive" : isExpired ? "warning" : "success"}
                            className="text-[10px] uppercase"
                          >
                            {isArchived ? "Archived" : isSuspended ? "Suspended" : isExpired ? "Expired" : "Active"}
                          </Badge>
                        </TableCell>

                        <TableCell
                          className="text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1.5">
                            <Link href={`/super-admin/businesses/${biz.id}`}>
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-8 px-2.5 text-xs gap-1 border-[#EAE5EF] text-[#581C87] hover:bg-[#F3EFF7]"
                              >
                                <Eye className="w-3.5 h-3.5" /> Details
                              </Button>
                            </Link>
                            {isArchived ? (
                              <Button size="sm" variant="outline" disabled={busyId === biz.id} onClick={(e) => { e.stopPropagation(); setRestoreBiz(biz); }} className="h-8 px-2.5 text-xs gap-1 border-emerald-200 text-emerald-700 hover:bg-emerald-50">
                                <RotateCcw className="w-3.5 h-3.5" /> Restore
                              </Button>
                            ) : (
                              <>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={busyId === biz.id}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (isSuspended) {
                                      void quickToggleStatus(biz);
                                    } else {
                                      setSuspendBiz(biz);
                                    }
                                  }}
                                  className={`h-8 px-2.5 text-xs gap-1 ${isSuspended ? "border-emerald-200 text-emerald-700 hover:bg-emerald-50" : "border-rose-200 text-rose-700 hover:bg-rose-50"}`}
                                >
                                  {busyId === biz.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : isSuspended ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Ban className="w-3.5 h-3.5" />}
                                  {isSuspended ? "Activate" : "Suspend"}
                                </Button>
                                <Button size="sm" variant="outline" disabled={busyId === biz.id} onClick={(e) => { e.stopPropagation(); setArchiveBiz(biz); setActionError(""); }} className="h-8 px-2.5 text-xs gap-1 border-slate-200 text-slate-700 hover:bg-slate-50">
                                  <Archive className="w-3.5 h-3.5" /> Archive
                                </Button>
                              </>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          )}
          {!loading && (
            <PaginationBar
              page={safePage}
              pageSize={PAGE_SIZE}
              totalItems={filteredBusinesses.length}
              onPageChange={setCurrentPage}
              itemLabel="businesses"
            />
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={Boolean(suspendBiz)}
        onOpenChange={(open) => {
          if (!open) setSuspendBiz(null);
        }}
        title="Suspend business access?"
        description={
          suspendBiz
            ? `Suspending ${suspendBiz.name} immediately pauses Business Admin login until reactivated. All records remain preserved.`
            : ""
        }
        confirmLabel="Suspend Business"
        destructive
        loading={Boolean(suspendBiz && busyId === suspendBiz.id)}
        onConfirm={() => {
          if (suspendBiz) void quickToggleStatus(suspendBiz);
        }}
      />

      <Dialog open={Boolean(archiveBiz)} onOpenChange={(open) => !open && setArchiveBiz(null)}>
        <div className="space-y-4">
          <DialogHeader>
            <DialogTitle>Archive business</DialogTitle>
            <DialogDescription>
              This removes <strong>{archiveBiz?.name}</strong> from normal operations and blocks Business Admin access. All business data will be preserved and can be restored.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
            Business ID: <strong>{archiveBiz?.business_code}</strong><br />Current status: <strong>{archiveBiz?.account_status}</strong><br />Plan: <strong>{archiveBiz?.subscription_plan}</strong>
          </div>
          <label className="block text-xs font-medium text-[#18121F]">Deletion reason
            <textarea value={archiveReason} onChange={(event) => setArchiveReason(event.target.value)} placeholder="Why is this business being archived?" className="mt-1 min-h-24 w-full rounded-lg border border-[#EAE5EF] p-2.5 text-sm outline-none focus:border-[#9333EA]" />
          </label>
          {actionError && <p className="text-xs text-rose-600">{actionError}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setArchiveBiz(null)}>Cancel</Button>
            <Button type="button" disabled={!archiveReason.trim() || busyId === archiveBiz?.id} onClick={() => void archiveBusiness()} className="bg-[#581C87] text-white hover:bg-[#3B0764]">{busyId === archiveBiz?.id ? "Archiving..." : "Confirm Archive"}</Button>
          </DialogFooter>
        </div>
      </Dialog>

      <Dialog open={Boolean(restoreBiz)} onOpenChange={(open) => !open && setRestoreBiz(null)}>
        <div className="space-y-4">
          <DialogHeader>
            <DialogTitle>Restore archived business</DialogTitle>
            <DialogDescription>
              Restore <strong>{restoreBiz?.name}</strong> to its previous account state. Subscription dates and historical records will not be changed.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-lg border border-[#EAE5EF] bg-[#FAFAFC] p-3 text-xs text-[#5F5768]">
            Archived on: <strong>{restoreBiz?.deleted_at ? formatDate(restoreBiz.deleted_at) : "—"}</strong><br />Reason: <strong>{restoreBiz?.deletion_reason || "Not recorded"}</strong>
          </div>
          {actionError && <p className="text-xs text-rose-600">{actionError}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRestoreBiz(null)}>Cancel</Button>
            <Button type="button" disabled={busyId === restoreBiz?.id} onClick={() => void restoreBusiness()} className="bg-[#581C87] text-white hover:bg-[#3B0764]">{busyId === restoreBiz?.id ? "Restoring..." : "Confirm Restore"}</Button>
          </DialogFooter>
        </div>
      </Dialog>

      <ExportDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        scope="platform"
        module="businesses"
        title="Export Registered Businesses"
        description="Download all, filtered, or selected tenant businesses in Excel (.xlsx) or CSV. Passwords & security tokens are strictly excluded."
        totalCount={businesses.length}
        filteredCount={filteredBusinesses.length}
        selectedIds={selectedBizIds}
        buildPayload={({ recordScope }) => ({
          statusFilter: recordScope === "filtered" ? statusTab : "all",
          planFilter: recordScope === "filtered" ? planFilter : "all",
          attendanceFilter: recordScope === "filtered" ? attendanceFilter : "all",
          selectedIds:
            recordScope === "selected"
              ? selectedBizIds
              : recordScope === "filtered" && searchQuery.trim()
                ? filteredBusinesses.map((b) => b.id)
                : undefined,
        })}
      />
    </div>
  );
}
