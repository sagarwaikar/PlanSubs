export const ANNOUNCEMENT_TIMEZONE = "Asia/Kolkata";

export const ANNOUNCEMENT_TYPES = [
  "information",
  "important",
  "maintenance",
  "service_disruption",
] as const;

export type AnnouncementType = (typeof ANNOUNCEMENT_TYPES)[number];

export const ANNOUNCEMENT_AUDIENCES = ["all", "selected"] as const;
export type AnnouncementAudience = (typeof ANNOUNCEMENT_AUDIENCES)[number];

export const ANNOUNCEMENT_STATUSES = [
  "draft",
  "scheduled",
  "active",
  "completed",
  "cancelled",
] as const;

export type AnnouncementStatus = (typeof ANNOUNCEMENT_STATUSES)[number];

export interface SystemAnnouncementRecord {
  id: string;
  title: string;
  message: string;
  announcement_type: AnnouncementType;
  audience_type: AnnouncementAudience;
  target_business_ids: string[];
  starts_at: string | null;
  ends_at: string | null;
  status: AnnouncementStatus;
  effective_status: AnnouncementStatus;
  is_dismissible: boolean;
  created_by_user_id: string | null;
  created_by_name: string;
  created_at: string;
  updated_at: string;
}

export interface BusinessVisibleAnnouncement extends SystemAnnouncementRecord {
  /**
   * For maintenance notices, users can minimize/dismiss the expanded banner
   * while keeping a compact accessible pill visible.
   */
  minimized_by_user: boolean;
}

export const ANNOUNCEMENT_TYPE_META: Record<
  AnnouncementType,
  {
    label: string;
    priority: number;
    dismissible: boolean;
    keepCompactWhenDismissed: boolean;
  }
> = {
  service_disruption: {
    label: "Service Disruption",
    priority: 0,
    dismissible: false,
    keepCompactWhenDismissed: false,
  },
  maintenance: {
    label: "Maintenance",
    priority: 1,
    dismissible: true,
    keepCompactWhenDismissed: true,
  },
  important: {
    label: "Important",
    priority: 2,
    dismissible: true,
    keepCompactWhenDismissed: false,
  },
  information: {
    label: "Information",
    priority: 3,
    dismissible: true,
    keepCompactWhenDismissed: false,
  },
};

export const ANNOUNCEMENT_STATUS_LABELS: Record<AnnouncementStatus, string> = {
  draft: "Draft",
  scheduled: "Scheduled",
  active: "Active",
  completed: "Completed",
  cancelled: "Cancelled",
};

export function isValidAnnouncementType(value: unknown): value is AnnouncementType {
  return (
    typeof value === "string" &&
    (ANNOUNCEMENT_TYPES as readonly string[]).includes(value)
  );
}

export function isValidAnnouncementAudience(value: unknown): value is AnnouncementAudience {
  return (
    typeof value === "string" &&
    (ANNOUNCEMENT_AUDIENCES as readonly string[]).includes(value)
  );
}

export function isValidAnnouncementStatus(value: unknown): value is AnnouncementStatus {
  return (
    typeof value === "string" &&
    (ANNOUNCEMENT_STATUSES as readonly string[]).includes(value)
  );
}

export function isAnnouncementDismissible(type: AnnouncementType): boolean {
  return ANNOUNCEMENT_TYPE_META[type]?.dismissible ?? true;
}

/**
 * Resolves the real-time effective lifecycle status against `now`.
 * Scheduled announcements automatically transition to `active` at `starts_at`,
 * and active/scheduled announcements automatically transition to `completed` at `ends_at`.
 */
export function resolveEffectiveAnnouncementStatus(
  storedStatus: AnnouncementStatus,
  startsAt: string | null,
  endsAt: string | null,
  now: Date = new Date()
): AnnouncementStatus {
  if (
    storedStatus === "draft" ||
    storedStatus === "cancelled" ||
    storedStatus === "completed"
  ) {
    return storedStatus;
  }

  const nowMs = now.getTime();
  const startMs = startsAt ? Date.parse(startsAt) : Number.NaN;
  const endMs = endsAt ? Date.parse(endsAt) : Number.NaN;

  if (Number.isFinite(endMs) && nowMs >= endMs) {
    return "completed";
  }
  if (Number.isFinite(startMs) && nowMs < startMs) {
    return "scheduled";
  }
  return "active";
}

export function isAnnouncementTargetedToBusiness(
  announcement: Pick<SystemAnnouncementRecord, "audience_type" | "target_business_ids">,
  businessId: string
): boolean {
  if (announcement.audience_type === "all") return true;
  return Array.isArray(announcement.target_business_ids) &&
    announcement.target_business_ids.includes(businessId);
}

export function sortAnnouncementsByPriority<
  T extends Pick<SystemAnnouncementRecord, "announcement_type" | "starts_at" | "created_at">,
>(list: T[]): T[] {
  return [...list].sort((a, b) => {
    const pDiff =
      (ANNOUNCEMENT_TYPE_META[a.announcement_type]?.priority ?? 9) -
      (ANNOUNCEMENT_TYPE_META[b.announcement_type]?.priority ?? 9);
    if (pDiff !== 0) return pDiff;
    const aTime = Date.parse(a.starts_at || a.created_at) || 0;
    const bTime = Date.parse(b.starts_at || b.created_at) || 0;
    return bTime - aTime;
  });
}

/**
 * Converts a datetime-local string (interpreted in Asia/Kolkata IST when no offset is given)
 * or ISO string into a normalized UTC ISO-8601 string.
 */
export function parseAnnouncementDateTime(input: unknown): string | null {
  if (input === null || input === undefined || input === "") return null;
  if (typeof input !== "string") return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Bare datetime-local value like "2026-12-24T10:30" or "2026-12-24T10:30:00" -> Asia/Kolkata (+05:30)
  const candidate = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(trimmed)
    ? `${trimmed}${trimmed.length === 16 ? ":00" : ""}+05:30`
    : trimmed;

  const parsed = new Date(candidate);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

/**
 * Converts a UTC ISO string into a `YYYY-MM-DDTHH:mm` value in Asia/Kolkata (UTC+05:30)
 * suitable for `<input type="datetime-local">`.
 */
export function isoToIstDatetimeLocal(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  // Asia/Kolkata is fixed UTC+05:30 (no DST)
  const istMs = date.getTime() + 5.5 * 60 * 60 * 1000;
  const ist = new Date(istMs);
  const yyyy = ist.getUTCFullYear();
  const mm = String(ist.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(ist.getUTCDate()).padStart(2, "0");
  const hh = String(ist.getUTCHours()).padStart(2, "0");
  const min = String(ist.getUTCMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
}

export function formatAnnouncementIstDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  try {
    return `${new Intl.DateTimeFormat("en-IN", {
      timeZone: ANNOUNCEMENT_TIMEZONE,
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(date)} IST`;
  } catch {
    return date.toISOString();
  }
}

export function normalizeTargetBusinessIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || trimmed.length > 64 || seen.has(trimmed)) continue;
    seen.add(trimmed);
    clean.push(trimmed);
  }
  return clean;
}

export interface AnnouncementValidationInput {
  title: unknown;
  message: unknown;
  announcement_type: unknown;
  audience_type: unknown;
  target_business_ids?: unknown;
  starts_at?: unknown;
  ends_at?: unknown;
  publish_mode?: unknown; // "draft" | "publish_now" | "schedule"
  status?: unknown;
}

export interface ValidatedAnnouncementPayload {
  title: string;
  message: string;
  announcement_type: AnnouncementType;
  audience_type: AnnouncementAudience;
  target_business_ids: string[];
  starts_at: string | null;
  ends_at: string | null;
  status: AnnouncementStatus;
}

export function validateAnnouncementPayload(
  input: AnnouncementValidationInput,
  now: Date = new Date()
): { ok: true; data: ValidatedAnnouncementPayload } | { ok: false; error: string } {
  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (title.length < 3 || title.length > 160) {
    return { ok: false, error: "Title must be between 3 and 160 characters." };
  }

  const message = typeof input.message === "string" ? input.message.trim() : "";
  if (message.length < 5 || message.length > 2000) {
    return { ok: false, error: "Message must be between 5 and 2,000 characters." };
  }

  const announcementType = isValidAnnouncementType(input.announcement_type)
    ? input.announcement_type
    : "information";

  const audienceType = isValidAnnouncementAudience(input.audience_type)
    ? input.audience_type
    : "all";

  const targetBusinessIds =
    audienceType === "selected" ? normalizeTargetBusinessIds(input.target_business_ids) : [];
  if (audienceType === "selected" && targetBusinessIds.length === 0) {
    return {
      ok: false,
      error: "Select at least one business when targeting selected businesses.",
    };
  }

  let startsAt: string | null = null;
  if (input.starts_at !== undefined && input.starts_at !== null && input.starts_at !== "") {
    startsAt = parseAnnouncementDateTime(input.starts_at);
    if (!startsAt) {
      return { ok: false, error: "Invalid start date and time." };
    }
  }

  let endsAt: string | null = null;
  if (input.ends_at !== undefined && input.ends_at !== null && input.ends_at !== "") {
    endsAt = parseAnnouncementDateTime(input.ends_at);
    if (!endsAt) {
      return { ok: false, error: "Invalid end date and time." };
    }
  }

  if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
    return { ok: false, error: "End date and time must be after the start date and time." };
  }

  let status: AnnouncementStatus = "draft";
  const publishMode = typeof input.publish_mode === "string" ? input.publish_mode : "";

  if (publishMode === "publish_now") {
    startsAt = now.toISOString();
    if (endsAt && Date.parse(endsAt) <= now.getTime()) {
      return { ok: false, error: "End date and time must be in the future to publish now." };
    }
    status = "active";
  } else if (publishMode === "schedule") {
    if (!startsAt) {
      return { ok: false, error: "Start date and time is required to schedule an announcement." };
    }
    if (endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
      return { ok: false, error: "End date and time must be after the start date and time." };
    }
    status = Date.parse(startsAt) > now.getTime() ? "scheduled" : "active";
  } else if (publishMode === "draft") {
    status = "draft";
  } else if (isValidAnnouncementStatus(input.status)) {
    status = input.status;
    if (status === "active" && !startsAt) {
      startsAt = now.toISOString();
    }
    if (status === "scheduled" && !startsAt) {
      return { ok: false, error: "Start date and time is required for scheduled announcements." };
    }
  }

  return {
    ok: true,
    data: {
      title,
      message,
      announcement_type: announcementType,
      audience_type: audienceType,
      target_business_ids: targetBusinessIds,
      starts_at: startsAt,
      ends_at: endsAt,
      status,
    },
  };
}
