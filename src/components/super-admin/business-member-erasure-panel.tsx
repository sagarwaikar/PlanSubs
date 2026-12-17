"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ShieldAlert, Trash2, Search, Loader2, CheckCircle2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { formatDate } from "@/lib/utils";
import type { AdminMemberErasureRow } from "@/app/api/admin/businesses/[id]/members/route";

interface BusinessMemberErasurePanelProps {
  businessId: string;
  businessCode: string;
  businessName: string;
  onPurged: () => Promise<void> | void;
}

export function BusinessMemberErasurePanel({
  businessId,
  businessCode,
  businessName,
  onPurged,
}: BusinessMemberErasurePanelProps) {
  const { toast } = useToast();
  const [members, setMembers] = useState<AdminMemberErasureRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [databaseConnected, setDatabaseConnected] = useState(true);
  const [filter, setFilter] = useState<"archived" | "all">("archived");
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [purgeScope, setPurgeScope] = useState<"selected" | "archived" | "all" | null>(null);
  const [confirmCode, setConfirmCode] = useState("");
  const [reason, setReason] = useState("");
  const [purging, setPurging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadMembers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/businesses/${encodeURIComponent(businessId)}/members`, {
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        setMembers(Array.isArray(data?.members) ? data.members : []);
        setDatabaseConnected(data?.databaseConnected !== false);
      }
    } finally {
      setLoading(false);
    }
  }, [businessId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadMembers();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadMembers]);

  const archivedCount = useMemo(
    () => members.filter((m) => m.lifecycle_status === "archived").length,
    [members]
  );

  const visibleMembers = useMemo(() => {
    return members.filter((m) => {
      if (filter === "archived" && m.lifecycle_status !== "archived") return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const hay = `${m.full_name} ${m.phone} ${m.member_code}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [members, filter, search]);

  const allVisibleSelected =
    visibleMembers.length > 0 && visibleMembers.every((m) => selectedIds.includes(m.id));

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      const vis = new Set(visibleMembers.map((m) => m.id));
      setSelectedIds((prev) => prev.filter((id) => !vis.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleMembers.map((m) => m.id)])));
    }
  };

  const openPurgeDialog = (scope: "selected" | "archived" | "all") => {
    setError(null);
    setConfirmCode("");
    setReason("");
    setPurgeScope(scope);
  };

  const targetCount =
    purgeScope === "selected"
      ? selectedIds.length
      : purgeScope === "archived"
        ? archivedCount
        : members.length;

  const handleConfirmPurge = async () => {
    if (!purgeScope) return;
    setError(null);
    if (confirmCode.trim().toUpperCase() !== businessCode.toUpperCase()) {
      setError(`Type "${businessCode}" to confirm permanent erasure.`);
      return;
    }
    if (reason.trim().length < 5) {
      setError("Enter a compliance reason (at least 5 characters).");
      return;
    }

    setPurging(true);
    try {
      const res = await fetch(`/api/admin/businesses/${encodeURIComponent(businessId)}/members`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scope: purgeScope,
          memberIds: purgeScope === "selected" ? selectedIds : undefined,
          confirmBusinessCode: confirmCode.trim().toUpperCase(),
          reason: reason.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Could not permanently erase member data.");
        return;
      }
      setPurgeScope(null);
      setSelectedIds([]);
      toast({
        variant: "success",
        title: "Member data permanently erased",
        description: `${data.deletedCount ?? targetCount} record(s) hard-deleted for DPDP compliance.`,
      });
      await loadMembers();
      await onPurged();
    } catch {
      setError("Network error while erasing member records.");
    } finally {
      setPurging(false);
    }
  };

  return (
    <Card className="border-rose-200/80 bg-white">
      <CardHeader className="p-5 pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-sm font-bold text-rose-900 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-600" />
              Data Privacy & Permanent Member Erasure (Hard Delete)
            </CardTitle>
            <CardDescription className="text-xs text-[#5F5768] mt-0.5">
              Super Admin DPDP Act compliance control. Permanently erases selected or archived member PII, photos, memberships, payments, and attendance. Cannot be undone.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={selectedIds.length === 0}
              onClick={() => openPurgeDialog("selected")}
              className="text-xs gap-1.5 border-rose-300 text-rose-700 hover:bg-rose-50"
            >
              <Trash2 className="w-3.5 h-3.5" /> Hard Delete Selected ({selectedIds.length})
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={archivedCount === 0}
              onClick={() => openPurgeDialog("archived")}
              className="text-xs gap-1.5 border-rose-200 text-rose-700 hover:bg-rose-50"
            >
              <Trash2 className="w-3.5 h-3.5" /> Purge All Archived ({archivedCount})
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={members.length === 0}
              onClick={() => openPurgeDialog("all")}
              className="text-xs gap-1.5 border-rose-300 bg-rose-50/60 text-rose-800 hover:bg-rose-100"
            >
              <Trash2 className="w-3.5 h-3.5" /> Purge All ({members.length})
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="p-5 pt-2 space-y-3">
        {!databaseConnected && (
          <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
            No MySQL database is connected to this deployment, so there are no stored member records to erase here. Set <code>DATABASE_URL</code> and redeploy; this panel then lists real members.
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] p-1">
            <button
              type="button"
              onClick={() => {
                setFilter("archived");
                setSelectedIds([]);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                filter === "archived"
                  ? "bg-white text-[#581C87] shadow-2xs"
                  : "text-[#5F5768] hover:text-[#18121F]"
              }`}
            >
              Soft-Deleted / Archived ({archivedCount})
            </button>
            <button
              type="button"
              onClick={() => {
                setFilter("all");
                setSelectedIds([]);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                filter === "all"
                  ? "bg-white text-[#581C87] shadow-2xs"
                  : "text-[#5F5768] hover:text-[#18121F]"
              }`}
            >
              All Members ({members.length})
            </button>
          </div>

          <div className="relative min-w-[200px] flex-1 max-w-xs">
            <Search className="w-3.5 h-3.5 text-[#5F5768] absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              placeholder="Search member name, phone, ID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8 h-9 text-xs"
            />
          </div>
        </div>

        {loading ? (
          <div className="py-8 text-center text-xs text-[#5F5768] flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-[#581C87]" /> Loading member records...
          </div>
        ) : visibleMembers.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#EAE5EF] bg-[#FAFAFC] py-8 px-4 text-center text-xs text-[#5F5768]">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 mx-auto mb-1.5" />
            {filter === "archived"
              ? "No soft-deleted (archived) member records pending permanent erasure."
              : "No member records stored for this business."}
          </div>
        ) : (
          <div className="rounded-xl border border-[#EAE5EF] overflow-hidden">
            <div className="flex items-center justify-between bg-[#FAFAFC] px-3.5 py-2 border-b border-[#EAE5EF] text-[11px] font-semibold text-[#5F5768]">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={toggleSelectAll}
                  className="h-3.5 w-3.5 accent-rose-600 cursor-pointer"
                />
                Select all visible ({visibleMembers.length})
              </label>
              <span>{selectedIds.length} selected</span>
            </div>
            <div className="max-h-64 overflow-y-auto divide-y divide-[#F1ECF5]">
              {visibleMembers.map((m) => (
                <label
                  key={m.id}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs hover:bg-[#FAFAFC] cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(m.id)}
                      onChange={() => toggleSelect(m.id)}
                      className="h-3.5 w-3.5 accent-rose-600 cursor-pointer shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-[#18121F] truncate">
                        {m.full_name}{" "}
                        <span className="font-mono text-[11px] font-normal text-[#5F5768]">
                          ({m.member_code})
                        </span>
                      </div>
                      <div className="text-[11px] text-[#5F5768]">{m.phone}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Badge
                      variant={m.lifecycle_status === "archived" ? "secondary" : "success"}
                      className="text-[10px]"
                    >
                      {m.lifecycle_status === "archived" ? "Soft-Deleted" : "Active"}
                    </Badge>
                    <span className="text-[11px] text-[#5F5768] hidden sm:inline">
                      {m.deleted_at ? `Archived ${formatDate(m.deleted_at)}` : formatDate(m.created_at)}
                    </span>
                  </div>
                </label>
              ))}
            </div>
          </div>
        )}
      </CardContent>

      <Dialog
        open={Boolean(purgeScope)}
        onOpenChange={(open) => {
          if (!open && !purging) setPurgeScope(null);
        }}
      >
        <div className="space-y-4">
          <DialogHeader>
            <DialogTitle className="text-rose-800">
              Permanently Erase {targetCount} Member Record{targetCount === 1 ? "" : "s"}?
            </DialogTitle>
            <DialogDescription>
              This action is <strong>irreversible</strong>. All personal information (name, phone, email, photo, address), memberships, payments, pauses, and attendance logs for the selected record(s) in <strong>{businessName}</strong> will be permanently deleted. Only a non-PII compliance audit entry will remain.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">
                Type business code <span className="font-mono text-rose-700">{businessCode}</span> to confirm *
              </label>
              <Input
                value={confirmCode}
                onChange={(e) => setConfirmCode(e.target.value)}
                placeholder={businessCode}
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">
                Compliance / Privacy Reason *
              </label>
              <Input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. DPDP Act erasure request / retention period ended"
              />
            </div>

            {error && <p className="text-xs font-medium text-rose-700">{error}</p>}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={purging}
              onClick={() => setPurgeScope(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={purging}
              onClick={() => void handleConfirmPurge()}
              className="bg-rose-600 hover:bg-rose-700 text-white"
            >
              {purging ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Erasing...
                </>
              ) : (
                `Permanently Erase (${targetCount})`
              )}
            </Button>
          </DialogFooter>
        </div>
      </Dialog>
    </Card>
  );
}
