"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertCircle,
  Bell,
  Check,
  CheckCheck,
  Loader2,
} from "lucide-react";
import { NotificationHistoryDialog } from "@/components/layout/notification-history-dialog";
import { formatRelativeTime, getNotificationIconMeta } from "@/components/layout/notification-meta";
import type { AppNotification } from "@/types";

const POLL_INTERVAL_MS = 60_000;
const DROPDOWN_LIMIT = 10;

interface NotificationsResponse {
  notifications: AppNotification[];
  unreadCount: number;
  totalCount: number;
  hasMore: boolean;
}

export interface NotificationBellProps {
  onOpenHistory?: () => void;
}

export function NotificationBell({ onOpenHistory }: NotificationBellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const containerRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [expandedCount, setExpandedCount] = useState(DROPDOWN_LIMIT);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyAll, setBusyAll] = useState(false);
  const [error, setError] = useState("");

  const fetchNotifications = useCallback(
    async (opts?: { limit?: number; sync?: boolean }) => {
      const limit = opts?.limit ?? expandedCount;
      const sync = opts?.sync !== false;
      try {
        const res = await fetch(
          `/api/notifications?limit=${limit}&offset=0&sync=${sync ? "1" : "0"}`,
          { cache: "no-store" }
        );
        if (!res.ok) {
          throw new Error("Could not load notifications.");
        }
        const data = (await res.json()) as NotificationsResponse;
        setNotifications(Array.isArray(data.notifications) ? data.notifications : []);
        setUnreadCount(Math.max(0, Number(data.unreadCount || 0)));
        setTotalCount(Math.max(0, Number(data.totalCount || 0)));
        setError("");
      } catch {
        setError("Could not refresh notifications.");
      } finally {
        setLoading(false);
      }
    },
    [expandedCount]
  );

  // Initial load + route change refresh
  useEffect(() => {
    let active = true;
    fetch(`/api/notifications?limit=${expandedCount}&offset=0&sync=1`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error("Could not load notifications.");
        return (await res.json()) as NotificationsResponse;
      })
      .then((data) => {
        if (!active) return;
        setNotifications(Array.isArray(data.notifications) ? data.notifications : []);
        setUnreadCount(Math.max(0, Number(data.unreadCount || 0)));
        setTotalCount(Math.max(0, Number(data.totalCount || 0)));
        setError("");
      })
      .catch(() => {
        if (active) setError("Could not refresh notifications.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [pathname, expandedCount]);

  // Visibility-aware polling (no WebSockets)
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void fetchNotifications({ limit: expandedCount, sync: true });
      }
    };
    const handleCustomRefresh = () => {
      void fetchNotifications({ limit: expandedCount, sync: true });
    };

    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchNotifications({ limit: expandedCount, sync: true });
      }
    }, POLL_INTERVAL_MS);

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("memsubs:notifications-refresh", handleCustomRefresh);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("memsubs:notifications-refresh", handleCustomRefresh);
    };
  }, [expandedCount, fetchNotifications]);

  // Close on outside click or Escape
  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const toggleOpen = () => {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (nextOpen) {
      setExpandedCount(DROPDOWN_LIMIT);
      void fetchNotifications({ limit: DROPDOWN_LIMIT, sync: true });
    }
  };

  const handleMarkAsRead = async (notification: AppNotification) => {
    if (notification.is_read) return;

    // Optimistic state update
    setNotifications((prev) =>
      prev.map((item) =>
        item.id === notification.id
          ? { ...item, is_read: true, read_at: new Date().toISOString() }
          : item
      )
    );
    setUnreadCount((prev) => Math.max(0, prev - 1));

    try {
      const res = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "mark_read", id: notification.id }),
      });
      if (!res.ok) throw new Error("Failed");
    } catch {
      void fetchNotifications({ limit: expandedCount, sync: false });
    }
  };

  const handleMarkAllAsRead = async () => {
    if (unreadCount === 0 || busyAll) return;
    setBusyAll(true);
    const nowIso = new Date().toISOString();

    setNotifications((prev) =>
      prev.map((item) => ({ ...item, is_read: true, read_at: item.read_at || nowIso }))
    );
    setUnreadCount(0);

    try {
      const res = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "mark_all_read" }),
      });
      if (!res.ok) throw new Error("Failed");
    } catch {
      void fetchNotifications({ limit: expandedCount, sync: false });
    } finally {
      setBusyAll(false);
    }
  };

  const handleOpenNotification = async (item: AppNotification) => {
    setOpen(false);
    if (!item.is_read) {
      void handleMarkAsRead(item);
    }
    if (item.action_url) {
      router.push(item.action_url);
    }
  };

  const handleViewAll = () => {
    setOpen(false);
    if (onOpenHistory) {
      onOpenHistory();
      return;
    }
    setHistoryOpen(true);
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={toggleOpen}
        aria-label={
          unreadCount > 0
            ? `Notifications (${unreadCount} unread)`
            : "Notifications"
        }
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Notifications"
        className="relative inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#EAE5EF] bg-white text-[#342A3E] hover:bg-[#F3EFF7] hover:text-[#581C87] hover:border-[#D8C9E8] transition cursor-pointer"
      >
        <Bell className="h-4 w-4 shrink-0" />
        {unreadCount > 0 && (
          <span
            data-testid="notification-unread-badge"
            className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 inline-flex items-center justify-center rounded-full bg-[#581C87] text-white text-[10px] font-bold leading-none ring-2 ring-white shadow-xs"
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Recent notifications"
          className="fixed inset-x-3 top-[74px] sm:inset-auto sm:absolute sm:right-0 sm:top-[calc(100%+8px)] sm:w-[390px] z-50 rounded-2xl border border-[#EAE5EF] bg-white shadow-[var(--memsubs-shadow-pop)] overflow-hidden"
        >
          {/* Header */}
          <div className="px-4 py-3 border-b border-[#EAE5EF] bg-[#FAFAFC] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-sm font-semibold text-[#18121F]">Notifications</span>
              {unreadCount > 0 && (
                <span className="inline-flex items-center rounded-full bg-[#F3EFF7] border border-[#E5DAF1] px-2 py-0.5 text-[11px] font-semibold text-[#581C87]">
                  {unreadCount} new
                </span>
              )}
            </div>

            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllAsRead}
                disabled={busyAll}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#581C87] hover:text-[#3B0764] disabled:opacity-50 cursor-pointer shrink-0"
              >
                {busyAll ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCheck className="h-3.5 w-3.5" />
                )}
                Mark all as read
              </button>
            )}
          </div>

          {/* Body */}
          <div className="max-h-[min(65vh,420px)] overflow-y-auto divide-y divide-[#F2EEF6]">
            {loading && notifications.length === 0 ? (
              <div className="p-4 space-y-3">
                {[0, 1, 2].map((idx) => (
                  <div key={idx} className="flex items-start gap-3 animate-pulse">
                    <div className="h-8 w-8 rounded-lg bg-[#F3EFF7] shrink-0" />
                    <div className="flex-1 space-y-2 py-0.5">
                      <div className="h-3 w-2/5 rounded bg-[#F3EFF7]" />
                      <div className="h-3 w-4/5 rounded bg-[#F6F3FA]" />
                    </div>
                  </div>
                ))}
              </div>
            ) : error && notifications.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <AlertCircle className="h-6 w-6 text-red-500 mx-auto mb-2" />
                <p className="text-xs text-[#716879] mb-2">{error}</p>
                <button
                  type="button"
                  onClick={() => void fetchNotifications({ limit: expandedCount, sync: true })}
                  className="text-xs font-semibold text-[#581C87] hover:underline cursor-pointer"
                >
                  Try again
                </button>
              </div>
            ) : notifications.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <div className="mx-auto mb-2.5 h-10 w-10 rounded-full bg-[#F3EFF7] flex items-center justify-center text-[#581C87]">
                  <Bell className="h-4.5 w-4.5" />
                </div>
                <p className="text-sm font-semibold text-[#18121F]">You&apos;re all caught up</p>
                <p className="text-xs text-[#716879] mt-1">
                  No notifications to display right now.
                </p>
              </div>
            ) : (
              notifications.map((item) => {
                const { Icon, badgeBg } = getNotificationIconMeta(item.event_type);
                return (
                  <div
                    key={item.id}
                    className={`group flex items-start gap-3 px-4 py-3 transition ${
                      item.is_read ? "bg-white hover:bg-[#FAFAFC]" : "bg-[#FBF9FE] hover:bg-[#F6F1FC]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void handleOpenNotification(item)}
                      className="flex-1 min-w-0 flex items-start gap-3 text-left cursor-pointer"
                    >
                      <span
                        className={`mt-0.5 h-8 w-8 rounded-lg border flex items-center justify-center shrink-0 ${badgeBg}`}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <p
                            className={`text-xs truncate ${
                              item.is_read
                                ? "font-medium text-[#342A3E]"
                                : "font-semibold text-[#18121F]"
                            }`}
                          >
                            {item.title}
                          </p>
                          {!item.is_read && (
                            <span
                              className="h-1.5 w-1.5 rounded-full bg-[#581C87] shrink-0"
                              aria-label="Unread"
                            />
                          )}
                        </div>
                        <p className="text-xs text-[#595063] mt-0.5 line-clamp-2 leading-relaxed">
                          {item.message}
                        </p>
                        <p className="text-[11px] text-[#8E8499] mt-1">
                          {formatRelativeTime(item.created_at)}
                        </p>
                      </div>
                    </button>

                    {!item.is_read && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleMarkAsRead(item);
                        }}
                        title="Mark as read"
                        aria-label={`Mark "${item.title}" as read`}
                        className="mt-0.5 h-7 w-7 rounded-md flex items-center justify-center text-[#716879] hover:text-[#581C87] hover:bg-[#F3EFF7] transition shrink-0 cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Footer */}
          <div className="px-4 py-2.5 border-t border-[#EAE5EF] bg-[#FAFAFC] flex items-center justify-between gap-2">
            <span className="text-[11px] text-[#716879]">
              {totalCount > 0
                ? `Showing ${notifications.length} of ${totalCount}`
                : "Up to date"}
            </span>
            <button
              type="button"
              onClick={handleViewAll}
              className="text-xs font-semibold text-[#581C87] hover:text-[#3B0764] transition cursor-pointer"
            >
              View all
            </button>
          </div>
        </div>
      )}

      {!onOpenHistory && (
        <NotificationHistoryDialog
          open={historyOpen}
          onOpenChange={setHistoryOpen}
          onMutated={() => void fetchNotifications({ limit: DROPDOWN_LIMIT, sync: false })}
        />
      )}
    </div>
  );
}
