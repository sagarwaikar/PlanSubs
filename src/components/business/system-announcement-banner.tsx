"use client";

import React, { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Info,
  Wrench,
  X,
} from "lucide-react";
import {
  ANNOUNCEMENT_TYPE_META,
  formatAnnouncementIstDateTime,
  type AnnouncementType,
  type BusinessVisibleAnnouncement,
} from "@/lib/system-announcements";

const TYPE_STYLES: Record<
  AnnouncementType,
  {
    container: string;
    iconWrap: string;
    badge: string;
    dismissBtn: string;
    Icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  }
> = {
  information: {
    container: "border-blue-200 bg-blue-50/90 text-blue-950",
    iconWrap: "bg-blue-100 text-blue-700",
    badge: "bg-blue-100 text-blue-800 border-blue-200",
    dismissBtn: "text-blue-700 hover:bg-blue-100 focus-visible:ring-blue-400",
    Icon: Info,
  },
  important: {
    container: "border-amber-200 bg-amber-50/90 text-amber-950",
    iconWrap: "bg-amber-100 text-amber-800",
    badge: "bg-amber-100 text-amber-900 border-amber-200",
    dismissBtn: "text-amber-800 hover:bg-amber-100 focus-visible:ring-amber-400",
    Icon: AlertCircle,
  },
  maintenance: {
    container: "border-amber-300 bg-amber-50/95 text-amber-950",
    iconWrap: "bg-amber-100 text-amber-800",
    badge: "bg-amber-100 text-amber-900 border-amber-300",
    dismissBtn: "text-amber-800 hover:bg-amber-100 focus-visible:ring-amber-400",
    Icon: Wrench,
  },
  service_disruption: {
    container: "border-rose-300 bg-rose-50/95 text-rose-950",
    iconWrap: "bg-rose-100 text-rose-700",
    badge: "bg-rose-100 text-rose-800 border-rose-300",
    dismissBtn: "text-rose-700 hover:bg-rose-100 focus-visible:ring-rose-400",
    Icon: AlertTriangle,
  },
};

export interface AnnouncementBannerItemProps {
  title: string;
  message: string;
  announcementType: AnnouncementType;
  startsAt?: string | null;
  endsAt?: string | null;
  dismissible?: boolean;
  onDismiss?: () => void;
  dismissBusy?: boolean;
}

export function AnnouncementBannerItem({
  title,
  message,
  announcementType,
  startsAt,
  endsAt,
  dismissible = false,
  onDismiss,
  dismissBusy = false,
}: AnnouncementBannerItemProps) {
  const style = TYPE_STYLES[announcementType] ?? TYPE_STYLES.information;
  const Icon = style.Icon;
  const meta = ANNOUNCEMENT_TYPE_META[announcementType] ?? ANNOUNCEMENT_TYPE_META.information;

  const scheduleText =
    announcementType === "maintenance" || announcementType === "service_disruption" || endsAt
      ? startsAt && endsAt
        ? `${formatAnnouncementIstDateTime(startsAt)} – ${formatAnnouncementIstDateTime(endsAt)}`
        : endsAt
          ? `Until ${formatAnnouncementIstDateTime(endsAt)}`
          : startsAt
            ? `From ${formatAnnouncementIstDateTime(startsAt)}`
            : ""
      : "";

  return (
    <div
      role={announcementType === "service_disruption" ? "alert" : "status"}
      className={`rounded-xl border px-3.5 py-3 shadow-2xs transition-colors ${style.container}`}
    >
      <div className="flex items-start gap-3">
        <div
          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${style.iconWrap}`}
        >
          <Icon className="h-4 w-4" aria-hidden={true} />
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span
              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${style.badge}`}
            >
              {meta.label}
            </span>
            <p className="text-xs sm:text-[13px] font-bold leading-snug break-words">
              {title}
            </p>
          </div>
          <p className="text-xs leading-relaxed whitespace-pre-line break-words opacity-90">
            {message}
          </p>
          {scheduleText && (
            <p className="text-[11px] font-medium opacity-75 tabular-nums">{scheduleText}</p>
          )}
        </div>

        {dismissible && onDismiss && (
          <button
            type="button"
            disabled={dismissBusy}
            onClick={onDismiss}
            aria-label={`Dismiss announcement: ${title}`}
            title={
              announcementType === "maintenance"
                ? "Minimize maintenance notice"
                : "Dismiss announcement"
            }
            className={`shrink-0 rounded-lg p-1.5 transition focus-visible:outline-none focus-visible:ring-2 cursor-pointer disabled:opacity-50 ${style.dismissBtn}`}
          >
            <X className="h-4 w-4" aria-hidden={true} />
          </button>
        )}
      </div>
    </div>
  );
}

export function SystemAnnouncementBanner() {
  const pathname = usePathname();
  const [announcements, setAnnouncements] = useState<BusinessVisibleAnnouncement[]>([]);
  const [dismissingId, setDismissingId] = useState<string | null>(null);
  const [expandedMaintenanceIds, setExpandedMaintenanceIds] = useState<Record<string, boolean>>({});
  const [showAllStacked, setShowAllStacked] = useState(false);

  const loadAnnouncements = useCallback(async () => {
    try {
      const res = await fetch("/api/business/announcements", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { announcements?: BusinessVisibleAnnouncement[] };
      if (Array.isArray(data.announcements)) {
        setAnnouncements(data.announcements);
      }
    } catch {
      // Fail silently — never block the business workspace if banner fetch fails
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadAnnouncements();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [pathname, loadAnnouncements]);

  useEffect(() => {
    const onFocus = () => void loadAnnouncements();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [loadAnnouncements]);

  const handleDismiss = async (item: BusinessVisibleAnnouncement) => {
    setDismissingId(item.id);
    try {
      const res = await fetch(`/api/business/announcements/${encodeURIComponent(item.id)}/dismiss`, {
        method: "POST",
      });
      if (res.ok) {
        if (item.announcement_type === "maintenance") {
          setAnnouncements((prev) =>
            prev.map((a) => (a.id === item.id ? { ...a, minimized_by_user: true } : a))
          );
          setExpandedMaintenanceIds((prev) => ({ ...prev, [item.id]: false }));
        } else {
          setAnnouncements((prev) => prev.filter((a) => a.id !== item.id));
        }
      }
    } finally {
      setDismissingId(null);
    }
  };

  if (announcements.length === 0) return null;

  const expandedBanners = announcements.filter(
    (a) => !a.minimized_by_user || expandedMaintenanceIds[a.id]
  );
  const minimizedMaintenance = announcements.filter(
    (a) => a.minimized_by_user && !expandedMaintenanceIds[a.id]
  );

  const visibleExpanded = showAllStacked ? expandedBanners : expandedBanners.slice(0, 2);
  const hiddenCount = Math.max(0, expandedBanners.length - visibleExpanded.length);

  return (
    <div
      aria-label="System announcements"
      className="mx-auto w-full max-w-[1440px] px-4 pt-3 sm:px-6 lg:px-8 space-y-2"
    >
      {visibleExpanded.map((item) => (
        <AnnouncementBannerItem
          key={item.id}
          title={item.title}
          message={item.message}
          announcementType={item.announcement_type}
          startsAt={item.starts_at}
          endsAt={item.ends_at}
          dismissible={item.is_dismissible}
          dismissBusy={dismissingId === item.id}
          onDismiss={item.is_dismissible ? () => void handleDismiss(item) : undefined}
        />
      ))}

      {hiddenCount > 0 && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => setShowAllStacked(true)}
            className="inline-flex items-center gap-1 rounded-lg border border-[#EAE5EF] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#581C87] hover:bg-[#FAF7FC] cursor-pointer"
          >
            <ChevronDown className="h-3.5 w-3.5" aria-hidden={true} />
            Show {hiddenCount} more {hiddenCount === 1 ? "announcement" : "announcements"}
          </button>
        </div>
      )}

      {showAllStacked && expandedBanners.length > 2 && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => setShowAllStacked(false)}
            className="inline-flex items-center gap-1 rounded-lg border border-[#EAE5EF] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#5F5768] hover:bg-[#FAF7FC] cursor-pointer"
          >
            <ChevronUp className="h-3.5 w-3.5" aria-hidden={true} />
            Show fewer announcements
          </button>
        </div>
      )}

      {minimizedMaintenance.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {minimizedMaintenance.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() =>
                setExpandedMaintenanceIds((prev) => ({ ...prev, [item.id]: true }))
              }
              className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 transition cursor-pointer"
            >
              <Wrench className="h-3 w-3 text-amber-700" aria-hidden={true} />
              <span className="truncate max-w-[260px]">Maintenance: {item.title}</span>
              <span className="underline">View</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
