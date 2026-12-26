import "server-only";

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Prisma } from "@prisma/client";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getPrismaClient, isMysqlConfigured } from "@/lib/db";
import { allowLocalFallback } from "@/lib/security";
import { DEFAULT_BUSINESS_TIMEZONE, getBusinessLocalDateString } from "@/lib/attendance-utils";
import {
  differenceInIsoCalendarDays,
  resolveCurrentMembershipStatus,
} from "@/lib/membership-grace-period";
import { getBusinessesCapacityMap, getLocalMemberLifecycle } from "@/lib/member-capacity-server";
import type {
  AppNotification,
  BusinessNotificationType,
  Member,
  Membership,
  NotificationEventType,
  NotificationRecipientRole,
  NotificationSeverity,
  SuperAdminNotificationType,
} from "@/types";

const LOCAL_DIR = path.join(process.cwd(), ".memsubs-local-data");
const LOCAL_NOTIFICATIONS_FILE = path.join(LOCAL_DIR, "notifications.json");
const LOCAL_IMPORTS_FILE = path.join(LOCAL_DIR, "imports.json");
const LOCAL_ADMIN_FILE = path.join(LOCAL_DIR, "admin-store.json");

const MAX_LOCAL_NOTIFICATIONS = 1000;
const SYNC_INTERVAL_MS = 60_000;
const BUSINESS_EXPIRY_WINDOW_DAYS = 7;

const lastSyncTimestampByScope = new Map<string, number>();

export interface CreateNotificationInput {
  recipient_role: NotificationRecipientRole;
  business_id: string | null;
  event_type: NotificationEventType;
  severity?: NotificationSeverity;
  title: string;
  message: string;
  action_url: string;
  entity_type?: string | null;
  entity_id?: string | null;
  dedupe_key?: string | null;
  metadata?: Record<string, string | number | boolean | null>;
  created_at?: string;
}

export interface ListNotificationsParams {
  role: NotificationRecipientRole;
  businessId: string | null;
  limit?: number;
  offset?: number;
  filter?: "all" | "unread";
  sync?: boolean;
}

export interface ListNotificationsResult {
  notifications: AppNotification[];
  unreadCount: number;
  totalCount: number;
  hasMore: boolean;
}

interface LocalNotificationStore {
  notifications: AppNotification[];
}

function readLocalBusinessMeta(businessId: string): {
  timezone: string;
  currency: string;
  grace_period_enabled: boolean;
  grace_period_enabled_at: string | null;
} {
  try {
    if (fs.existsSync(LOCAL_ADMIN_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LOCAL_ADMIN_FILE, "utf-8")) as {
        businesses?: Array<{
          id: string;
          timezone?: string;
          currency?: string;
          grace_period_enabled?: boolean;
          grace_period_enabled_at?: string | null;
        }>;
      };
      const found = (parsed.businesses ?? []).find((b) => b.id === businessId);
      if (found) {
        return {
          timezone: found.timezone || DEFAULT_BUSINESS_TIMEZONE,
          currency: found.currency || "INR",
          grace_period_enabled: found.grace_period_enabled === true,
          grace_period_enabled_at: found.grace_period_enabled_at ?? null,
        };
      }
    }
  } catch {
    // Use defaults
  }
  return {
    timezone: DEFAULT_BUSINESS_TIMEZONE,
    currency: "INR",
    grace_period_enabled: false,
    grace_period_enabled_at: null,
  };
}

function readLocalNotificationsStore(): LocalNotificationStore {
  try {
    if (fs.existsSync(LOCAL_NOTIFICATIONS_FILE)) {
      const raw = fs.readFileSync(LOCAL_NOTIFICATIONS_FILE, "utf-8");
      const parsed = JSON.parse(raw) as Partial<LocalNotificationStore>;
      if (Array.isArray(parsed.notifications)) {
        return { notifications: parsed.notifications };
      }
    }
  } catch {
    // Fall back to empty store
  }
  return { notifications: [] };
}

function writeLocalNotificationsStore(store: LocalNotificationStore) {
  try {
    if (!fs.existsSync(LOCAL_DIR)) fs.mkdirSync(LOCAL_DIR, { recursive: true });
    const trimmed = store.notifications.slice(0, MAX_LOCAL_NOTIFICATIONS);
    fs.writeFileSync(
      LOCAL_NOTIFICATIONS_FILE,
      JSON.stringify({ notifications: trimmed }, null, 2),
      "utf-8"
    );
  } catch (err) {
    console.error("Failed to write local notifications store:", err);
  }
}

function formatMoneyAmount(amount: number, currency = "INR"): string {
  const safeAmount = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: currency || "INR",
      maximumFractionDigits: safeAmount % 1 === 0 ? 0 : 2,
    }).format(safeAmount);
  } catch {
    return `₹${safeAmount.toLocaleString("en-IN")}`;
  }
}

export function sanitizeNotificationActionUrl(
  role: NotificationRecipientRole,
  rawUrl: string
): string {
  const fallback = role === "super_admin" ? "/super-admin" : "/business";
  if (!rawUrl || typeof rawUrl !== "string") return fallback;
  const trimmed = rawUrl.trim();
  const requiredPrefix = role === "super_admin" ? "/super-admin" : "/business";
  if (!trimmed.startsWith(requiredPrefix) || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return fallback;
  }
  return trimmed;
}

function buildScopeKey(role: NotificationRecipientRole, businessId: string | null): string {
  return role === "super_admin" ? "super_admin" : `business_admin:${businessId || ""}`;
}

export function invalidateNotificationSyncCache(
  role: NotificationRecipientRole,
  businessId: string | null = null
) {
  lastSyncTimestampByScope.delete(buildScopeKey(role, businessId));
}

function mapSupabaseNotificationRow(row: Record<string, unknown>): AppNotification {
  const role: NotificationRecipientRole =
    row.recipient_role === "super_admin" ? "super_admin" : "business_admin";
  return {
    id: String(row.id),
    recipient_role: role,
    business_id: row.business_id ? String(row.business_id) : null,
    event_type: String(row.event_type) as NotificationEventType,
    severity: (row.severity === "warning" ||
    row.severity === "success" ||
    row.severity === "danger"
      ? row.severity
      : "info") as NotificationSeverity,
    title: String(row.title || ""),
    message: String(row.message || ""),
    action_url: sanitizeNotificationActionUrl(role, String(row.action_url || "")),
    entity_type: row.entity_type ? String(row.entity_type) : null,
    entity_id: row.entity_id ? String(row.entity_id) : null,
    dedupe_key: row.dedupe_key ? String(row.dedupe_key) : null,
    metadata:
      row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
        ? (row.metadata as Record<string, string | number | boolean | null>)
        : {},
    is_read: Boolean(row.is_read),
    read_at: row.read_at ? String(row.read_at) : null,
    created_at: row.created_at ? String(row.created_at) : new Date().toISOString(),
  };
}

function mapPrismaNotificationRow(row: {
  id: string;
  recipientRole: string;
  businessId: string | null;
  eventType: string;
  severity: string;
  title: string;
  message: string;
  actionUrl: string;
  entityType: string | null;
  entityId: string | null;
  dedupeKey: string | null;
  metadata: unknown;
  isRead: boolean;
  readAt: Date | null;
  createdAt: Date;
}): AppNotification {
  const role: NotificationRecipientRole =
    row.recipientRole === "super_admin" ? "super_admin" : "business_admin";
  return {
    id: row.id,
    recipient_role: role,
    business_id: row.businessId,
    event_type: row.eventType as NotificationEventType,
    severity: (row.severity === "warning" ||
    row.severity === "success" ||
    row.severity === "danger"
      ? row.severity
      : "info") as NotificationSeverity,
    title: row.title || "",
    message: row.message || "",
    action_url: sanitizeNotificationActionUrl(role, row.actionUrl || ""),
    entity_type: row.entityType,
    entity_id: row.entityId,
    dedupe_key: row.dedupeKey,
    metadata:
      row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
        ? (row.metadata as Record<string, string | number | boolean | null>)
        : {},
    is_read: Boolean(row.isRead),
    read_at: row.readAt ? row.readAt.toISOString() : null,
    created_at: row.createdAt ? row.createdAt.toISOString() : new Date().toISOString(),
  };
}

export async function createNotificationsBatch(
  inputs: CreateNotificationInput[]
): Promise<{ insertedCount: number }> {
  if (inputs.length === 0) return { insertedCount: 0 };

  const normalized = inputs
    .map((item) => {
      if (item.recipient_role === "business_admin" && !item.business_id) return null;
      const businessId = item.recipient_role === "super_admin" ? null : item.business_id;
      return {
        recipient_role: item.recipient_role,
        business_id: businessId,
        event_type: item.event_type,
        severity: item.severity || "info",
        title: item.title.trim().slice(0, 140),
        message: item.message.trim().slice(0, 500),
        action_url: sanitizeNotificationActionUrl(item.recipient_role, item.action_url),
        entity_type: item.entity_type || null,
        entity_id: item.entity_id || null,
        dedupe_key: item.dedupe_key ? item.dedupe_key.trim().slice(0, 191) : null,
        metadata: item.metadata || {},
        created_at: item.created_at || new Date().toISOString(),
      };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item && item.title && item.message));

  if (normalized.length === 0) return { insertedCount: 0 };

  if (isMysqlConfigured()) {
    const prisma = getPrismaClient();
    if (!prisma) return { insertedCount: 0 };

    try {
      const result = await prisma.notification.createMany({
        data: normalized.map((item) => ({
          id: crypto.randomUUID(),
          recipientRole: item.recipient_role,
          businessId: item.business_id,
          businessScopeKey:
            item.recipient_role === "super_admin" ? "platform" : item.business_id || "platform",
          eventType: item.event_type,
          severity: item.severity,
          title: item.title,
          message: item.message,
          actionUrl: item.action_url,
          entityType: item.entity_type,
          entityId: item.entity_id,
          dedupeKey: item.dedupe_key,
          metadata: item.metadata as Prisma.InputJsonValue,
          createdAt: new Date(item.created_at),
        })),
        skipDuplicates: true,
      });
      return { insertedCount: result.count };
    } catch (error) {
      console.error("Failed to insert MySQL notifications batch:", error);
      return { insertedCount: 0 };
    }
  }

  const admin = createSupabaseAdminClient();
  if (admin) {
    // Pre-filter dedupe keys in a single query to avoid noisy unique-violation errors during sync
    const dedupeKeys = Array.from(
      new Set(normalized.map((n) => n.dedupe_key).filter((k): k is string => Boolean(k)))
    );
    const existingKeys = new Set<string>();

    if (dedupeKeys.length > 0) {
      const role = normalized[0].recipient_role;
      const bizId = normalized[0].business_id;
      let existingQuery = admin
        .from("notifications")
        .select("dedupe_key,business_id,recipient_role")
        .eq("recipient_role", role)
        .in("dedupe_key", dedupeKeys);
      existingQuery = bizId
        ? existingQuery.eq("business_id", bizId)
        : existingQuery.is("business_id", null);
      const { data: existingRows } = await existingQuery;
      for (const row of existingRows ?? []) {
        if (row.dedupe_key) {
          existingKeys.add(`${row.recipient_role}:${row.business_id || "platform"}:${row.dedupe_key}`);
        }
      }
    }

    const toInsert = normalized.filter((item) => {
      if (!item.dedupe_key) return true;
      const composite = `${item.recipient_role}:${item.business_id || "platform"}:${item.dedupe_key}`;
      if (existingKeys.has(composite)) return false;
      existingKeys.add(composite);
      return true;
    });

    if (toInsert.length === 0) return { insertedCount: 0 };

    const { error } = await admin.from("notifications").insert(toInsert);
    if (!error) {
      return { insertedCount: toInsert.length };
    }

    // If a concurrent insert hit a unique dedupe conflict (23505), fall back to individual safe inserts
    if (error.code === "23505") {
      let insertedCount = 0;
      for (const item of toInsert) {
        const { error: singleErr } = await admin.from("notifications").insert(item);
        if (!singleErr) insertedCount += 1;
      }
      return { insertedCount };
    }

    console.error("Failed to insert notifications batch:", error);
    return { insertedCount: 0 };
  }

  if (!allowLocalFallback()) {
    return { insertedCount: 0 };
  }

  const store = readLocalNotificationsStore();
  const seenKeys = new Set<string>();
  for (const existing of store.notifications) {
    if (existing.dedupe_key) {
      seenKeys.add(
        `${existing.recipient_role}:${existing.business_id || "platform"}:${existing.dedupe_key}`
      );
    }
  }

  let insertedCount = 0;
  for (const item of normalized) {
    const composite = item.dedupe_key
      ? `${item.recipient_role}:${item.business_id || "platform"}:${item.dedupe_key}`
      : null;
    if (composite && seenKeys.has(composite)) continue;
    if (composite) seenKeys.add(composite);

    const record: AppNotification = {
      id: `notif-${crypto.randomUUID()}`,
      recipient_role: item.recipient_role,
      business_id: item.business_id,
      event_type: item.event_type,
      severity: item.severity,
      title: item.title,
      message: item.message,
      action_url: item.action_url,
      entity_type: item.entity_type,
      entity_id: item.entity_id,
      dedupe_key: item.dedupe_key,
      metadata: item.metadata,
      is_read: false,
      read_at: null,
      created_at: item.created_at,
    };
    store.notifications.unshift(record);
    insertedCount += 1;
  }

  if (insertedCount > 0) {
    store.notifications.sort((a, b) => b.created_at.localeCompare(a.created_at));
    writeLocalNotificationsStore(store);
  }

  return { insertedCount };
}

export async function createNotification(input: CreateNotificationInput): Promise<boolean> {
  const res = await createNotificationsBatch([input]);
  return res.insertedCount > 0;
}

// ---------------------------------------------------------------------------
// EVENT-DRIVEN DOMAIN EMITTERS
// ---------------------------------------------------------------------------

export async function emitBusinessPaymentRecordedNotification(params: {
  businessId: string;
  paymentId: string;
  memberId: string;
  memberName: string;
  amount: number;
  currency?: string;
  paymentMode?: string;
  dataSource?: "manual" | "import";
}) {
  if (params.dataSource === "import") return;
  if (!params.businessId || !params.paymentId || !(params.amount > 0)) return;
  const formatted = formatMoneyAmount(params.amount, params.currency || "INR");
  await createNotification({
    recipient_role: "business_admin",
    business_id: params.businessId,
    event_type: "payment_recorded" satisfies BusinessNotificationType,
    severity: "success",
    title: "Payment Recorded",
    message: `A payment of ${formatted} from ${params.memberName} has been recorded successfully.`,
    action_url: "/business/renewals-payments?tab=ledger",
    entity_type: "payment",
    entity_id: params.paymentId,
    dedupe_key: `payment_recorded:${params.paymentId}`,
    metadata: {
      member_id: params.memberId,
      member_name: params.memberName,
      amount: params.amount,
      payment_mode: params.paymentMode || null,
    },
  });
  invalidateNotificationSyncCache("business_admin", params.businessId);
}

export async function emitBusinessNewLeadNotification(params: {
  businessId: string;
  leadId: string;
  leadName: string;
  interestedService?: string | null;
  wasDuplicate?: boolean;
}) {
  if (params.wasDuplicate || !params.businessId || !params.leadId) return;
  const serviceSuffix = params.interestedService?.trim()
    ? ` (${params.interestedService.trim()})`
    : "";
  await createNotification({
    recipient_role: "business_admin",
    business_id: params.businessId,
    event_type: "new_lead" satisfies BusinessNotificationType,
    severity: "info",
    title: "New Enquiry Received",
    message: `A new enquiry from ${params.leadName}${serviceSuffix} has been received.`,
    action_url: "/business/leads",
    entity_type: "lead",
    entity_id: params.leadId,
    dedupe_key: `new_lead:${params.leadId}`,
    metadata: {
      lead_name: params.leadName,
      interested_service: params.interestedService || null,
    },
  });
  invalidateNotificationSyncCache("business_admin", params.businessId);
}

export async function emitSuperAdminNewBusinessNotification(params: {
  businessId: string;
  businessName: string;
  planName: string;
}) {
  if (!params.businessId || !params.businessName) return;
  await createNotification({
    recipient_role: "super_admin",
    business_id: null,
    event_type: "new_business_registered" satisfies SuperAdminNotificationType,
    severity: "success",
    title: "New Business Registered",
    message: `${params.businessName} has been registered on the ${params.planName} package.`,
    action_url: `/super-admin/businesses/${params.businessId}`,
    entity_type: "business",
    entity_id: params.businessId,
    dedupe_key: `new_business:${params.businessId}`,
    metadata: {
      business_id: params.businessId,
      business_name: params.businessName,
      plan_name: params.planName,
    },
  });
  invalidateNotificationSyncCache("super_admin", null);
}

export async function emitSuperAdminSubscriptionPaymentNotification(params: {
  paymentId: string;
  businessId: string;
  businessName: string;
  amount: number;
  status: "completed" | "pending" | "failed" | "refunded";
  invoiceNumber?: string;
}) {
  if (!params.paymentId || !params.businessId) return;
  const formatted = formatMoneyAmount(params.amount, "INR");

  if (params.status === "completed") {
    await createNotification({
      recipient_role: "super_admin",
      business_id: null,
      event_type: "subscription_payment_received" satisfies SuperAdminNotificationType,
      severity: "success",
      title: "Subscription Payment Received",
      message: `Received ${formatted} subscription payment from ${params.businessName}${params.invoiceNumber ? ` (${params.invoiceNumber})` : ""}.`,
      action_url: "/super-admin/payments",
      entity_type: "saas_payment",
      entity_id: params.paymentId,
      dedupe_key: `saas_payment_completed:${params.paymentId}`,
      metadata: {
        business_id: params.businessId,
        business_name: params.businessName,
        amount: params.amount,
      },
    });
  } else if (params.status === "failed") {
    await createNotification({
      recipient_role: "super_admin",
      business_id: null,
      event_type: "platform_alert" satisfies SuperAdminNotificationType,
      severity: "danger",
      title: "Failed Subscription Payment",
      message: `Subscription payment of ${formatted} failed for ${params.businessName}${params.invoiceNumber ? ` (${params.invoiceNumber})` : ""}.`,
      action_url: "/super-admin/payments",
      entity_type: "saas_payment",
      entity_id: params.paymentId,
      dedupe_key: `saas_payment_failed:${params.paymentId}`,
      metadata: {
        business_id: params.businessId,
        business_name: params.businessName,
        amount: params.amount,
      },
    });
  }
  invalidateNotificationSyncCache("super_admin", null);
}

export async function emitSuperAdminBusinessSuspendedNotification(params: {
  businessId: string;
  businessName: string;
}) {
  if (!params.businessId || !params.businessName) return;
  const dateStamp = new Date().toISOString().slice(0, 10);
  await createNotification({
    recipient_role: "super_admin",
    business_id: null,
    event_type: "business_suspended" satisfies SuperAdminNotificationType,
    severity: "warning",
    title: "Business Account Suspended",
    message: `${params.businessName} account has been suspended.`,
    action_url: `/super-admin/businesses/${params.businessId}`,
    entity_type: "business",
    entity_id: params.businessId,
    dedupe_key: `business_suspended:${params.businessId}:${dateStamp}`,
    metadata: {
      business_id: params.businessId,
      business_name: params.businessName,
    },
  });
  invalidateNotificationSyncCache("super_admin", null);
}

// ---------------------------------------------------------------------------
// STATE-BASED IDEMPOTENT SYNC (EXPIRATIONS, PENDING PAYMENTS & ALERTS)
// ---------------------------------------------------------------------------

function buildMembershipEvaluationNotifications(params: {
  businessId: string;
  today: string;
  currency: string;
  gracePeriodEnabled: boolean;
  gracePeriodEnabledAt: string | null;
  members: Array<{
    id: string;
    full_name: string;
    status: Member["status"];
    lifecycle_status?: string | null;
  }>;
  latestMemberships: Map<
    string,
    Pick<
      Membership,
      | "id"
      | "start_date"
      | "end_date"
      | "grace_until_date"
      | "created_at"
      | "data_source"
      | "status"
      | "balance_amount"
    >
  >;
}): CreateNotificationInput[] {
  const inputs: CreateNotificationInput[] = [];

  for (const member of params.members) {
    if (member.lifecycle_status === "archived") continue;
    const membership = params.latestMemberships.get(member.id);
    if (!membership) continue;

    const effectiveStatus = resolveCurrentMembershipStatus({
      memberStatus: member.status,
      membership,
      today: params.today,
      gracePeriodEnabled: params.gracePeriodEnabled,
      gracePeriodEnabledAt: params.gracePeriodEnabledAt,
    });

    if (effectiveStatus !== "paused" && effectiveStatus !== "inactive" && membership.end_date) {
      const daysUntilExpiry = differenceInIsoCalendarDays(params.today, membership.end_date);

      if (daysUntilExpiry >= 0 && daysUntilExpiry <= BUSINESS_EXPIRY_WINDOW_DAYS) {
        const whenText =
          daysUntilExpiry === 0
            ? "today"
            : daysUntilExpiry === 1
              ? "tomorrow"
              : `in ${daysUntilExpiry} days`;
        inputs.push({
          recipient_role: "business_admin",
          business_id: params.businessId,
          event_type: "membership_expiring_soon" satisfies BusinessNotificationType,
          severity: "warning",
          title: "Membership Expiring Soon",
          message: `${member.full_name}'s membership expires ${whenText}.`,
          action_url: `/business/members/${member.id}`,
          entity_type: "member",
          entity_id: member.id,
          dedupe_key: `expiring_soon:${member.id}:${membership.end_date}`,
          metadata: {
            member_id: member.id,
            end_date: membership.end_date,
            days_left: daysUntilExpiry,
          },
        });
      } else if (effectiveStatus === "expired" && daysUntilExpiry < 0) {
        inputs.push({
          recipient_role: "business_admin",
          business_id: params.businessId,
          event_type: "membership_expired" satisfies BusinessNotificationType,
          severity: "danger",
          title: "Membership Expired",
          message: `${member.full_name}'s membership has expired.`,
          action_url: "/business/renewals-payments?tab=renewals",
          entity_type: "member",
          entity_id: member.id,
          dedupe_key: `expired:${member.id}:${membership.end_date}`,
          metadata: {
            member_id: member.id,
            end_date: membership.end_date,
          },
        });
      }
    }

    const balanceAmount = Number(membership.balance_amount || 0);
    if (balanceAmount > 0 && membership.status !== "renewed") {
      const formattedBalance = formatMoneyAmount(balanceAmount, params.currency);
      inputs.push({
        recipient_role: "business_admin",
        business_id: params.businessId,
        event_type: "pending_payment" satisfies BusinessNotificationType,
        severity: "warning",
        title: "Pending Payment",
        message: `${member.full_name} has a pending balance of ${formattedBalance}.`,
        action_url: "/business/renewals-payments?tab=payments",
        entity_type: "member",
        entity_id: member.id,
        dedupe_key: `pending_payment:${membership.id}:${Math.round(balanceAmount * 100)}`,
        metadata: {
          member_id: member.id,
          membership_id: membership.id,
          balance_amount: balanceAmount,
        },
      });
    }
  }

  return inputs;
}

async function syncBusinessNotifications(businessId: string) {
  if (isMysqlConfigured()) {
    const prisma = getPrismaClient();
    if (!prisma) return;

    const [biz, memberRows, membershipRows] = await Promise.all([
      prisma.business.findUnique({
        where: { id: businessId },
        select: {
          id: true,
          timezone: true,
          currency: true,
          gracePeriodEnabled: true,
          gracePeriodEnabledAt: true,
        },
      }),
      prisma.member.findMany({
        where: { businessId, lifecycleStatus: { not: "archived" } },
        select: { id: true, fullName: true, status: true, lifecycleStatus: true },
      }),
      prisma.membership.findMany({
        where: { businessId, status: { not: "renewed" } },
        select: {
          id: true,
          memberId: true,
          startDate: true,
          endDate: true,
          balanceAmount: true,
          graceUntilDate: true,
          status: true,
          dataSource: true,
          createdAt: true,
        },
        orderBy: { endDate: "desc" },
      }),
    ]);

    if (!biz) return;

    const timezone = biz.timezone || DEFAULT_BUSINESS_TIMEZONE;
    const today = getBusinessLocalDateString(new Date(), timezone);
    const currency = biz.currency || "INR";

    const latestByMember = new Map<
      string,
      Pick<
        Membership,
        | "id"
        | "start_date"
        | "end_date"
        | "grace_until_date"
        | "created_at"
        | "data_source"
        | "status"
        | "balance_amount"
      >
    >();
    for (const row of membershipRows) {
      if (!latestByMember.has(row.memberId)) {
        latestByMember.set(row.memberId, {
          id: row.id,
          start_date: row.startDate.toISOString().slice(0, 10),
          end_date: row.endDate.toISOString().slice(0, 10),
          balance_amount: Number(row.balanceAmount || 0),
          grace_until_date: row.graceUntilDate.toISOString().slice(0, 10),
          status: (row.status === "cancelled" ? "expired" : row.status) as Membership["status"],
          data_source: row.dataSource === "import" ? "import" : "manual",
          created_at: row.createdAt.toISOString(),
        });
      }
    }

    const candidates = buildMembershipEvaluationNotifications({
      businessId,
      today,
      currency,
      gracePeriodEnabled: biz.gracePeriodEnabled === true,
      gracePeriodEnabledAt: biz.gracePeriodEnabledAt ? biz.gracePeriodEnabledAt.toISOString() : null,
      members: memberRows.map((m) => ({
        id: m.id,
        full_name: m.fullName || "Member",
        status: (m.status || "active") as Member["status"],
        lifecycle_status: m.lifecycleStatus || "active",
      })),
      latestMemberships: latestByMember,
    });

    await createNotificationsBatch(candidates);
    return;
  }

  const admin = createSupabaseAdminClient();
  if (admin) {
    const [
      { data: biz },
      { data: memberRows },
      { data: membershipRows },
    ] = await Promise.all([
      admin
        .from("businesses")
        .select("id,timezone,currency,grace_period_enabled,grace_period_enabled_at")
        .eq("id", businessId)
        .maybeSingle(),
      admin
        .from("members")
        .select("id,full_name,status,lifecycle_status")
        .eq("business_id", businessId)
        .neq("lifecycle_status", "archived"),
      admin
        .from("memberships")
        .select(
          "id,member_id,start_date,end_date,balance_amount,grace_until_date,status,data_source,created_at"
        )
        .eq("business_id", businessId)
        .neq("status", "renewed")
        .order("end_date", { ascending: false }),
    ]);

    if (!biz) return;

    const timezone = String(biz.timezone || DEFAULT_BUSINESS_TIMEZONE);
    const today = getBusinessLocalDateString(new Date(), timezone);
    const currency = String(biz.currency || "INR");

    const latestByMember = new Map<
      string,
      Pick<
        Membership,
        | "id"
        | "start_date"
        | "end_date"
        | "grace_until_date"
        | "created_at"
        | "data_source"
        | "status"
        | "balance_amount"
      >
    >();
    for (const row of membershipRows ?? []) {
      const mId = String(row.member_id);
      if (!latestByMember.has(mId)) {
        latestByMember.set(mId, {
          id: String(row.id),
          start_date: String(row.start_date || ""),
          end_date: String(row.end_date || ""),
          balance_amount: Number(row.balance_amount || 0),
          grace_until_date: String(row.grace_until_date || ""),
          status: row.status as Membership["status"],
          data_source: row.data_source === "import" ? "import" : "manual",
          created_at: String(row.created_at || ""),
        });
      }
    }

    const candidates = buildMembershipEvaluationNotifications({
      businessId,
      today,
      currency,
      gracePeriodEnabled: biz.grace_period_enabled === true,
      gracePeriodEnabledAt: biz.grace_period_enabled_at ? String(biz.grace_period_enabled_at) : null,
      members: (memberRows ?? []).map((m) => ({
        id: String(m.id),
        full_name: String(m.full_name || "Member"),
        status: (m.status || "active") as Member["status"],
        lifecycle_status: m.lifecycle_status ? String(m.lifecycle_status) : "active",
      })),
      latestMemberships: latestByMember,
    });

    await createNotificationsBatch(candidates);
    return;
  }

  if (!allowLocalFallback()) return;

  // Local dev fallback: evaluate server-persisted local imports (excluding archived registry entries)
  try {
    if (!fs.existsSync(LOCAL_IMPORTS_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(LOCAL_IMPORTS_FILE, "utf-8")) as {
      members?: Member[];
      memberships?: Membership[];
    };
    const localBiz = readLocalBusinessMeta(businessId);
    const timezone = localBiz.timezone;
    const today = getBusinessLocalDateString(new Date(), timezone);
    const currency = localBiz.currency;

    const bizMembers = (raw.members ?? []).filter(
      (m) =>
        m.business_id === businessId &&
        m.lifecycle_status !== "archived" &&
        getLocalMemberLifecycle(businessId, m.id) !== "archived"
    );
    const latestByMember = new Map<string, Membership>();
    for (const ms of raw.memberships ?? []) {
      if (ms.business_id !== businessId || ms.status === "renewed") continue;
      const existing = latestByMember.get(ms.member_id);
      if (!existing || ms.end_date > existing.end_date) {
        latestByMember.set(ms.member_id, ms);
      }
    }

    const candidates = buildMembershipEvaluationNotifications({
      businessId,
      today,
      currency,
      gracePeriodEnabled: localBiz.grace_period_enabled,
      gracePeriodEnabledAt: localBiz.grace_period_enabled_at,
      members: bizMembers,
      latestMemberships: latestByMember,
    });

    await createNotificationsBatch(candidates);
  } catch {
    // Ignore local sync error
  }
}

async function syncSuperAdminNotifications() {
  const today = getBusinessLocalDateString(new Date(), DEFAULT_BUSINESS_TIMEZONE);
  const candidates: CreateNotificationInput[] = [];

  if (isMysqlConfigured()) {
    const prisma = getPrismaClient();
    if (!prisma) return;

    const [settingRows, businesses, failedPayments] = await Promise.all([
      prisma.platformSetting.findMany({
        where: { key: { in: ["general_settings", "general"] } },
      }),
      prisma.business.findMany({
        where: { accountLifecycleStatus: { not: "archived" } },
        select: {
          id: true,
          name: true,
          subscriptionPlan: true,
          subscriptionStatus: true,
          subscriptionEndDate: true,
          accountStatus: true,
          accountLifecycleStatus: true,
          memberLimitOverride: true,
        },
      }),
      prisma.saasPayment.findMany({
        where: { status: "failed" },
        select: {
          id: true,
          businessId: true,
          amount: true,
          invoiceNumber: true,
          business: { select: { name: true } },
        },
        orderBy: { paidAt: "desc" },
        take: 20,
      }),
    ]);

    const preferredSetting =
      settingRows.find((r) => r.key === "general_settings") ??
      settingRows.find((r) => r.key === "general");
    const settingVal =
      preferredSetting?.value &&
      typeof preferredSetting.value === "object" &&
      !Array.isArray(preferredSetting.value)
        ? (preferredSetting.value as { renewal_reminder_days?: number })
        : {};
    const reminderDays = Math.max(1, Number(settingVal.renewal_reminder_days ?? 15));

    for (const biz of businesses) {
      const endDate = biz.subscriptionEndDate
        ? biz.subscriptionEndDate.toISOString().slice(0, 10)
        : "";
      if (biz.accountStatus === "suspended" || !endDate) continue;

      const planName = biz.subscriptionPlan || "Starter";
      const daysLeft = differenceInIsoCalendarDays(today, endDate);
      if (daysLeft >= 0 && daysLeft <= reminderDays) {
        const whenText =
          daysLeft === 0 ? "today" : daysLeft === 1 ? "tomorrow" : `in ${daysLeft} days`;
        candidates.push({
          recipient_role: "super_admin",
          business_id: null,
          event_type: "subscription_expiring_soon" satisfies SuperAdminNotificationType,
          severity: "warning",
          title: "Subscription Expiring Soon",
          message: `${biz.name}'s ${planName} subscription expires ${whenText}.`,
          action_url: "/super-admin/renewals",
          entity_type: "business",
          entity_id: biz.id,
          dedupe_key: `sub_expiring:${biz.id}:${endDate}`,
          metadata: { business_id: biz.id, end_date: endDate, days_left: daysLeft },
        });
      } else if (daysLeft < 0 || biz.subscriptionStatus === "expired") {
        candidates.push({
          recipient_role: "super_admin",
          business_id: null,
          event_type: "subscription_expired" satisfies SuperAdminNotificationType,
          severity: "danger",
          title: "Subscription Expired",
          message: `${biz.name}'s ${planName} subscription has expired.`,
          action_url: "/super-admin/renewals",
          entity_type: "business",
          entity_id: biz.id,
          dedupe_key: `sub_expired:${biz.id}:${endDate}`,
          metadata: { business_id: biz.id, end_date: endDate },
        });
      }
    }

    for (const pay of failedPayments) {
      const bizName = pay.business?.name || "Business";
      const formatted = formatMoneyAmount(Number(pay.amount || 0), "INR");
      candidates.push({
        recipient_role: "super_admin",
        business_id: null,
        event_type: "platform_alert" satisfies SuperAdminNotificationType,
        severity: "danger",
        title: "Failed Subscription Payment",
        message: `Subscription payment of ${formatted} failed for ${bizName}${pay.invoiceNumber ? ` (${pay.invoiceNumber})` : ""}.`,
        action_url: "/super-admin/payments",
        entity_type: "saas_payment",
        entity_id: pay.id,
        dedupe_key: `saas_payment_failed:${pay.id}`,
      });
    }

    if (businesses.length > 0) {
      const capMap = await getBusinessesCapacityMap(
        businesses.map((b) => ({
          id: b.id,
          subscription_plan: b.subscriptionPlan,
          member_limit_override:
            typeof b.memberLimitOverride === "number" ? b.memberLimitOverride : null,
        }))
      );
      for (const biz of businesses) {
        const cap = capMap.get(biz.id);
        if (
          cap &&
          !cap.is_unlimited &&
          cap.member_limit !== null &&
          cap.member_count !== null &&
          cap.member_count >= cap.member_limit
        ) {
          candidates.push({
            recipient_role: "super_admin",
            business_id: null,
            event_type: "platform_alert" satisfies SuperAdminNotificationType,
            severity: "warning",
            title: "Business Reached Member Capacity",
            message: `${biz.name} has reached 100% member capacity (${cap.member_count}/${cap.member_limit}).`,
            action_url: `/super-admin/businesses/${biz.id}`,
            entity_type: "business",
            entity_id: biz.id,
            dedupe_key: `biz_capacity_limit:${biz.id}:${cap.member_limit}`,
          });
        }
      }
    }

    await createNotificationsBatch(candidates);
    return;
  }

  const admin = createSupabaseAdminClient();

  if (admin) {
    const [{ data: settingsRow }, { data: businesses }, { data: failedPayments }] = await Promise.all([
      admin.from("platform_settings").select("renewal_reminder_days").limit(1).maybeSingle(),
      admin
        .from("businesses")
        .select(
          "id,name,subscription_plan,subscription_status,subscription_end_date,account_status,account_lifecycle_status,member_limit_override"
        )
        .neq("account_lifecycle_status", "archived"),
      admin
        .from("saas_payments")
        .select("id,business_id,amount,invoice_number,paid_at,businesses(name)")
        .eq("status", "failed")
        .order("paid_at", { ascending: false })
        .limit(20),
    ]);

    const reminderDays = Math.max(1, Number(settingsRow?.renewal_reminder_days ?? 15));
    const activeBusinesses = (businesses ?? []).filter(
      (b) => b.account_lifecycle_status !== "archived"
    );

    for (const biz of activeBusinesses) {
      const bizId = String(biz.id);
      const bizName = String(biz.name || "Business");
      const planName = String(biz.subscription_plan || "Starter");
      const endDate = biz.subscription_end_date ? String(biz.subscription_end_date).slice(0, 10) : "";

      if (biz.account_status === "suspended" || !endDate) continue;

      const daysLeft = differenceInIsoCalendarDays(today, endDate);
      if (daysLeft >= 0 && daysLeft <= reminderDays) {
        const whenText =
          daysLeft === 0 ? "today" : daysLeft === 1 ? "tomorrow" : `in ${daysLeft} days`;
        candidates.push({
          recipient_role: "super_admin",
          business_id: null,
          event_type: "subscription_expiring_soon" satisfies SuperAdminNotificationType,
          severity: "warning",
          title: "Subscription Expiring Soon",
          message: `${bizName}'s ${planName} subscription expires ${whenText}.`,
          action_url: "/super-admin/renewals",
          entity_type: "business",
          entity_id: bizId,
          dedupe_key: `sub_expiring:${bizId}:${endDate}`,
          metadata: { business_id: bizId, end_date: endDate, days_left: daysLeft },
        });
      } else if (daysLeft < 0 || biz.subscription_status === "expired") {
        candidates.push({
          recipient_role: "super_admin",
          business_id: null,
          event_type: "subscription_expired" satisfies SuperAdminNotificationType,
          severity: "danger",
          title: "Subscription Expired",
          message: `${bizName}'s ${planName} subscription has expired.`,
          action_url: "/super-admin/renewals",
          entity_type: "business",
          entity_id: bizId,
          dedupe_key: `sub_expired:${bizId}:${endDate}`,
          metadata: { business_id: bizId, end_date: endDate },
        });
      }
    }

    for (const pay of failedPayments ?? []) {
      const biz = pay.businesses as { name?: string } | null;
      const bizName = biz?.name || "Business";
      const formatted = formatMoneyAmount(Number(pay.amount || 0), "INR");
      candidates.push({
        recipient_role: "super_admin",
        business_id: null,
        event_type: "platform_alert" satisfies SuperAdminNotificationType,
        severity: "danger",
        title: "Failed Subscription Payment",
        message: `Subscription payment of ${formatted} failed for ${bizName}${pay.invoice_number ? ` (${pay.invoice_number})` : ""}.`,
        action_url: "/super-admin/payments",
        entity_type: "saas_payment",
        entity_id: String(pay.id),
        dedupe_key: `saas_payment_failed:${pay.id}`,
      });
    }

    if (activeBusinesses.length > 0) {
      const capMap = await getBusinessesCapacityMap(
        activeBusinesses.map((b) => ({
          id: String(b.id),
          subscription_plan: b.subscription_plan ? String(b.subscription_plan) : null,
          member_limit_override:
            typeof b.member_limit_override === "number" ? b.member_limit_override : null,
        }))
      );
      for (const biz of activeBusinesses) {
        const cap = capMap.get(String(biz.id));
        if (
          cap &&
          !cap.is_unlimited &&
          cap.member_limit !== null &&
          cap.member_count !== null &&
          cap.member_count >= cap.member_limit
        ) {
          candidates.push({
            recipient_role: "super_admin",
            business_id: null,
            event_type: "platform_alert" satisfies SuperAdminNotificationType,
            severity: "warning",
            title: "Business Reached Member Capacity",
            message: `${biz.name} has reached 100% member capacity (${cap.member_count}/${cap.member_limit}).`,
            action_url: `/super-admin/businesses/${biz.id}`,
            entity_type: "business",
            entity_id: String(biz.id),
            dedupe_key: `biz_capacity_limit:${biz.id}:${cap.member_limit}`,
          });
        }
      }
    }

    await createNotificationsBatch(candidates);
    return;
  }

  if (!allowLocalFallback()) return;

  try {
    if (!fs.existsSync(LOCAL_ADMIN_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(LOCAL_ADMIN_FILE, "utf-8")) as {
      businesses?: Array<{
        id: string;
        name: string;
        subscription_plan?: string;
        subscription_status?: string;
        subscription_end_date?: string;
        account_status?: string;
        account_lifecycle_status?: string;
        member_limit_override?: number | null;
      }>;
      saasPayments?: Array<{
        id: string;
        business_id: string;
        business_name: string;
        amount: number;
        invoice_number?: string;
        status: string;
      }>;
      settings?: { renewal_reminder_days?: number };
    };
    const reminderDays = Math.max(1, Number(raw.settings?.renewal_reminder_days ?? 15));
    const activeBusinesses = (raw.businesses ?? []).filter(
      (b) => b.account_lifecycle_status !== "archived"
    );

    for (const biz of activeBusinesses) {
      if (biz.account_status === "suspended" || !biz.subscription_end_date) continue;
      const endDate = biz.subscription_end_date.slice(0, 10);
      const daysLeft = differenceInIsoCalendarDays(today, endDate);
      if (daysLeft >= 0 && daysLeft <= reminderDays) {
        const whenText =
          daysLeft === 0 ? "today" : daysLeft === 1 ? "tomorrow" : `in ${daysLeft} days`;
        candidates.push({
          recipient_role: "super_admin",
          business_id: null,
          event_type: "subscription_expiring_soon",
          severity: "warning",
          title: "Subscription Expiring Soon",
          message: `${biz.name}'s ${biz.subscription_plan || "Starter"} subscription expires ${whenText}.`,
          action_url: "/super-admin/renewals",
          entity_type: "business",
          entity_id: biz.id,
          dedupe_key: `sub_expiring:${biz.id}:${endDate}`,
        });
      } else if (daysLeft < 0 || biz.subscription_status === "expired") {
        candidates.push({
          recipient_role: "super_admin",
          business_id: null,
          event_type: "subscription_expired",
          severity: "danger",
          title: "Subscription Expired",
          message: `${biz.name}'s ${biz.subscription_plan || "Starter"} subscription has expired.`,
          action_url: "/super-admin/renewals",
          entity_type: "business",
          entity_id: biz.id,
          dedupe_key: `sub_expired:${biz.id}:${endDate}`,
        });
      }
    }

    for (const pay of raw.saasPayments ?? []) {
      if (pay.status !== "failed") continue;
      const formatted = formatMoneyAmount(Number(pay.amount || 0), "INR");
      candidates.push({
        recipient_role: "super_admin",
        business_id: null,
        event_type: "platform_alert",
        severity: "danger",
        title: "Failed Subscription Payment",
        message: `Subscription payment of ${formatted} failed for ${pay.business_name}${pay.invoice_number ? ` (${pay.invoice_number})` : ""}.`,
        action_url: "/super-admin/payments",
        entity_type: "saas_payment",
        entity_id: pay.id,
        dedupe_key: `saas_payment_failed:${pay.id}`,
      });
    }

    await createNotificationsBatch(candidates);
  } catch {
    // Ignore local sync error
  }
}

export async function syncNotificationsIfDue(
  role: NotificationRecipientRole,
  businessId: string | null,
  force = false
) {
  const scopeKey = buildScopeKey(role, businessId);
  const now = Date.now();
  const lastSync = lastSyncTimestampByScope.get(scopeKey) ?? 0;
  if (!force && now - lastSync < SYNC_INTERVAL_MS) return;

  try {
    if (role === "super_admin") {
      await syncSuperAdminNotifications();
    } else if (businessId) {
      await syncBusinessNotifications(businessId);
    }
    lastSyncTimestampByScope.set(scopeKey, now);
  } catch (err) {
    console.error("Notification state sync failed:", err);
  }
}

// ---------------------------------------------------------------------------
// SAFE RELATED-RECORD LINK RESOLUTION
// ---------------------------------------------------------------------------

async function resolveSafeActionUrls(
  role: NotificationRecipientRole,
  businessId: string | null,
  items: AppNotification[]
): Promise<AppNotification[]> {
  if (items.length === 0) return items;

  if (isMysqlConfigured()) {
    const prisma = getPrismaClient();
    if (!prisma) return items;

    if (role === "business_admin" && businessId) {
      const memberIds = Array.from(
        new Set(
          items
            .filter(
              (i) =>
                i.entity_type === "member" &&
                i.entity_id &&
                i.action_url.startsWith("/business/members/")
            )
            .map((i) => i.entity_id!)
        )
      );
      const leadIds = Array.from(
        new Set(
          items
            .filter((i) => i.entity_type === "lead" && i.entity_id)
            .map((i) => i.entity_id!)
        )
      );

      const [memberRows, leadRows] = await Promise.all([
        memberIds.length > 0
          ? prisma.member.findMany({
              where: { businessId, id: { in: memberIds } },
              select: { id: true },
            })
          : Promise.resolve([]),
        leadIds.length > 0
          ? prisma.lead.findMany({
              where: { businessId, id: { in: leadIds } },
              select: { id: true },
            })
          : Promise.resolve([]),
      ]);

      const validMemberIds = new Set(memberRows.map((r) => r.id));
      const validLeadIds = new Set(leadRows.map((r) => r.id));

      return items.map((item) => {
        if (
          item.entity_type === "member" &&
          item.entity_id &&
          item.action_url.startsWith("/business/members/") &&
          !validMemberIds.has(item.entity_id)
        ) {
          return { ...item, action_url: "/business/members" };
        }
        if (
          item.entity_type === "lead" &&
          item.entity_id &&
          item.action_url.startsWith("/business/leads/") &&
          !validLeadIds.has(item.entity_id)
        ) {
          return { ...item, action_url: "/business/leads" };
        }
        return item;
      });
    }

    if (role === "super_admin") {
      const bizIds = Array.from(
        new Set(
          items
            .filter(
              (i) =>
                i.entity_type === "business" &&
                i.entity_id &&
                i.action_url.startsWith("/super-admin/businesses/")
            )
            .map((i) => i.entity_id!)
        )
      );
      if (bizIds.length === 0) return items;

      const bizRows = await prisma.business.findMany({
        where: { id: { in: bizIds } },
        select: { id: true },
      });
      const validBizIds = new Set(bizRows.map((r) => r.id));

      return items.map((item) => {
        if (
          item.entity_type === "business" &&
          item.entity_id &&
          item.action_url.startsWith("/super-admin/businesses/") &&
          !validBizIds.has(item.entity_id)
        ) {
          return { ...item, action_url: "/super-admin/businesses" };
        }
        return item;
      });
    }

    return items;
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return items.map((item) => {
      if (
        role === "business_admin" &&
        businessId &&
        item.entity_type === "member" &&
        item.entity_id &&
        getLocalMemberLifecycle(businessId, item.entity_id) === "archived"
      ) {
        return { ...item, action_url: "/business/members" };
      }
      return item;
    });
  }

  if (role === "business_admin" && businessId) {
    const memberIds = Array.from(
      new Set(
        items
          .filter((i) => i.entity_type === "member" && i.entity_id && i.action_url.startsWith("/business/members/"))
          .map((i) => i.entity_id!)
      )
    );
    const leadIds = Array.from(
      new Set(
        items
          .filter((i) => i.entity_type === "lead" && i.entity_id)
          .map((i) => i.entity_id!)
      )
    );

    const validMemberIds = new Set<string>();
    const validLeadIds = new Set<string>();

    if (memberIds.length > 0) {
      const { data } = await admin
        .from("members")
        .select("id")
        .eq("business_id", businessId)
        .in("id", memberIds);
      for (const r of data ?? []) validMemberIds.add(String(r.id));
    }

    if (leadIds.length > 0) {
      const { data } = await admin
        .from("leads")
        .select("id")
        .eq("business_id", businessId)
        .in("id", leadIds);
      for (const r of data ?? []) validLeadIds.add(String(r.id));
    }

    return items.map((item) => {
      if (
        item.entity_type === "member" &&
        item.entity_id &&
        item.action_url.startsWith("/business/members/") &&
        !validMemberIds.has(item.entity_id)
      ) {
        return { ...item, action_url: "/business/members" };
      }
      if (
        item.entity_type === "lead" &&
        item.entity_id &&
        item.action_url.startsWith("/business/leads/") &&
        !validLeadIds.has(item.entity_id)
      ) {
        return { ...item, action_url: "/business/leads" };
      }
      return item;
    });
  }

  if (role === "super_admin") {
    const bizIds = Array.from(
      new Set(
        items
          .filter((i) => i.entity_type === "business" && i.entity_id && i.action_url.startsWith("/super-admin/businesses/"))
          .map((i) => i.entity_id!)
      )
    );
    if (bizIds.length === 0) return items;

    const validBizIds = new Set<string>();
    const { data } = await admin.from("businesses").select("id").in("id", bizIds);
    for (const r of data ?? []) validBizIds.add(String(r.id));

    return items.map((item) => {
      if (
        item.entity_type === "business" &&
        item.entity_id &&
        item.action_url.startsWith("/super-admin/businesses/") &&
        !validBizIds.has(item.entity_id)
      ) {
        return { ...item, action_url: "/super-admin/businesses" };
      }
      return item;
    });
  }

  return items;
}

// ---------------------------------------------------------------------------
// PUBLIC QUERY & READ-STATE MUTATIONS
// ---------------------------------------------------------------------------

export async function listNotifications(
  params: ListNotificationsParams
): Promise<ListNotificationsResult> {
  if (params.role === "business_admin" && !params.businessId) {
    return { notifications: [], unreadCount: 0, totalCount: 0, hasMore: false };
  }

  if (params.sync !== false) {
    await syncNotificationsIfDue(params.role, params.businessId);
  }

  const limit = Math.min(50, Math.max(1, Math.floor(params.limit ?? 12)));
  const offset = Math.max(0, Math.floor(params.offset ?? 0));
  const filter = params.filter === "unread" ? "unread" : "all";

  if (isMysqlConfigured()) {
    const prisma = getPrismaClient();
    if (!prisma) {
      return { notifications: [], unreadCount: 0, totalCount: 0, hasMore: false };
    }

    const baseWhere: Prisma.NotificationWhereInput = {
      recipientRole: params.role,
      ...(params.role === "business_admin" && params.businessId
        ? { businessId: params.businessId }
        : { businessId: null }),
    };

    const listWhere: Prisma.NotificationWhereInput =
      filter === "unread" ? { ...baseWhere, isRead: false } : baseWhere;

    const [rows, totalCount, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where: listWhere,
        orderBy: { createdAt: "desc" },
        skip: offset,
        take: limit,
      }),
      prisma.notification.count({ where: listWhere }),
      prisma.notification.count({ where: { ...baseWhere, isRead: false } }),
    ]);

    const mapped = rows.map(mapPrismaNotificationRow);
    const safeItems = await resolveSafeActionUrls(params.role, params.businessId, mapped);

    return {
      notifications: safeItems,
      unreadCount,
      totalCount,
      hasMore: offset + safeItems.length < totalCount,
    };
  }

  const admin = createSupabaseAdminClient();
  if (admin) {
    let listQuery = admin
      .from("notifications")
      .select("*", { count: "exact" })
      .eq("recipient_role", params.role)
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);

    let unreadQuery = admin
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("recipient_role", params.role)
      .eq("is_read", false);

    if (params.role === "business_admin" && params.businessId) {
      listQuery = listQuery.eq("business_id", params.businessId);
      unreadQuery = unreadQuery.eq("business_id", params.businessId);
    } else {
      listQuery = listQuery.is("business_id", null);
      unreadQuery = unreadQuery.is("business_id", null);
    }

    if (filter === "unread") {
      listQuery = listQuery.eq("is_read", false);
    }

    const [listRes, unreadRes] = await Promise.all([listQuery, unreadQuery]);
    if (listRes.error) {
      console.error("Failed to list notifications:", listRes.error);
      return { notifications: [], unreadCount: 0, totalCount: 0, hasMore: false };
    }

    const mapped = (listRes.data ?? []).map((row) =>
      mapSupabaseNotificationRow(row as Record<string, unknown>)
    );
    const safeItems = await resolveSafeActionUrls(params.role, params.businessId, mapped);
    const totalCount = Number(listRes.count ?? safeItems.length);
    const unreadCount = Number(unreadRes.count ?? 0);

    return {
      notifications: safeItems,
      unreadCount,
      totalCount,
      hasMore: offset + safeItems.length < totalCount,
    };
  }

  if (!allowLocalFallback()) {
    return { notifications: [], unreadCount: 0, totalCount: 0, hasMore: false };
  }

  const store = readLocalNotificationsStore();
  const scoped = store.notifications.filter((n) =>
    params.role === "super_admin"
      ? n.recipient_role === "super_admin" && n.business_id === null
      : n.recipient_role === "business_admin" && n.business_id === params.businessId
  );

  const unreadCount = scoped.filter((n) => !n.is_read).length;
  const filtered = filter === "unread" ? scoped.filter((n) => !n.is_read) : scoped;
  const paged = filtered.slice(offset, offset + limit);
  const safeItems = await resolveSafeActionUrls(params.role, params.businessId, paged);

  return {
    notifications: safeItems,
    unreadCount,
    totalCount: filtered.length,
    hasMore: offset + safeItems.length < filtered.length,
  };
}

export async function markNotificationRead(params: {
  role: NotificationRecipientRole;
  businessId: string | null;
  notificationId: string;
}): Promise<{ ok: true } | { ok: false; statusCode: number; error: string }> {
  if (params.role === "business_admin" && !params.businessId) {
    return { ok: false, statusCode: 403, error: "Business scope is required." };
  }
  const nowIso = new Date().toISOString();

  if (isMysqlConfigured()) {
    const prisma = getPrismaClient();
    if (!prisma) {
      return { ok: false, statusCode: 503, error: "Notification service is unavailable." };
    }

    const existing = await prisma.notification.findFirst({
      where: {
        id: params.notificationId,
        recipientRole: params.role,
        ...(params.role === "business_admin" && params.businessId
          ? { businessId: params.businessId }
          : { businessId: null }),
      },
      select: { id: true, isRead: true },
    });

    if (!existing) {
      return { ok: false, statusCode: 404, error: "Notification not found or access denied." };
    }

    if (!existing.isRead) {
      await prisma.notification.update({
        where: { id: existing.id },
        data: { isRead: true, readAt: new Date(nowIso) },
      });
    }
    return { ok: true };
  }

  const admin = createSupabaseAdminClient();
  if (admin) {
    let query = admin
      .from("notifications")
      .update({ is_read: true, read_at: nowIso })
      .eq("id", params.notificationId)
      .eq("recipient_role", params.role);

    query =
      params.role === "business_admin" && params.businessId
        ? query.eq("business_id", params.businessId)
        : query.is("business_id", null);

    const { data, error } = await query.select("id").maybeSingle();
    if (error) {
      return { ok: false, statusCode: 400, error: "Could not mark notification as read." };
    }
    if (!data) {
      return { ok: false, statusCode: 404, error: "Notification not found or access denied." };
    }
    return { ok: true };
  }

  if (!allowLocalFallback()) {
    return { ok: false, statusCode: 503, error: "Notification service is unavailable." };
  }

  const store = readLocalNotificationsStore();
  const target = store.notifications.find(
    (n) =>
      n.id === params.notificationId &&
      n.recipient_role === params.role &&
      (params.role === "super_admin"
        ? n.business_id === null
        : n.business_id === params.businessId)
  );
  if (!target) {
    return { ok: false, statusCode: 404, error: "Notification not found or access denied." };
  }
  if (!target.is_read) {
    target.is_read = true;
    target.read_at = nowIso;
    writeLocalNotificationsStore(store);
  }
  return { ok: true };
}

export async function markAllNotificationsRead(params: {
  role: NotificationRecipientRole;
  businessId: string | null;
}): Promise<{ ok: true; updatedCount: number } | { ok: false; statusCode: number; error: string }> {
  if (params.role === "business_admin" && !params.businessId) {
    return { ok: false, statusCode: 403, error: "Business scope is required." };
  }
  const nowIso = new Date().toISOString();

  if (isMysqlConfigured()) {
    const prisma = getPrismaClient();
    if (!prisma) {
      return { ok: false, statusCode: 503, error: "Notification service is unavailable." };
    }

    const result = await prisma.notification.updateMany({
      where: {
        recipientRole: params.role,
        isRead: false,
        ...(params.role === "business_admin" && params.businessId
          ? { businessId: params.businessId }
          : { businessId: null }),
      },
      data: { isRead: true, readAt: new Date(nowIso) },
    });
    return { ok: true, updatedCount: result.count };
  }

  const admin = createSupabaseAdminClient();
  if (admin) {
    let query = admin
      .from("notifications")
      .update({ is_read: true, read_at: nowIso })
      .eq("recipient_role", params.role)
      .eq("is_read", false);

    query =
      params.role === "business_admin" && params.businessId
        ? query.eq("business_id", params.businessId)
        : query.is("business_id", null);

    const { data, error } = await query.select("id");
    if (error) {
      return { ok: false, statusCode: 400, error: "Could not mark all notifications as read." };
    }
    return { ok: true, updatedCount: (data ?? []).length };
  }

  if (!allowLocalFallback()) {
    return { ok: false, statusCode: 503, error: "Notification service is unavailable." };
  }

  const store = readLocalNotificationsStore();
  let updatedCount = 0;
  for (const n of store.notifications) {
    const matchesScope =
      n.recipient_role === params.role &&
      (params.role === "super_admin" ? n.business_id === null : n.business_id === params.businessId);
    if (matchesScope && !n.is_read) {
      n.is_read = true;
      n.read_at = nowIso;
      updatedCount += 1;
    }
  }
  if (updatedCount > 0) {
    writeLocalNotificationsStore(store);
  }
  return { ok: true, updatedCount };
}
