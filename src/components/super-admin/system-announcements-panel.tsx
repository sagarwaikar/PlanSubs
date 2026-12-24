"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Ban,
  CalendarClock,
  CheckCircle2,
  Edit3,
  Eye,
  Loader2,
  Megaphone,
  Plus,
  Send,
  StopCircle,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AnnouncementBannerItem } from "@/components/business/system-announcement-banner";
import {
  ANNOUNCEMENT_STATUS_LABELS,
  ANNOUNCEMENT_TYPE_META,
  formatAnnouncementIstDateTime,
  isoToIstDatetimeLocal,
  type AnnouncementAudience,
  type AnnouncementStatus,
  type AnnouncementType,
  type SystemAnnouncementRecord,
} from "@/lib/system-announcements";

interface BusinessOption {
  id: string;
  name: string;
  business_code?: string;
}

interface SystemAnnouncementsPanelProps {
  onNotify?: (type: "success" | "error", text: string) => void;
}

const EMPTY_FORM = {
  id: "" as string,
  title: "",
  message: "",
  announcement_type: "information" as AnnouncementType,
  audience_type: "all" as AnnouncementAudience,
  target_business_ids: [] as string[],
  starts_at_local: "",
  ends_at_local: "",
};

function getStatusBadgeVariant(
  status: AnnouncementStatus
): "success" | "warning" | "destructive" | "secondary" | "info" {
  if (status === "active") return "success";
  if (status === "scheduled") return "info";
  if (status === "cancelled") return "destructive";
  if (status === "draft") return "warning";
  return "secondary";
}

function getTypeBadgeClass(type: AnnouncementType): string {
  if (type === "service_disruption") return "bg-rose-50 text-rose-800 border-rose-200";
  if (type === "maintenance" || type === "important") {
    return "bg-amber-50 text-amber-900 border-amber-200";
  }
  return "bg-blue-50 text-blue-800 border-blue-200";
}

export function SystemAnnouncementsPanel({ onNotify }: SystemAnnouncementsPanelProps) {
  const [announcements, setAnnouncements] = useState<SystemAnnouncementRecord[]>([]);
  const [businesses, setBusinesses] = useState<BusinessOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<"all" | AnnouncementStatus>("all");

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [businessSearch, setBusinessSearch] = useState("");
  const [savingMode, setSavingMode] = useState<string | null>(null);
  const [formError, setFormError] = useState("");
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    announcement: SystemAnnouncementRecord;
    action: "end" | "cancel";
  } | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [annRes, bizRes] = await Promise.all([
        fetch("/api/admin/announcements", { cache: "no-store" }),
        fetch("/api/admin/businesses", { cache: "no-store" }),
      ]);
      if (annRes.ok) {
        const annData = (await annRes.json()) as { announcements?: SystemAnnouncementRecord[] };
        if (Array.isArray(annData.announcements)) setAnnouncements(annData.announcements);
      }
      if (bizRes.ok) {
        const bizData = (await bizRes.json()) as { businesses?: BusinessOption[] };
        if (Array.isArray(bizData.businesses)) {
          setBusinesses(
            bizData.businesses.map((b) => ({
              id: b.id,
              name: b.name,
              business_code: b.business_code,
            }))
          );
        }
      }
    } catch {
      onNotify?.("error", "Could not load system announcements.");
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [annRes, bizRes] = await Promise.all([
          fetch("/api/admin/announcements", { cache: "no-store" }),
          fetch("/api/admin/businesses", { cache: "no-store" }),
        ]);
        if (!active) return;
        if (annRes.ok) {
          const annData = (await annRes.json()) as { announcements?: SystemAnnouncementRecord[] };
          if (active && Array.isArray(annData.announcements)) {
            setAnnouncements(annData.announcements);
          }
        }
        if (bizRes.ok) {
          const bizData = (await bizRes.json()) as { businesses?: BusinessOption[] };
          if (active && Array.isArray(bizData.businesses)) {
            setBusinesses(
              bizData.businesses.map((b) => ({
                id: b.id,
                name: b.name,
                business_code: b.business_code,
              }))
            );
          }
        }
      } catch {
        if (active) onNotify?.("error", "Could not load system announcements.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [onNotify]);

  const counts = useMemo(() => {
    const map: Record<AnnouncementStatus, number> = {
      active: 0,
      scheduled: 0,
      draft: 0,
      completed: 0,
      cancelled: 0,
    };
    for (const item of announcements) {
      map[item.effective_status] = (map[item.effective_status] || 0) + 1;
    }
    return map;
  }, [announcements]);

  const filteredAnnouncements = useMemo(() => {
    if (statusFilter === "all") return announcements;
    return announcements.filter((a) => a.effective_status === statusFilter);
  }, [announcements, statusFilter]);

  const filteredBusinesses = useMemo(() => {
    const q = businessSearch.trim().toLowerCase();
    if (!q) return businesses;
    return businesses.filter(
      (b) =>
        b.name.toLowerCase().includes(q) ||
        (b.business_code || "").toLowerCase().includes(q)
    );
  }, [businesses, businessSearch]);

  const businessNameMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const b of businesses) m.set(b.id, b.name);
    return m;
  }, [businesses]);

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setBusinessSearch("");
    setFormError("");
    setModalOpen(true);
  };

  const openEdit = (item: SystemAnnouncementRecord) => {
    setForm({
      id: item.id,
      title: item.title,
      message: item.message,
      announcement_type: item.announcement_type,
      audience_type: item.audience_type,
      target_business_ids: item.target_business_ids,
      starts_at_local: isoToIstDatetimeLocal(item.starts_at),
      ends_at_local: isoToIstDatetimeLocal(item.ends_at),
    });
    setBusinessSearch("");
    setFormError("");
    setModalOpen(true);
  };

  const toggleBusinessTarget = (id: string) => {
    setForm((prev) => ({
      ...prev,
      target_business_ids: prev.target_business_ids.includes(id)
        ? prev.target_business_ids.filter((x) => x !== id)
        : [...prev.target_business_ids, id],
    }));
  };

  const handleSave = async (publishMode: "draft" | "publish_now" | "schedule") => {
    setFormError("");
    setSavingMode(publishMode);
    try {
      const payload = {
        title: form.title,
        message: form.message,
        announcement_type: form.announcement_type,
        audience_type: form.audience_type,
        target_business_ids:
          form.audience_type === "selected" ? form.target_business_ids : [],
        starts_at: form.starts_at_local || null,
        ends_at: form.ends_at_local || null,
        publish_mode: publishMode,
      };

      const isEditing = Boolean(form.id);
      const url = isEditing
        ? `/api/admin/announcements/${encodeURIComponent(form.id)}`
        : "/api/admin/announcements";
      const res = await fetch(url, {
        method: isEditing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        announcement?: SystemAnnouncementRecord;
        error?: string;
      };
      if (!res.ok) {
        setFormError(data.error || "Could not save announcement.");
        return;
      }

      setModalOpen(false);
      await loadData();
      onNotify?.(
        "success",
        publishMode === "publish_now"
          ? "Announcement published immediately."
          : publishMode === "schedule"
            ? "Announcement scheduled."
            : "Announcement saved as draft."
      );
    } catch {
      setFormError("Network error while saving announcement.");
    } finally {
      setSavingMode(null);
    }
  };

  const handleQuickLifecycle = async (
    item: SystemAnnouncementRecord,
    action: "publish_now" | "end" | "cancel"
  ) => {
    setActionBusyId(item.id);
    try {
      const res = await fetch(`/api/admin/announcements/${encodeURIComponent(item.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onNotify?.("error", data.error || "Could not update announcement.");
        return;
      }
      setConfirmAction(null);
      await loadData();
      onNotify?.(
        "success",
        action === "publish_now"
          ? "Announcement is now live."
          : action === "end"
            ? "Announcement ended."
            : "Announcement cancelled."
      );
    } catch {
      onNotify?.("error", "Network error while updating announcement.");
    } finally {
      setActionBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-[#EAE5EF] bg-white px-5 py-4 shadow-2xs">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold text-[#18121F] flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-[#581C87]" aria-hidden={true} />
              System Announcements
            </h2>
            <Badge
              variant="success"
              className="text-[11px] tabular-nums"
            >
              {counts.active} Active
            </Badge>
            {counts.scheduled > 0 && (
              <Badge variant="info" className="text-[11px] tabular-nums">
                {counts.scheduled} Scheduled
              </Badge>
            )}
          </div>
          <p className="text-xs text-[#5F5768]">
            Publish central top-banner notices across Business Admin portals. All schedules use Asia/Kolkata (IST).
          </p>
        </div>

        <Button
          type="button"
          size="sm"
          onClick={openCreate}
          className="h-9 px-3.5 text-xs font-semibold gap-1.5 self-start sm:self-center shrink-0"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden={true} /> New Announcement
        </Button>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            { key: "all", label: `All (${announcements.length})` },
            { key: "active", label: `Active (${counts.active})` },
            { key: "scheduled", label: `Scheduled (${counts.scheduled})` },
            { key: "draft", label: `Drafts (${counts.draft})` },
            { key: "completed", label: `Completed (${counts.completed})` },
            { key: "cancelled", label: `Cancelled (${counts.cancelled})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setStatusFilter(tab.key)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
              statusFilter === tab.key
                ? "bg-[#581C87] text-white shadow-2xs"
                : "border border-[#EAE5EF] bg-white text-[#5F5768] hover:bg-[#FAF7FC]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Announcements List */}
      {loading ? (
        <div className="space-y-3">
          {[0, 1].map((i) => (
            <div
              key={i}
              className="h-28 rounded-2xl border border-[#EAE5EF] bg-white animate-pulse"
            />
          ))}
        </div>
      ) : filteredAnnouncements.length === 0 ? (
        <Card className="border-[#EAE5EF] bg-white">
          <CardContent className="p-8">
            <EmptyState
              icon={<Megaphone className="w-6 h-6 text-[#581C87]" />}
              title={
                statusFilter === "all"
                  ? "No system announcements yet"
                  : `No ${statusFilter} announcements`
              }
              description="Create a central notice to inform all or selected Business Admins about updates, maintenance windows, or service disruptions."
              actionLabel="Create Announcement"
              onAction={openCreate}
            />
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {filteredAnnouncements.map((item) => {
            const canEdit =
              item.effective_status === "draft" ||
              item.effective_status === "scheduled" ||
              item.effective_status === "active";
            const canPublishNow =
              item.effective_status === "draft" || item.effective_status === "scheduled";
            const canEnd = item.effective_status === "active";
            const canCancel =
              item.effective_status === "draft" ||
              item.effective_status === "scheduled" ||
              item.effective_status === "active";
            const busy = actionBusyId === item.id;

            const audienceLabel =
              item.audience_type === "all"
                ? "All businesses"
                : `${item.target_business_ids.length} selected ${
                    item.target_business_ids.length === 1 ? "business" : "businesses"
                  }`;

            return (
              <Card key={item.id} className="border-[#EAE5EF] bg-white shadow-2xs">
                <CardContent className="p-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant={getStatusBadgeVariant(item.effective_status)}
                          className="text-[10px]"
                        >
                          {ANNOUNCEMENT_STATUS_LABELS[item.effective_status]}
                        </Badge>
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${getTypeBadgeClass(
                            item.announcement_type
                          )}`}
                        >
                          {ANNOUNCEMENT_TYPE_META[item.announcement_type].label}
                        </span>
                        <span className="text-[11px] font-medium text-[#5F5768]">
                          • {audienceLabel}
                        </span>
                      </div>
                      <h3 className="text-sm font-bold text-[#18121F] break-words">
                        {item.title}
                      </h3>
                      <p className="text-xs text-[#5F5768] whitespace-pre-line break-words leading-relaxed">
                        {item.message}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {canEdit && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => openEdit(item)}
                          className="h-8 px-2.5 text-xs gap-1"
                        >
                          <Edit3 className="w-3.5 h-3.5" aria-hidden={true} /> Edit
                        </Button>
                      )}
                      {canPublishNow && (
                        <Button
                          type="button"
                          size="sm"
                          disabled={busy}
                          onClick={() => void handleQuickLifecycle(item, "publish_now")}
                          className="h-8 px-2.5 text-xs gap-1"
                        >
                          <Send className="w-3.5 h-3.5" aria-hidden={true} /> Publish Now
                        </Button>
                      )}
                      {canEnd && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => setConfirmAction({ announcement: item, action: "end" })}
                          className="h-8 px-2.5 text-xs gap-1"
                        >
                          <StopCircle className="w-3.5 h-3.5" aria-hidden={true} /> End Now
                        </Button>
                      )}
                      {canCancel && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => setConfirmAction({ announcement: item, action: "cancel" })}
                          className="h-8 px-2.5 text-xs gap-1 text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                        >
                          <Ban className="w-3.5 h-3.5" aria-hidden={true} /> Cancel
                        </Button>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-2 border-t border-[#EAE5EF] text-[11px] text-[#716879] tabular-nums">
                    <span>
                      <strong className="text-[#5F5768]">Start:</strong>{" "}
                      {formatAnnouncementIstDateTime(item.starts_at)}
                    </span>
                    <span>
                      <strong className="text-[#5F5768]">End:</strong>{" "}
                      {item.ends_at ? formatAnnouncementIstDateTime(item.ends_at) : "Until ended"}
                    </span>
                    <span>
                      <strong className="text-[#5F5768]">Created by:</strong> {item.created_by_name}
                    </span>
                    {item.audience_type === "selected" && item.target_business_ids.length > 0 && (
                      <span className="truncate max-w-md">
                        <strong className="text-[#5F5768]">Targets:</strong>{" "}
                        {item.target_business_ids
                          .map((id) => businessNameMap.get(id) || id)
                          .join(", ")}
                      </span>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Card className="border-[#EAE5EF] bg-[#FAFAFC]">
        <CardHeader className="p-4 pb-1">
          <CardTitle className="text-xs font-semibold text-[#18121F]">
            Availability Note
          </CardTitle>
          <CardDescription className="text-[11px] text-[#5F5768]">
            In-app system announcement banners display only while the MemSubs application server is reachable. They cannot display during a complete server outage.
          </CardDescription>
        </CardHeader>
      </Card>

      {/* Create / Edit Announcement Dialog */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen} className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {form.id ? "Edit System Announcement" : "Create System Announcement"}
          </DialogTitle>
          <DialogDescription>
            Configure the message, severity, audience, and schedule (Asia/Kolkata IST). Preview the banner below before publishing.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-xs">
          {formError && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
            >
              {formError}
            </div>
          )}

          <div className="space-y-1">
            <label htmlFor="ann-title" className="font-semibold text-[#18121F] block">
              Title *
            </label>
            <Input
              id="ann-title"
              maxLength={160}
              placeholder="e.g. Scheduled Maintenance Tonight (11:00 PM – 11:30 PM IST)"
              value={form.title}
              onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="ann-message" className="font-semibold text-[#18121F] block">
              Message *
            </label>
            <textarea
              id="ann-message"
              rows={4}
              maxLength={2000}
              placeholder="Write a clear, concise message for Business Admins..."
              value={form.message}
              onChange={(e) => setForm((p) => ({ ...p, message: e.target.value }))}
              className="w-full rounded-lg border border-[#EAE5EF] bg-white p-3 text-xs text-[#18121F] focus:outline-none focus:ring-2 focus:ring-[#A855F7]/30"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="ann-type" className="font-semibold text-[#18121F] block">
                Announcement Type
              </label>
              <select
                id="ann-type"
                value={form.announcement_type}
                onChange={(e) =>
                  setForm((p) => ({ ...p, announcement_type: e.target.value as AnnouncementType }))
                }
                className="h-10 w-full rounded-lg border border-[#EAE5EF] bg-white px-3 text-xs text-[#18121F]"
              >
                <option value="information">Information (Blue · Dismissible)</option>
                <option value="important">Important (Amber · Dismissible)</option>
                <option value="maintenance">Maintenance (Amber · Accessible pill)</option>
                <option value="service_disruption">Service Disruption (Red · Pinned)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="ann-audience" className="font-semibold text-[#18121F] block">
                Display Audience
              </label>
              <select
                id="ann-audience"
                value={form.audience_type}
                onChange={(e) =>
                  setForm((p) => ({ ...p, audience_type: e.target.value as AnnouncementAudience }))
                }
                className="h-10 w-full rounded-lg border border-[#EAE5EF] bg-white px-3 text-xs text-[#18121F]"
              >
                <option value="all">All Businesses</option>
                <option value="selected">Selected Businesses</option>
              </select>
            </div>
          </div>

          {form.audience_type === "selected" && (
            <div className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[#18121F]">
                  Select Target Businesses ({form.target_business_ids.length} selected)
                </span>
                {form.target_business_ids.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setForm((p) => ({ ...p, target_business_ids: [] }))}
                    className="text-[11px] font-semibold text-[#581C87] hover:underline cursor-pointer"
                  >
                    Clear all
                  </button>
                )}
              </div>
              <Input
                value={businessSearch}
                onChange={(e) => setBusinessSearch(e.target.value)}
                placeholder="Filter businesses by name or code..."
                className="h-8 text-xs bg-white"
              />
              <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                {filteredBusinesses.map((b) => {
                  const checked = form.target_business_ids.includes(b.id);
                  return (
                    <label
                      key={b.id}
                      className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-white cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleBusinessTarget(b.id)}
                        className="rounded border-[#C4B5D4] text-[#581C87]"
                      />
                      <span className="font-medium text-[#18121F] truncate">{b.name}</span>
                      {b.business_code && (
                        <span className="font-mono text-[10px] text-[#716879] ml-auto shrink-0">
                          {b.business_code}
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="ann-start" className="font-semibold text-[#18121F] block">
                Start Date & Time (IST)
              </label>
              <Input
                id="ann-start"
                type="datetime-local"
                value={form.starts_at_local}
                onChange={(e) => setForm((p) => ({ ...p, starts_at_local: e.target.value }))}
              />
              <p className="text-[10px] text-[#716879]">
                Required for scheduling. Ignored when publishing immediately.
              </p>
            </div>
            <div className="space-y-1">
              <label htmlFor="ann-end" className="font-semibold text-[#18121F] block">
                End Date & Time (IST, optional)
              </label>
              <Input
                id="ann-end"
                type="datetime-local"
                value={form.ends_at_local}
                onChange={(e) => setForm((p) => ({ ...p, ends_at_local: e.target.value }))}
              />
              <p className="text-[10px] text-[#716879]">
                Leave blank to keep active until ended manually.
              </p>
            </div>
          </div>

          {/* Live Banner Preview */}
          <div className="space-y-1.5 pt-2 border-t border-[#EAE5EF]">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#5F5768]">
              <Eye className="w-3.5 h-3.5 text-[#581C87]" aria-hidden={true} />
              Live Banner Preview (Business Admin View)
            </div>
            <AnnouncementBannerItem
              title={form.title.trim() || "Announcement title preview"}
              message={
                form.message.trim() ||
                "Your announcement message will appear cleanly at the top of the Business Admin workspace."
              }
              announcementType={form.announcement_type}
              startsAt={form.starts_at_local ? `${form.starts_at_local}:00+05:30` : null}
              endsAt={form.ends_at_local ? `${form.ends_at_local}:00+05:30` : null}
              dismissible={ANNOUNCEMENT_TYPE_META[form.announcement_type].dismissible}
              onDismiss={() => undefined}
            />
          </div>

          <DialogFooter className="flex-wrap gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setModalOpen(false)}
              disabled={Boolean(savingMode)}
            >
              Close
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={Boolean(savingMode)}
              onClick={() => void handleSave("draft")}
              className="gap-1.5"
            >
              {savingMode === "draft" && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Save Draft
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={Boolean(savingMode)}
              onClick={() => void handleSave("schedule")}
              className="gap-1.5 border-[#D8C4EC] text-[#581C87] hover:bg-[#FAF7FC]"
            >
              {savingMode === "schedule" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CalendarClock className="w-3.5 h-3.5" />
              )}
              Schedule
            </Button>
            <Button
              type="button"
              disabled={Boolean(savingMode)}
              onClick={() => void handleSave("publish_now")}
              className="gap-1.5 bg-[#581C87] hover:bg-[#3B0764] text-white"
            >
              {savingMode === "publish_now" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5" />
              )}
              Publish Now
            </Button>
          </DialogFooter>
        </div>
      </Dialog>

      <ConfirmDialog
        open={Boolean(confirmAction)}
        onOpenChange={(open) => {
          if (!open) setConfirmAction(null);
        }}
        title={
          confirmAction?.action === "end"
            ? "End Active Announcement?"
            : "Cancel Announcement?"
        }
        description={
          confirmAction?.action === "end"
            ? "This announcement will be marked Completed and removed immediately from all Business Admin banners."
            : "This announcement will be marked Cancelled and will not appear to Business Admins."
        }
        confirmLabel={confirmAction?.action === "end" ? "End Now" : "Cancel Announcement"}
        destructive={confirmAction?.action === "cancel"}
        loading={Boolean(confirmAction && actionBusyId === confirmAction.announcement.id)}
        onConfirm={() => {
          if (confirmAction) {
            void handleQuickLifecycle(confirmAction.announcement, confirmAction.action);
          }
        }}
      />
    </div>
  );
}
