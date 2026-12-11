"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Bell,
  Check,
  CheckCheck,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { Dialog, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/utils";
import { formatRelativeTime, getNotificationIconMeta } from "@/components/layout/notification-meta";
import type { AppNotification } from "@/types";

const HISTORY_PAGE_SIZE = 20;

interface NotificationsHistoryResponse {
  notifications: AppNotification[];
  unreadCount: number;
  totalCount: number;
  hasMore: boolean;
}

export interface NotificationHistoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onMutated?: () => void;
}

export function NotificationHistoryDialog({
  open,
  onOpenChange,
  onMutated,
}: NotificationHistoryDialogProps) {
  const router = useRouter();
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [busyAll, setBusyAll] = useState(false);
  const [error, setError] = useState("");

  const loadPage = useCallback(
    async (opts: { offset: number; append: boolean; sync: boolean; targetFilter: "all" | "unread" }) => {
      if (opts.append) setLoadingMore(true);
      else setLoading(true);

      try {
        const res = await fetch(
          `/api/notifications?limit=${HISTORY_PAGE_SIZE}&offset=${opts.offset}&filter=${opts.targetFilter}&sync=${opts.sync ? "1" : "0"}`,
          { cache: "no-store" }
        );
        if (!res.ok) throw new Error("Could not load notifications.");
        const data = (await res.json()) as NotificationsHistoryResponse;
        const nextList = Array.isArray(data.notifications) ? data.notifications : [];
        setItems((prev) => (opts.append ? [...prev, ...nextList] : nextList));
        setUnreadCount(Math.max(0, Number(data.unreadCount || 0)));
        setTotalCount(Math.max(0, Number(data.totalCount || 0)));
        setHasMore(Boolean(data.hasMore));
        setError("");
      } catch {
        setError("Could not load notification history.");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!open) return;
    let active = true;
    fetch(
      `/api/notifications?limit=${HISTORY_PAGE_SIZE}&offset=0&filter=${filter}&sync=1`,
      { cache: "no-store" }
    )
      .then(async (res) => {
        if (!res.ok) throw new Error("Could not load notifications.");
        return (await res.json()) as NotificationsHistoryResponse;
      })
      .then((data) => {
        if (!active) return;
        const nextList = Array.isArray(data.notifications) ? data.notifications : [];
        setItems(nextList);
        setUnreadCount(Math.max(0, Number(data.unreadCount || 0)));
        setTotalCount(Math.max(0, Number(data.totalCount || 0)));
        setHasMore(Boolean(data.hasMore));
        setError("");
      })
      .catch(() => {
        if (active) setError("Could not load notification history.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, filter]);

  const handleMarkAsRead = async (item: AppNotification) => {
    if (item.is_read) return;
    const nowIso = new Date().toISOString();
    setItems((prev) => {
      const updated = prev.map((row) =>
        row.id === item.id ? { ...row, is_read: true, read_at: nowIso } : row
      );
      return filter === "unread" ? updated.filter((row) => !row.is_read) : updated;
    });
    setUnreadCount((prev) => Math.max(0, prev - 1));
    if (filter === "unread") setTotalCount((prev) => Math.max(0, prev - 1));

    try {
      const res = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "mark_read", id: item.id }),
      });
      if (!res.ok) throw new Error("Failed");
      onMutated?.();
    } catch {
      void loadPage({ offset: 0, append: false, sync: false, targetFilter: filter });
    }
  };

  const handleMarkAllAsRead = async () => {
    if (unreadCount === 0 || busyAll) return;
    setBusyAll(true);
    const nowIso = new Date().toISOString();
    setItems((prev) =>
      filter === "unread"
        ? []
        : prev.map((row) => ({ ...row, is_read: true, read_at: row.read_at || nowIso }))
    );
    setUnreadCount(0);
    if (filter === "unread") {
      setTotalCount(0);
      setHasMore(false);
    }

    try {
      const res = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "mark_all_read" }),
      });
      if (!res.ok) throw new Error("Failed");
      onMutated?.();
    } catch {
      void loadPage({ offset: 0, append: false, sync: false, targetFilter: filter });
    } finally {
      setBusyAll(false);
    }
  };

  const handleNavigate = (item: AppNotification) => {
    onOpenChange(false);
    if (!item.is_read) {
      void handleMarkAsRead(item);
    }
    if (item.action_url) {
      router.push(item.action_url);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      className="max-w-2xl p-0 sm:p-0 flex flex-col max-h-[86vh] overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 pt-4 pb-3 sm:px-6 sm:pt-5 sm:pb-4 border-b border-[#EAE5EF] bg-[#FAFAFC]">
        <DialogHeader className="mb-3">
          <div className="flex items-center gap-2.5">
            <DialogTitle className="text-base sm:text-lg font-bold text-[#18121F]">
              Notification History
            </DialogTitle>
            {unreadCount > 0 && (
              <span className="inline-flex items-center rounded-full bg-[#F3EFF7] border border-[#E5DAF1] px-2.5 py-0.5 text-[11px] font-semibold text-[#581C87]">
                {unreadCount} unread
              </span>
            )}
          </div>
          <DialogDescription className="text-xs text-[#716879]">
            Review alerts, payment updates, and membership reminders.
          </DialogDescription>
        </DialogHeader>

        {/* Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-lg border border-[#EAE5EF] bg-white p-0.5">
            {(["all", "unread"] as const).map((tab) => {
              const active = filter === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilter(tab)}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
                    active
                      ? "bg-[#581C87] text-white"
                      : "text-[#595063] hover:text-[#18121F]"
                  }`}
                >
                  {tab === "all" ? "All" : "Unread"}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                void loadPage({ offset: 0, append: false, sync: true, targetFilter: filter })
              }
              disabled={loading}
              className="h-8 px-2.5 text-xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>

            {unreadCount > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleMarkAllAsRead}
                disabled={busyAll}
                className="h-8 px-2.5 text-xs text-[#581C87] border-[#E5DAF1] hover:bg-[#F3EFF7]"
              >
                {busyAll ? (
                  <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                ) : (
                  <CheckCheck className="h-3.5 w-3.5 mr-1.5" />
                )}
                Mark all read
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Scrollable History List */}
      <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[#F2EEF6]">
        {loading && items.length === 0 ? (
          <div className="p-6 space-y-3">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="flex items-start gap-3 animate-pulse">
                <div className="h-9 w-9 rounded-lg bg-[#F3EFF7] shrink-0" />
                <div className="flex-1 space-y-2 py-0.5">
                  <div className="h-3.5 w-1/3 rounded bg-[#F3EFF7]" />
                  <div className="h-3 w-3/4 rounded bg-[#F6F3FA]" />
                </div>
              </div>
            ))}
          </div>
        ) : error && items.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <AlertCircle className="h-7 w-7 text-red-500 mx-auto mb-2" />
            <p className="text-sm text-[#716879] mb-3">{error}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                void loadPage({ offset: 0, append: false, sync: true, targetFilter: filter })
              }
            >
              Try again
            </Button>
          </div>
        ) : items.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <div className="mx-auto mb-3 h-11 w-11 rounded-full bg-[#F3EFF7] flex items-center justify-center text-[#581C87]">
              <Bell className="h-5 w-5" />
            </div>
            <p className="text-sm font-semibold text-[#18121F]">
              {filter === "unread" ? "No unread notifications" : "No notifications yet"}
            </p>
            <p className="text-xs text-[#716879] mt-1">
              {filter === "unread"
                ? "All caught up! Switch to All to review past updates."
                : "Important alerts and updates will appear here automatically."}
            </p>
          </div>
        ) : (
          items.map((item) => {
            const { Icon, badgeBg } = getNotificationIconMeta(item.event_type);
            return (
              <div
                key={item.id}
                className={`flex items-start gap-3 px-4 py-3.5 sm:px-6 transition ${
                  item.is_read ? "bg-white hover:bg-[#FAFAFC]" : "bg-[#FBF9FE] hover:bg-[#F6F1FC]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => handleNavigate(item)}
                  className="flex-1 min-w-0 flex items-start gap-3 text-left cursor-pointer"
                >
                  <span
                    className={`mt-0.5 h-9 w-9 rounded-lg border flex items-center justify-center shrink-0 ${badgeBg}`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p
                        className={`text-sm ${
                          item.is_read
                            ? "font-medium text-[#342A3E]"
                            : "font-semibold text-[#18121F]"
                        }`}
                      >
                        {item.title}
                      </p>
                      {!item.is_read && (
                        <span className="inline-flex items-center rounded-full bg-[#581C87]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#581C87]">
                          New
                        </span>
                      )}
                    </div>
                    <p className="text-xs sm:text-[13px] text-[#595063] mt-0.5 leading-relaxed">
                      {item.message}
                    </p>
                    <p className="text-[11px] text-[#8E8499] mt-1.5">
                      {formatRelativeTime(item.created_at)} · {formatDate(item.created_at)}
                    </p>
                  </div>
                </button>

                {!item.is_read && (
                  <button
                    type="button"
                    onClick={() => void handleMarkAsRead(item)}
                    title="Mark as read"
                    aria-label={`Mark "${item.title}" as read`}
                    className="mt-0.5 inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-[#716879] hover:text-[#581C87] hover:bg-[#F3EFF7] hover:border-[#E5DAF1] transition shrink-0 cursor-pointer"
                  >
                    <Check className="h-4 w-4" />
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Footer */}
      <div className="px-4 py-3 sm:px-6 border-t border-[#EAE5EF] bg-[#FAFAFC] flex items-center justify-between gap-2">
        <span className="text-xs text-[#716879]">
          Showing {items.length} of {totalCount}
        </span>
        {hasMore && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loadingMore}
            onClick={() =>
              void loadPage({
                offset: items.length,
                append: true,
                sync: false,
                targetFilter: filter,
              })
            }
            className="h-8 text-xs"
          >
            {loadingMore ? (
              <>
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                Loading...
              </>
            ) : (
              "Load more"
            )}
          </Button>
        )}
      </div>
    </Dialog>
  );
}
