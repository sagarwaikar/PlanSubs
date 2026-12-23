import "server-only";

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { getPrismaClient, isMysqlConfigured } from "@/lib/db";
import { allowLocalFallback } from "@/lib/security";
import {
  ANNOUNCEMENT_TYPE_META,
  isAnnouncementDismissible,
  isAnnouncementTargetedToBusiness,
  isValidAnnouncementAudience,
  isValidAnnouncementStatus,
  isValidAnnouncementType,
  normalizeTargetBusinessIds,
  resolveEffectiveAnnouncementStatus,
  sortAnnouncementsByPriority,
  validateAnnouncementPayload,
  type AnnouncementStatus,
  type AnnouncementValidationInput,
  type BusinessVisibleAnnouncement,
  type SystemAnnouncementRecord,
} from "@/lib/system-announcements";

interface LocalStoredAnnouncement {
  id: string;
  title: string;
  message: string;
  announcement_type: string;
  audience_type: string;
  target_business_ids: string[];
  starts_at: string | null;
  ends_at: string | null;
  status: string;
  created_by_user_id: string | null;
  created_by_name: string;
  created_at: string;
  updated_at: string;
}

interface LocalDismissal {
  announcement_id: string;
  user_id: string;
  announcement_updated_at: string;
  dismissed_at: string;
}

interface LocalAnnouncementStore {
  announcements: LocalStoredAnnouncement[];
  dismissals: LocalDismissal[];
}

const LOCAL_DIR = path.join(process.cwd(), ".memsubs-local-data");
const LOCAL_FILE = path.join(LOCAL_DIR, "system-announcements.json");

function readLocalStore(): LocalAnnouncementStore {
  try {
    if (fs.existsSync(LOCAL_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LOCAL_FILE, "utf-8")) as Partial<LocalAnnouncementStore>;
      return {
        announcements: Array.isArray(parsed.announcements) ? parsed.announcements : [],
        dismissals: Array.isArray(parsed.dismissals) ? parsed.dismissals : [],
      };
    }
  } catch {
    // Fall back to empty store
  }
  return { announcements: [], dismissals: [] };
}

function writeLocalStore(store: LocalAnnouncementStore) {
  if (!fs.existsSync(LOCAL_DIR)) {
    fs.mkdirSync(LOCAL_DIR, { recursive: true });
  }
  fs.writeFileSync(LOCAL_FILE, JSON.stringify(store, null, 2), "utf-8");
}

function hydrateRecord(
  raw: {
    id: string;
    title: string;
    message: string;
    announcementType?: string;
    announcement_type?: string;
    audienceType?: string;
    audience_type?: string;
    targetBusinessIds?: unknown;
    target_business_ids?: unknown;
    startsAt?: Date | string | null;
    starts_at?: string | null;
    endsAt?: Date | string | null;
    ends_at?: string | null;
    status: string;
    createdByUserId?: string | null;
    created_by_user_id?: string | null;
    createdByName?: string;
    created_by_name?: string;
    createdAt?: Date | string;
    created_at?: string;
    updatedAt?: Date | string;
    updated_at?: string;
  },
  now: Date
): SystemAnnouncementRecord {
  const rawType = raw.announcementType ?? raw.announcement_type;
  const announcement_type = isValidAnnouncementType(rawType) ? rawType : "information";
  const rawAudience = raw.audienceType ?? raw.audience_type;
  const audience_type = isValidAnnouncementAudience(rawAudience) ? rawAudience : "all";
  const storedStatus: AnnouncementStatus = isValidAnnouncementStatus(raw.status)
    ? raw.status
    : "draft";

  const startsVal = raw.startsAt ?? raw.starts_at ?? null;
  const endsVal = raw.endsAt ?? raw.ends_at ?? null;
  const starts_at =
    startsVal instanceof Date ? startsVal.toISOString() : typeof startsVal === "string" ? startsVal : null;
  const ends_at =
    endsVal instanceof Date ? endsVal.toISOString() : typeof endsVal === "string" ? endsVal : null;

  const createdVal = raw.createdAt ?? raw.created_at ?? now;
  const updatedVal = raw.updatedAt ?? raw.updated_at ?? now;
  const created_at =
    createdVal instanceof Date ? createdVal.toISOString() : String(createdVal);
  const updated_at =
    updatedVal instanceof Date ? updatedVal.toISOString() : String(updatedVal);

  return {
    id: raw.id,
    title: raw.title,
    message: raw.message,
    announcement_type,
    audience_type,
    target_business_ids: normalizeTargetBusinessIds(
      raw.targetBusinessIds ?? raw.target_business_ids
    ),
    starts_at,
    ends_at,
    status: storedStatus,
    effective_status: resolveEffectiveAnnouncementStatus(storedStatus, starts_at, ends_at, now),
    is_dismissible: isAnnouncementDismissible(announcement_type),
    created_by_user_id: raw.createdByUserId ?? raw.created_by_user_id ?? null,
    created_by_name: raw.createdByName ?? raw.created_by_name ?? "Super Admin",
    created_at,
    updated_at,
  };
}

export async function listAdminSystemAnnouncements(
  now: Date = new Date()
): Promise<SystemAnnouncementRecord[]> {
  const prisma = getPrismaClient();
  if (isMysqlConfigured() && prisma) {
    const rows = await prisma.systemAnnouncement.findMany({
      orderBy: [{ createdAt: "desc" }],
      take: 200,
    });
    return rows.map((row) => hydrateRecord(row, now));
  }

  if (!allowLocalFallback()) return [];
  const store = readLocalStore();
  return store.announcements
    .map((row) => hydrateRecord(row, now))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

export async function createSystemAnnouncement(params: {
  input: AnnouncementValidationInput;
  actorUserId: string | null;
  actorName: string;
  now?: Date;
}): Promise<
  | { ok: true; announcement: SystemAnnouncementRecord }
  | { ok: false; statusCode: number; error: string }
> {
  const now = params.now ?? new Date();
  const validated = validateAnnouncementPayload(params.input, now);
  if (!validated.ok) {
    return { ok: false, statusCode: 400, error: validated.error };
  }
  const d = validated.data;

  const prisma = getPrismaClient();
  if (isMysqlConfigured() && prisma) {
    const created = await prisma.systemAnnouncement.create({
      data: {
        title: d.title,
        message: d.message,
        announcementType: d.announcement_type,
        audienceType: d.audience_type,
        targetBusinessIds: d.audience_type === "selected" ? d.target_business_ids : [],
        startsAt: d.starts_at ? new Date(d.starts_at) : null,
        endsAt: d.ends_at ? new Date(d.ends_at) : null,
        status: d.status,
        createdByUserId: params.actorUserId,
        createdByName: params.actorName || "Super Admin",
      },
    });
    return { ok: true, announcement: hydrateRecord(created, now) };
  }

  if (!allowLocalFallback()) {
    return { ok: false, statusCode: 503, error: "Announcement service is unavailable." };
  }

  const nowIso = now.toISOString();
  const record: LocalStoredAnnouncement = {
    id: `ann-${crypto.randomUUID()}`,
    title: d.title,
    message: d.message,
    announcement_type: d.announcement_type,
    audience_type: d.audience_type,
    target_business_ids: d.target_business_ids,
    starts_at: d.starts_at,
    ends_at: d.ends_at,
    status: d.status,
    created_by_user_id: params.actorUserId,
    created_by_name: params.actorName || "Super Admin",
    created_at: nowIso,
    updated_at: nowIso,
  };

  const store = readLocalStore();
  store.announcements.unshift(record);
  writeLocalStore(store);

  return { ok: true, announcement: hydrateRecord(record, now) };
}

export async function updateSystemAnnouncement(params: {
  id: string;
  body: Record<string, unknown>;
  now?: Date;
}): Promise<
  | { ok: true; announcement: SystemAnnouncementRecord }
  | { ok: false; statusCode: number; error: string }
> {
  const now = params.now ?? new Date();
  const action = typeof params.body.action === "string" ? params.body.action : "";

  const prisma = getPrismaClient();
  if (isMysqlConfigured() && prisma) {
    const existing = await prisma.systemAnnouncement.findUnique({ where: { id: params.id } });
    if (!existing) {
      return { ok: false, statusCode: 404, error: "Announcement not found." };
    }

    if (action === "cancel") {
      const updated = await prisma.systemAnnouncement.update({
        where: { id: params.id },
        data: { status: "cancelled" },
      });
      return { ok: true, announcement: hydrateRecord(updated, now) };
    }

    if (action === "end") {
      const updated = await prisma.systemAnnouncement.update({
        where: { id: params.id },
        data: { status: "completed", endsAt: now },
      });
      return { ok: true, announcement: hydrateRecord(updated, now) };
    }

    if (action === "publish_now") {
      const existingEnds = existing.endsAt;
      const nextEnds =
        existingEnds && existingEnds.getTime() <= now.getTime() ? null : existingEnds;
      const updated = await prisma.systemAnnouncement.update({
        where: { id: params.id },
        data: { status: "active", startsAt: now, endsAt: nextEnds },
      });
      return { ok: true, announcement: hydrateRecord(updated, now) };
    }

    const mergedInput: AnnouncementValidationInput = {
      title: params.body.title !== undefined ? params.body.title : existing.title,
      message: params.body.message !== undefined ? params.body.message : existing.message,
      announcement_type:
        params.body.announcement_type !== undefined
          ? params.body.announcement_type
          : existing.announcementType,
      audience_type:
        params.body.audience_type !== undefined
          ? params.body.audience_type
          : existing.audienceType,
      target_business_ids:
        params.body.target_business_ids !== undefined
          ? params.body.target_business_ids
          : existing.targetBusinessIds,
      starts_at:
        params.body.starts_at !== undefined
          ? params.body.starts_at
          : existing.startsAt?.toISOString() ?? null,
      ends_at:
        params.body.ends_at !== undefined
          ? params.body.ends_at
          : existing.endsAt?.toISOString() ?? null,
      publish_mode: params.body.publish_mode,
      status: params.body.status !== undefined ? params.body.status : existing.status,
    };

    const validated = validateAnnouncementPayload(mergedInput, now);
    if (!validated.ok) {
      return { ok: false, statusCode: 400, error: validated.error };
    }
    const d = validated.data;

    const updated = await prisma.systemAnnouncement.update({
      where: { id: params.id },
      data: {
        title: d.title,
        message: d.message,
        announcementType: d.announcement_type,
        audienceType: d.audience_type,
        targetBusinessIds: d.audience_type === "selected" ? d.target_business_ids : [],
        startsAt: d.starts_at ? new Date(d.starts_at) : null,
        endsAt: d.ends_at ? new Date(d.ends_at) : null,
        status: d.status,
      },
    });
    return { ok: true, announcement: hydrateRecord(updated, now) };
  }

  if (!allowLocalFallback()) {
    return { ok: false, statusCode: 503, error: "Announcement service is unavailable." };
  }

  const store = readLocalStore();
  const idx = store.announcements.findIndex((a) => a.id === params.id);
  if (idx === -1) {
    return { ok: false, statusCode: 404, error: "Announcement not found." };
  }

  const existing = store.announcements[idx];
  // Guarantee updated_at advances strictly so updated content invalidates prior dismissals
  const prevMs = Date.parse(existing.updated_at) || 0;
  const nextUpdatedIso = new Date(Math.max(now.getTime(), prevMs + 1)).toISOString();

  if (action === "cancel") {
    store.announcements[idx] = {
      ...existing,
      status: "cancelled",
      updated_at: nextUpdatedIso,
    };
    writeLocalStore(store);
    return { ok: true, announcement: hydrateRecord(store.announcements[idx], now) };
  }

  if (action === "end") {
    store.announcements[idx] = {
      ...existing,
      status: "completed",
      ends_at: now.toISOString(),
      updated_at: nextUpdatedIso,
    };
    writeLocalStore(store);
    return { ok: true, announcement: hydrateRecord(store.announcements[idx], now) };
  }

  if (action === "publish_now") {
    const endMs = existing.ends_at ? Date.parse(existing.ends_at) : Number.NaN;
    store.announcements[idx] = {
      ...existing,
      status: "active",
      starts_at: now.toISOString(),
      ends_at: Number.isFinite(endMs) && endMs <= now.getTime() ? null : existing.ends_at,
      updated_at: nextUpdatedIso,
    };
    writeLocalStore(store);
    return { ok: true, announcement: hydrateRecord(store.announcements[idx], now) };
  }

  const mergedInput: AnnouncementValidationInput = {
    title: params.body.title !== undefined ? params.body.title : existing.title,
    message: params.body.message !== undefined ? params.body.message : existing.message,
    announcement_type:
      params.body.announcement_type !== undefined
        ? params.body.announcement_type
        : existing.announcement_type,
    audience_type:
      params.body.audience_type !== undefined
        ? params.body.audience_type
        : existing.audience_type,
    target_business_ids:
      params.body.target_business_ids !== undefined
        ? params.body.target_business_ids
        : existing.target_business_ids,
    starts_at:
      params.body.starts_at !== undefined ? params.body.starts_at : existing.starts_at,
    ends_at: params.body.ends_at !== undefined ? params.body.ends_at : existing.ends_at,
    publish_mode: params.body.publish_mode,
    status: params.body.status !== undefined ? params.body.status : existing.status,
  };

  const validated = validateAnnouncementPayload(mergedInput, now);
  if (!validated.ok) {
    return { ok: false, statusCode: 400, error: validated.error };
  }
  const d = validated.data;

  store.announcements[idx] = {
    ...existing,
    title: d.title,
    message: d.message,
    announcement_type: d.announcement_type,
    audience_type: d.audience_type,
    target_business_ids: d.target_business_ids,
    starts_at: d.starts_at,
    ends_at: d.ends_at,
    status: d.status,
    updated_at: nextUpdatedIso,
  };
  writeLocalStore(store);

  return { ok: true, announcement: hydrateRecord(store.announcements[idx], now) };
}

export async function getActiveAnnouncementsForBusinessUser(params: {
  businessId: string;
  userId: string;
  now?: Date;
}): Promise<BusinessVisibleAnnouncement[]> {
  const now = params.now ?? new Date();
  let allRecords: SystemAnnouncementRecord[] = [];
  const dismissalMap = new Map<string, string>(); // announcementId -> announcement_updated_at

  const prisma = getPrismaClient();
  if (isMysqlConfigured() && prisma) {
    const rows = await prisma.systemAnnouncement.findMany({
      where: {
        status: { in: ["active", "scheduled"] },
        OR: [{ startsAt: null }, { startsAt: { lte: now } }],
        AND: [{ OR: [{ endsAt: null }, { endsAt: { gt: now } }] }],
      },
      orderBy: [{ createdAt: "desc" }],
      take: 50,
    });
    allRecords = rows.map((row) => hydrateRecord(row, now));

    if (allRecords.length > 0) {
      const dismissals = await prisma.systemAnnouncementDismissal.findMany({
        where: {
          userId: params.userId,
          announcementId: { in: allRecords.map((r) => r.id) },
        },
      });
      for (const d of dismissals) {
        dismissalMap.set(d.announcementId, d.announcementUpdatedAt.toISOString());
      }
    }
  } else if (allowLocalFallback()) {
    const store = readLocalStore();
    allRecords = store.announcements.map((row) => hydrateRecord(row, now));
    for (const d of store.dismissals) {
      if (d.user_id === params.userId) {
        dismissalMap.set(d.announcement_id, d.announcement_updated_at);
      }
    }
  }

  const visible: BusinessVisibleAnnouncement[] = [];

  for (const rec of allRecords) {
    // Strictly show ONLY active announcements targeted to this business
    if (rec.effective_status !== "active") continue;
    if (!isAnnouncementTargetedToBusiness(rec, params.businessId)) continue;

    const dismissedAtVersion = dismissalMap.get(rec.id);
    const dismissedCurrentVersion =
      Boolean(dismissedAtVersion) && dismissedAtVersion === rec.updated_at;

    const meta = ANNOUNCEMENT_TYPE_META[rec.announcement_type];

    if (dismissedCurrentVersion && meta.dismissible) {
      if (meta.keepCompactWhenDismissed) {
        visible.push({ ...rec, minimized_by_user: true });
      }
      // Normal dismissible (information / important) is hidden once dismissed for this version
      continue;
    }

    visible.push({ ...rec, minimized_by_user: false });
  }

  return sortAnnouncementsByPriority(visible);
}

export async function dismissAnnouncementForUser(params: {
  announcementId: string;
  businessId: string;
  userId: string;
  now?: Date;
}): Promise<{ ok: true } | { ok: false; statusCode: number; error: string }> {
  const now = params.now ?? new Date();

  const prisma = getPrismaClient();
  if (isMysqlConfigured() && prisma) {
    const row = await prisma.systemAnnouncement.findUnique({
      where: { id: params.announcementId },
    });
    if (!row) {
      return { ok: false, statusCode: 404, error: "Announcement not found." };
    }
    const hydrated = hydrateRecord(row, now);
    if (
      hydrated.effective_status !== "active" ||
      !isAnnouncementTargetedToBusiness(hydrated, params.businessId)
    ) {
      return { ok: false, statusCode: 404, error: "Announcement not found." };
    }
    if (!hydrated.is_dismissible) {
      return {
        ok: false,
        statusCode: 403,
        error: "Critical service disruption notices cannot be dismissed.",
      };
    }

    await prisma.systemAnnouncementDismissal.upsert({
      where: {
        announcementId_userId: {
          announcementId: row.id,
          userId: params.userId,
        },
      },
      create: {
        announcementId: row.id,
        userId: params.userId,
        announcementUpdatedAt: row.updatedAt,
        dismissedAt: now,
      },
      update: {
        announcementUpdatedAt: row.updatedAt,
        dismissedAt: now,
      },
    });
    return { ok: true };
  }

  if (!allowLocalFallback()) {
    return { ok: false, statusCode: 503, error: "Announcement service is unavailable." };
  }

  const store = readLocalStore();
  const found = store.announcements.find((a) => a.id === params.announcementId);
  if (!found) {
    return { ok: false, statusCode: 404, error: "Announcement not found." };
  }

  const hydrated = hydrateRecord(found, now);
  if (
    hydrated.effective_status !== "active" ||
    !isAnnouncementTargetedToBusiness(hydrated, params.businessId)
  ) {
    return { ok: false, statusCode: 404, error: "Announcement not found." };
  }
  if (!hydrated.is_dismissible) {
    return {
      ok: false,
      statusCode: 403,
      error: "Critical service disruption notices cannot be dismissed.",
    };
  }

  const existingIdx = store.dismissals.findIndex(
    (d) => d.announcement_id === found.id && d.user_id === params.userId
  );
  const entry: LocalDismissal = {
    announcement_id: found.id,
    user_id: params.userId,
    announcement_updated_at: found.updated_at,
    dismissed_at: now.toISOString(),
  };
  if (existingIdx >= 0) {
    store.dismissals[existingIdx] = entry;
  } else {
    store.dismissals.push(entry);
  }
  writeLocalStore(store);

  return { ok: true };
}
