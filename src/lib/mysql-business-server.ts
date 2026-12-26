import "server-only";

import crypto from "node:crypto";
import type { Prisma } from "@prisma/client";
import { getPrismaClient } from "@/lib/db";
import { validateSafeImageUrl } from "@/lib/security";
import { sanitizeBrandTheme } from "@/lib/brand-themes";
import {
  DEFAULT_BUSINESS_TIMEZONE,
  getBusinessLocalDateString,
} from "@/lib/attendance-utils";
import {
  addCalendarDaysToIsoDate,
  DEFAULT_GRACE_PERIOD_DAYS,
  normalizeGracePeriodDays,
  resolveCurrentMembershipStatus,
} from "@/lib/membership-grace-period";
import {
  addIsoDateDays,
  differenceInIsoDays,
  normalizeMembershipPauseSettings,
} from "@/lib/membership-pause";
import {
  buildMemberCapacitySummary,
  checkCanAddMembers,
  normalizePlanMaxMembers,
  parsePositiveCapacityInt,
} from "@/lib/member-capacity";
import { getSingleBusinessCapacitySummary } from "@/lib/member-capacity-server";
import {
  emitBusinessPaymentRecordedNotification,
  invalidateNotificationSyncCache,
} from "@/lib/notifications-server";
import type {
  BrandThemeConfig,
  Business,
  MemberCapacitySummary,
  MembershipPauseSettings,
  MembershipPlan,
  MembershipStatus,
  MessageTemplate,
} from "@/types";

function toFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = typeof value === "number" ? value : Number(value);
  return Number.isFinite(num) ? num : null;
}

function toDateOnly(value: Date | string | null | undefined): string {
  if (!value) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

function parseDateOnly(dateStr: string): Date {
  return new Date(`${dateStr}T00:00:00.000Z`);
}

function digitsOnly(phone: string): string {
  return phone.replace(/\D/g, "").slice(0, 24);
}

function isUniqueConstraintError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === "P2002"
  );
}

type PrismaTx = Prisma.TransactionClient;

async function resolveCapacityInsideTx(
  tx: PrismaTx,
  businessId: string
): Promise<MemberCapacitySummary> {
  // Serialize concurrent creates/restores against the tenant root row
  if (typeof tx.$queryRawUnsafe === "function") {
    await tx.$queryRawUnsafe("SELECT id FROM businesses WHERE id = ? FOR UPDATE", businessId);
  }

  const [memberCount, business, latestSub, plans] = await Promise.all([
    tx.member.count({
      where: {
        businessId,
        lifecycleStatus: { not: "archived" },
      },
    }),
    tx.business.findUnique({
      where: { id: businessId },
      select: { subscriptionPlan: true, memberLimitOverride: true },
    }),
    tx.saasSubscription.findFirst({
      where: { businessId, status: { not: "renewed" } },
      orderBy: { createdAt: "desc" },
      select: { saasPlanId: true },
    }),
    tx.saasPlan.findMany({
      select: { id: true, name: true, maxMembers: true, isActive: true },
    }),
  ]);

  if (!business) {
    return buildMemberCapacitySummary({ memberCount: null, unavailable: true });
  }

  const planById = new Map<string, number | null>();
  const planByName = new Map<string, number | null>();
  for (const p of plans) {
    const normalized = normalizePlanMaxMembers(p.maxMembers);
    planById.set(p.id, normalized);
    const key = p.name.trim().toLowerCase();
    if (key && (!planByName.has(key) || p.isActive !== false)) {
      planByName.set(key, normalized);
    }
  }

  const nameKey = (business.subscriptionPlan || "").trim().toLowerCase();
  const matchedPlanMax =
    (nameKey ? planByName.get(nameKey) : undefined) ??
    (latestSub ? planById.get(latestSub.saasPlanId) : undefined) ??
    null;

  return buildMemberCapacitySummary({
    memberCount,
    overrideLimit: parsePositiveCapacityInt(business.memberLimitOverride),
    planMaxMembers: matchedPlanMax,
  });
}

function serializeMysqlBusinessProfile(row: {
  id: string;
  businessCode: string;
  name: string;
  ownerName: string;
  category: string;
  phone: string;
  email: string | null;
  address: string | null;
  upiId: string;
  upiName: string;
  upiQrUrl: string | null;
  businessDescription: string | null;
  logoUrl: string | null;
  instagramUrl: string | null;
  facebookUrl: string | null;
  googleBusinessUrl: string | null;
  brandTheme: unknown;
  timezone: string;
  attendanceEnabled: boolean;
  qrAttendanceEnabled: boolean;
  manualAttendanceEnabled: boolean;
  attendanceQrToken: string | null;
  attendanceLatitude: unknown;
  attendanceLongitude: unknown;
  attendanceLocationAccuracyM: unknown;
  attendanceLocationUpdatedAt: Date | null;
  attendanceLocationAddress: string | null;
  membershipPauseEnabled: boolean;
  membershipPauseSettings: unknown;
  gracePeriodEnabled: boolean;
  gracePeriodEnabledAt: Date | null;
  gracePeriodDays: number;
  accountStatus: string;
  subscriptionPlan: string;
  subscriptionStartDate: Date;
  subscriptionEndDate: Date | null;
  subscriptionStatus: string;
}) {
  return {
    id: row.id,
    business_code: row.businessCode,
    name: row.name,
    owner_name: row.ownerName,
    category: row.category,
    phone: row.phone,
    email: row.email ?? "",
    address: row.address ?? "",
    upi_id: row.upiId,
    upi_name: row.upiName,
    upi_qr_url: row.upiQrUrl ?? "",
    business_description: row.businessDescription ?? "",
    logo_url: row.logoUrl ?? "",
    instagram_url: row.instagramUrl ?? "",
    facebook_url: row.facebookUrl ?? "",
    google_business_url: row.googleBusinessUrl ?? "",
    brand_theme: sanitizeBrandTheme(row.brandTheme),
    timezone: row.timezone || DEFAULT_BUSINESS_TIMEZONE,
    attendance_enabled: row.attendanceEnabled !== false,
    qr_attendance_enabled: Boolean(row.qrAttendanceEnabled),
    manual_attendance_enabled: row.manualAttendanceEnabled !== false,
    attendance_qr_token: row.attendanceQrToken ?? "",
    attendance_latitude: toFiniteNumber(row.attendanceLatitude),
    attendance_longitude: toFiniteNumber(row.attendanceLongitude),
    attendance_location_accuracy_m: toFiniteNumber(row.attendanceLocationAccuracyM),
    attendance_location_updated_at: row.attendanceLocationUpdatedAt
      ? row.attendanceLocationUpdatedAt.toISOString()
      : null,
    attendance_location_address: row.attendanceLocationAddress ?? null,
    membership_pause_enabled: row.membershipPauseEnabled === true,
    membership_pause_settings: row.membershipPauseSettings ?? null,
    grace_period_enabled: row.gracePeriodEnabled === true,
    grace_period_enabled_at: row.gracePeriodEnabledAt
      ? row.gracePeriodEnabledAt.toISOString()
      : null,
    grace_period_days: Number(row.gracePeriodDays || DEFAULT_GRACE_PERIOD_DAYS),
    account_status: row.accountStatus,
    subscription_plan: row.subscriptionPlan,
    subscription_start_date: toDateOnly(row.subscriptionStartDate),
    subscription_end_date: toDateOnly(row.subscriptionEndDate),
    subscription_status: row.subscriptionStatus,
  };
}

// ---------------------------------------------------------------------------
// 1. BUSINESS PROFILE & ATTENDANCE LOCATION
// ---------------------------------------------------------------------------
export async function mysqlGetBusinessProfile(businessId: string) {
  const prisma = getPrismaClient();
  if (!prisma) return null;
  const row = await prisma.business.findUnique({ where: { id: businessId } });
  return row ? serializeMysqlBusinessProfile(row) : null;
}

export async function mysqlUpdateBusinessProfile(params: {
  businessId: string;
  actorUserId: string;
  actorName: string;
  businessUpdate: Record<
    string,
    string | number | boolean | null | BrandThemeConfig | MembershipPauseSettings
  >;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, statusCode: 503, error: "Database unavailable." };

  const u = params.businessUpdate;
  const data: Prisma.BusinessUpdateInput = {};

  if (typeof u.name === "string") data.name = u.name;
  if (typeof u.phone === "string") data.phone = u.phone;
  if (typeof u.address === "string") data.address = u.address;
  if (typeof u.upi_id === "string") data.upiId = u.upi_id;
  if (typeof u.upi_name === "string") data.upiName = u.upi_name;
  if (typeof u.upi_qr_url === "string") data.upiQrUrl = u.upi_qr_url || null;
  if (typeof u.business_description === "string") {
    data.businessDescription = u.business_description || null;
  }
  if (typeof u.logo_url === "string") data.logoUrl = u.logo_url || null;
  if (typeof u.instagram_url === "string") data.instagramUrl = u.instagram_url || null;
  if (typeof u.facebook_url === "string") data.facebookUrl = u.facebook_url || null;
  if (typeof u.google_business_url === "string") {
    data.googleBusinessUrl = u.google_business_url || null;
  }
  if (u.attendance_location_address === null || typeof u.attendance_location_address === "string") {
    data.attendanceLocationAddress = u.attendance_location_address || null;
  }
  if (typeof u.timezone === "string") data.timezone = u.timezone;
  if (typeof u.category === "string") data.category = u.category;
  if (typeof u.attendance_latitude === "number") {
    data.attendanceLatitude = u.attendance_latitude;
  }
  if (typeof u.attendance_longitude === "number") {
    data.attendanceLongitude = u.attendance_longitude;
  }
  if (
    u.attendance_location_accuracy_m === null ||
    typeof u.attendance_location_accuracy_m === "number"
  ) {
    data.attendanceLocationAccuracyM = u.attendance_location_accuracy_m;
  }
  if (typeof u.attendance_location_updated_at === "string") {
    data.attendanceLocationUpdatedAt = new Date(u.attendance_location_updated_at);
  }
  if (u.membership_pause_settings !== undefined) {
    data.membershipPauseSettings = u.membership_pause_settings as unknown as Prisma.InputJsonValue;
  }
  if (typeof u.grace_period_days === "number") {
    data.gracePeriodDays = u.grace_period_days;
  }
  if (u.brand_theme !== undefined) {
    data.brandTheme = u.brand_theme as unknown as Prisma.InputJsonValue;
  }

  const locationSubmitted =
    typeof u.attendance_latitude === "number" && typeof u.attendance_longitude === "number";

  const saved = await prisma.$transaction(async (tx) => {
    const current = await tx.business.findUnique({
      where: { id: params.businessId },
      select: { id: true, attendanceLatitude: true, attendanceLongitude: true },
    });
    if (!current) return null;

    const prevLat = toFiniteNumber(current.attendanceLatitude);
    const prevLng = toFiniteNumber(current.attendanceLongitude);

    const updated = await tx.business.update({
      where: { id: params.businessId },
      data,
    });

    if (
      locationSubmitted &&
      (prevLat !== u.attendance_latitude || prevLng !== u.attendance_longitude)
    ) {
      await tx.businessLocationAudit.create({
        data: {
          id: crypto.randomUUID(),
          businessId: params.businessId,
          actorUserId: params.actorUserId || null,
          actorName: params.actorName,
          previousLatitude: prevLat,
          previousLongitude: prevLng,
          newLatitude: u.attendance_latitude as number,
          newLongitude: u.attendance_longitude as number,
        },
      });
      await tx.activityLog.create({
        data: {
          id: crypto.randomUUID(),
          businessId: params.businessId,
          userName: params.actorName,
          entityType: "business",
          entityId: params.businessId,
          action: "Attendance Location Updated",
          description: `Updated QR attendance coordinates to ${u.attendance_latitude}, ${u.attendance_longitude}`,
        },
      });
    }

    return updated;
  });

  if (!saved) {
    return {
      ok: false as const,
      statusCode: 404,
      error: locationSubmitted
        ? "Could not save business attendance location. Previous location was preserved."
        : "Business profile could not be found.",
    };
  }

  return { ok: true as const, business: serializeMysqlBusinessProfile(saved) };
}

// ---------------------------------------------------------------------------
// 2. MEMBERS SNAPSHOT & ATOMIC MEMBER CREATION / UPDATE / ARCHIVE / RESTORE
// ---------------------------------------------------------------------------
function serializeMysqlMember(
  row: {
    id: string;
    businessId: string;
    memberCode: string;
    fullName: string;
    phone: string;
    email: string | null;
    photoUrl: string | null;
    photoStoragePath: string | null;
    gender: string | null;
    dateOfBirth: Date | null;
    bloodGroup: string | null;
    address: string | null;
    city: string | null;
    emergencyContactName: string | null;
    emergencyContactPhone: string | null;
    joinDate: Date;
    status: string;
    lifecycleStatus: string;
    archivedAt: Date | null;
    archivedByName: string | null;
    notes: string | null;
    importJobId: string | null;
    createdAt: Date;
    updatedAt: Date;
  },
  currentMembership: ReturnType<typeof serializeMysqlMembership> | undefined,
  businessToday: string,
  business?: Business | null
) {
  return {
    id: row.id,
    business_id: row.businessId,
    member_code: row.memberCode,
    full_name: row.fullName,
    phone: row.phone,
    email: row.email || undefined,
    photo_url: row.photoUrl || undefined,
    photo_storage_path: row.photoStoragePath || undefined,
    gender: row.gender || undefined,
    date_of_birth: row.dateOfBirth ? toDateOnly(row.dateOfBirth) : undefined,
    blood_group: row.bloodGroup || undefined,
    address: row.address || undefined,
    city: row.city || undefined,
    emergency_contact_name: row.emergencyContactName || undefined,
    emergency_contact_phone: row.emergencyContactPhone || undefined,
    join_date: toDateOnly(row.joinDate),
    status: resolveCurrentMembershipStatus({
      memberStatus: row.status as
        | "active"
        | "expiring_soon"
        | "grace_period"
        | "expired"
        | "upcoming"
        | "paused"
        | "inactive",
      membership: currentMembership,
      today: businessToday,
      gracePeriodEnabled: business?.grace_period_enabled === true,
      gracePeriodEnabledAt: business?.grace_period_enabled_at,
    }),
    lifecycle_status: (row.lifecycleStatus || "active") as "active" | "archived",
    archived_at: row.archivedAt ? row.archivedAt.toISOString() : null,
    archived_by_name: row.archivedByName || null,
    notes: row.notes || undefined,
    import_job_id: row.importJobId || undefined,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt ? row.updatedAt.toISOString() : undefined,
    current_membership: currentMembership,
  };
}

function serializeMysqlMembership(
  row: {
    id: string;
    businessId: string;
    memberId: string;
    planId: string;
    startDate: Date;
    endDate: Date;
    graceUntilDate: Date;
    planFee: unknown;
    discount: unknown;
    finalAmount: unknown;
    paidAmount: unknown;
    balanceAmount: unknown;
    status: string;
    actionType: string | null;
    renewedIntoId: string | null;
    dataSource: string;
    importJobId: string | null;
    notes: string | null;
    createdAt: Date;
  },
  planName: string
) {
  return {
    id: row.id,
    business_id: row.businessId,
    member_id: row.memberId,
    plan_id: row.planId,
    plan_name: planName,
    start_date: toDateOnly(row.startDate),
    end_date: toDateOnly(row.endDate),
    grace_until_date: toDateOnly(row.graceUntilDate),
    plan_fee: Number(row.planFee || 0),
    discount: Number(row.discount || 0),
    final_amount: Number(row.finalAmount || 0),
    paid_amount: Number(row.paidAmount || 0),
    balance_amount: Number(row.balanceAmount || 0),
    status: (row.status === "cancelled" ? "expired" : row.status) as
      | MembershipStatus
      | "renewed"
      | "paused",
    action_type: (row.actionType as "initial" | "renewal" | "plan_change" | undefined) || undefined,
    data_source: (row.dataSource || "manual") as "manual" | "import",
    import_job_id: row.importJobId || undefined,
    notes: row.notes || undefined,
    created_at: row.createdAt.toISOString(),
    renewed_into_id: row.renewedIntoId || undefined,
  };
}

const DEFAULT_TEMPLATE_SEEDS: Array<{
  templateKey: string;
  title: string;
  content: string;
}> = [
  {
    templateKey: "renewal_reminder",
    title: "Renewal Reminder",
    content:
      "Dear {member_name}, your {plan_name} at {business_name} expires on {expiry_date}. To continue uninterrupted access and avoid late fees, please renew today: Pay via UPI to {upi_id} or visit the front desk. Thank you!",
  },
  {
    templateKey: "grace_alert",
    title: "Grace Period Urgent Alert",
    content:
      "Hello {member_name}, your membership at {business_name} expired on {expiry_date}. You are currently in the 3-day grace period. Please clear pending dues of {pending_amount} via UPI {upi_id} or front desk to keep your access active.",
  },
  {
    templateKey: "payment_receipt",
    title: "Payment Receipt",
    content:
      "Hi {member_name}, thank you for your payment of {pending_amount} at {business_name} for {plan_name}. Reference: {ref_no}. Your membership is valid until {expiry_date}. Have a great session!",
  },
  {
    templateKey: "lead_welcome",
    title: "Lead Welcome & Inquiry Follow-up",
    content:
      "Hello {member_name}, thank you for your inquiry with {business_name}! We'd love to invite you for a free walkthrough and trial session. Let us know a convenient time to schedule. Best regards!",
  },
];

const VALID_TEMPLATE_KEYS = new Set<MessageTemplate["template_key"]>([
  "renewal_reminder",
  "payment_receipt",
  "lead_welcome",
  "grace_alert",
  "custom",
]);

function serializeMysqlTemplate(row: {
  id: string;
  businessId: string;
  templateKey: string;
  title: string;
  content: string;
  isDefault: boolean;
}): MessageTemplate {
  const key = VALID_TEMPLATE_KEYS.has(row.templateKey as MessageTemplate["template_key"])
    ? (row.templateKey as MessageTemplate["template_key"])
    : "custom";
  return {
    id: row.id,
    business_id: row.businessId,
    template_key: key,
    title: row.title,
    content: row.content,
    is_default: row.isDefault,
  };
}

async function ensureDefaultMysqlTemplates(businessId: string): Promise<MessageTemplate[]> {
  const prisma = getPrismaClient();
  if (!prisma) return [];
  const existing = await prisma.messageTemplate.findMany({
    where: { businessId },
    orderBy: { templateKey: "asc" },
  });
  if (existing.length > 0) {
    return existing.map(serializeMysqlTemplate);
  }

  for (const seed of DEFAULT_TEMPLATE_SEEDS) {
    await prisma.messageTemplate.create({
      data: {
        id: crypto.randomUUID(),
        businessId,
        templateKey: seed.templateKey,
        title: seed.title,
        content: seed.content,
        isDefault: true,
      },
    }).catch(() => undefined);
  }

  const seeded = await prisma.messageTemplate.findMany({
    where: { businessId },
    orderBy: { templateKey: "asc" },
  });
  return seeded.map(serializeMysqlTemplate);
}

export async function mysqlGetBusinessMembersSnapshot(
  businessId: string,
  business?: Business | null
) {
  const prisma = getPrismaClient();
  if (!prisma) return null;

  const capacityHint = {
    subscription_plan: business?.current_plan_name ?? null,
    member_limit_override: business?.member_limit_override ?? null,
  };

  const [
    memberRows,
    membershipRows,
    pauseRows,
    paymentRows,
    planRows,
    followupRows,
    logRows,
    templates,
    capacity,
  ] = await Promise.all([
    prisma.member.findMany({
      where: { businessId },
      orderBy: { createdAt: "desc" },
      take: 10000,
    }),
    prisma.membership.findMany({
      where: { businessId },
      orderBy: { createdAt: "desc" },
      take: 10000,
    }),
    prisma.membershipPause.findMany({
      where: { businessId },
      orderBy: { createdAt: "desc" },
      take: 10000,
    }),
    prisma.memberPayment.findMany({
      where: { businessId },
      orderBy: { paidAt: "desc" },
      take: 10000,
    }),
    prisma.membershipPlan.findMany({
      where: { businessId },
      orderBy: { createdAt: "asc" },
    }),
    prisma.memberFollowup.findMany({
      where: { businessId },
      orderBy: { createdAt: "desc" },
      take: 10000,
    }),
    prisma.activityLog.findMany({
      where: {
        businessId,
        entityType: { in: ["member", "membership", "payment", "renewal", "followup"] },
      },
      orderBy: { createdAt: "desc" },
      take: 10000,
    }),
    ensureDefaultMysqlTemplates(businessId),
    getSingleBusinessCapacitySummary(businessId, capacityHint),
  ]);

  const plans: MembershipPlan[] = planRows.map((p) => ({
    id: p.id,
    business_id: businessId,
    name: p.name,
    duration_days: Number(p.durationDays || 0),
    price: Number(p.price || 0),
    grace_period_days: Number(p.gracePeriodDays || 0),
    description: p.description || undefined,
    is_active: Boolean(p.isActive),
    created_at: p.createdAt.toISOString(),
  }));
  const planNameById = new Map(plans.map((p) => [p.id, p.name]));

  const memberships = membershipRows.map((row) =>
    serializeMysqlMembership(row, planNameById.get(row.planId) || "Membership Plan")
  );
  const membershipPauses = pauseRows.map((row) => ({
    id: row.id,
    business_id: businessId,
    member_id: row.memberId,
    membership_id: row.membershipId,
    status: row.status,
    pause_start_date: toDateOnly(row.pauseStartDate),
    expected_resume_date: toDateOnly(row.expectedResumeDate),
    actual_resume_date: row.actualResumeDate ? toDateOnly(row.actualResumeDate) : null,
    paused_days: row.pausedDays === null ? null : Number(row.pausedDays),
    original_end_date: toDateOnly(row.originalEndDate),
    adjusted_end_date: row.adjustedEndDate ? toDateOnly(row.adjustedEndDate) : null,
    original_grace_until_date: toDateOnly(row.originalGraceUntilDate),
    adjusted_grace_until_date: row.adjustedGraceUntilDate
      ? toDateOnly(row.adjustedGraceUntilDate)
      : null,
    reason: row.reason || null,
    paused_by_name: row.pausedByName || "Business Admin",
    resumed_by_name: row.resumedByName || null,
    created_at: row.createdAt.toISOString(),
    resumed_at: row.resumedAt ? row.resumedAt.toISOString() : null,
  }));

  const latestMembershipByMember = new Map<string, (typeof memberships)[number]>();
  for (const ms of memberships) {
    if (!latestMembershipByMember.has(ms.member_id)) {
      latestMembershipByMember.set(ms.member_id, ms);
    }
  }

  const businessToday = getBusinessLocalDateString(
    new Date(),
    business?.timezone || DEFAULT_BUSINESS_TIMEZONE
  );
  const members = memberRows.map((row) =>
    serializeMysqlMember(row, latestMembershipByMember.get(row.id), businessToday, business)
  );
  const memberById = new Map(members.map((m) => [m.id, m]));
  const membershipById = new Map(memberships.map((ms) => [ms.id, ms]));

  const payments = paymentRows.map((row) => ({
    id: row.id,
    business_id: businessId,
    membership_id: row.membershipId,
    member_id: row.memberId,
    member_name: memberById.get(row.memberId)?.full_name || "",
    plan_name: membershipById.get(row.membershipId)?.plan_name || "",
    amount: Number(row.amount || 0),
    payment_mode: row.paymentMode,
    transaction_ref: row.transactionRef || undefined,
    status: row.status,
    data_source: row.dataSource || "manual",
    import_job_id: row.importJobId || undefined,
    notes: row.notes || undefined,
    paid_at: row.paidAt.toISOString(),
  }));

  const memberFollowups = followupRows.map((row) => ({
    id: row.id,
    business_id: businessId,
    member_id: row.memberId,
    note: row.note,
    followup_date: row.followupDate ? toDateOnly(row.followupDate) : undefined,
    status: row.status,
    recorded_by_name: row.recordedByName || "Business Admin",
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt ? row.updatedAt.toISOString() : undefined,
  }));

  const logs = logRows.map((row) => ({
    id: row.id,
    business_id: businessId,
    user_name: row.userName || "Business Admin",
    entity_type: row.entityType,
    entity_id: row.entityId,
    action: row.action,
    description: row.description,
    created_at: row.createdAt.toISOString(),
  }));

  return {
    ok: true as const,
    mode: "database" as const,
    members,
    memberships,
    membershipPauses,
    payments,
    plans,
    memberFollowups,
    logs,
    templates,
    capacity,
  };
}

export async function mysqlCreateBusinessMember(params: {
  businessId: string;
  actorName: string;
  business: Business | null | undefined;
  fullName: string;
  phone: string;
  email: string | null;
  gender: string | null;
  dateOfBirth: string | null;
  bloodGroup: string | null;
  address: string | null;
  city: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  notes: string | null;
  planId: string;
  discount: number;
  paidInput: number;
  paymentMode: string;
  timezone: string;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, statusCode: 503, error: "Database unavailable." };

  const localTimezone = params.business?.timezone || params.timezone || DEFAULT_BUSINESS_TIMEZONE;
  const startDate = getBusinessLocalDateString(new Date(), localTimezone);
  const graceDays = params.business?.grace_period_enabled
    ? normalizeGracePeriodDays(params.business.grace_period_days ?? DEFAULT_GRACE_PERIOD_DAYS)
    : 0;
  if (graceDays === null) {
    return { ok: false as const, statusCode: 500, error: "Grace Period duration is invalid." };
  }

  const outcome = await prisma.$transaction(async (tx) => {
    const capacityBefore = await resolveCapacityInsideTx(tx, params.businessId);
    const capCheck = checkCanAddMembers(capacityBefore, 1);
    if (!capCheck.allowed) {
      return {
        ok: false as const,
        statusCode: 403,
        error: capCheck.error,
        code: "MEMBER_CAPACITY_REACHED",
        capacity: capacityBefore,
      };
    }

    const plan = await tx.membershipPlan.findFirst({
      where: { id: params.planId, businessId: params.businessId, isActive: true },
      select: { id: true, name: true, durationDays: true, price: true },
    });
    if (!plan) {
      return {
        ok: false as const,
        statusCode: 400,
        error: "Selected membership plan is unavailable.",
      };
    }

    const existingCodes = await tx.member.findMany({
      where: { businessId: params.businessId },
      select: { memberCode: true },
    });
    const usedCodes = new Set(existingCodes.map((r) => r.memberCode));
    let suffix = 101;
    while (usedCodes.has(`M-${suffix}`)) suffix += 1;
    const memberCode = `M-${suffix}`;

    const endDate = addCalendarDaysToIsoDate(startDate, Number(plan.durationDays));
    const graceUntilDate = addCalendarDaysToIsoDate(endDate, graceDays);
    const planFee = Number(plan.price);
    const finalAmount = Math.max(0, planFee - params.discount);
    const paidAmount = Math.min(params.paidInput, finalAmount);
    const balanceAmount = Math.max(0, finalAmount - paidAmount);

    const memberId = crypto.randomUUID();
    const membershipId = crypto.randomUUID();

    await tx.member.create({
      data: {
        id: memberId,
        businessId: params.businessId,
        memberCode,
        fullName: params.fullName,
        phone: params.phone,
        phoneDigits: digitsOnly(params.phone),
        email: params.email,
        gender: params.gender,
        dateOfBirth: params.dateOfBirth ? parseDateOnly(params.dateOfBirth) : null,
        bloodGroup: params.bloodGroup,
        address: params.address,
        city: params.city,
        emergencyContactName: params.emergencyContactName,
        emergencyContactPhone: params.emergencyContactPhone,
        joinDate: parseDateOnly(startDate),
        status: "active",
        lifecycleStatus: "active",
        notes: params.notes,
      },
    });

    await tx.membership.create({
      data: {
        id: membershipId,
        businessId: params.businessId,
        memberId,
        planId: plan.id,
        startDate: parseDateOnly(startDate),
        endDate: parseDateOnly(endDate),
        graceUntilDate: parseDateOnly(graceUntilDate),
        planFee,
        discount: params.discount,
        finalAmount,
        paidAmount,
        balanceAmount,
        status: "active",
        actionType: "initial",
        notes: params.notes,
      },
    });

    let initialPaymentId: string | null = null;
    if (paidAmount > 0) {
      initialPaymentId = crypto.randomUUID();
      await tx.memberPayment.create({
        data: {
          id: initialPaymentId,
          businessId: params.businessId,
          membershipId,
          memberId,
          amount: paidAmount,
          paymentMode: params.paymentMode,
          transactionRef: `${params.paymentMode.toUpperCase()}-${crypto.randomUUID().slice(0, 8)}`,
          status: balanceAmount === 0 ? "paid" : "partial",
          notes: "Initial payment upon registration",
        },
      });
    }

    await tx.activityLog.create({
      data: {
        id: crypto.randomUUID(),
        businessId: params.businessId,
        userName: params.actorName,
        entityType: "member",
        entityId: memberId,
        action: "New Member Registered",
        description: `Added ${params.fullName} (${memberCode}) on plan ${plan.name}`,
      },
    });

    const updatedCapacity = await resolveCapacityInsideTx(tx, params.businessId);
    return {
      ok: true as const,
      memberId,
      membershipId,
      initialPaymentId,
      paidAmount,
      capacity: updatedCapacity,
    };
  });

  if (!outcome.ok) return outcome;

  if (outcome.paidAmount > 0 && outcome.initialPaymentId) {
    await emitBusinessPaymentRecordedNotification({
      businessId: params.businessId,
      paymentId: outcome.initialPaymentId,
      memberId: outcome.memberId,
      memberName: params.fullName,
      amount: outcome.paidAmount,
      currency: params.business?.currency || "INR",
      paymentMode: params.paymentMode,
      dataSource: "manual",
    }).catch(() => undefined);
  }
  invalidateNotificationSyncCache("business_admin", params.businessId);

  return outcome;
}

export async function mysqlUpdateBusinessMember(params: {
  businessId: string;
  memberId: string;
  actorName: string;
  body: Record<string, unknown>;
  hasDobField: boolean;
  rawDob: string;
  hasPhotoField: boolean;
  sanitizedPhoto: string | null;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, statusCode: 503, error: "Database unavailable." };

  const ALLOWED_BLOOD_GROUPS = new Set(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]);
  const data: Prisma.MemberUpdateInput = {};
  const changedFields: string[] = [];
  const { body } = params;

  if (typeof body.full_name === "string" && body.full_name.trim()) {
    data.fullName = body.full_name.trim().slice(0, 120);
    changedFields.push("full name");
  }
  if (typeof body.phone === "string" && body.phone.trim()) {
    const cleanPhone = body.phone.trim().slice(0, 25);
    data.phone = cleanPhone;
    data.phoneDigits = digitsOnly(cleanPhone);
    changedFields.push("phone");
  }
  if (typeof body.email === "string") {
    const email = body.email.trim();
    if (email && (email.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
      return { ok: false as const, statusCode: 400, error: "Please enter a valid email address." };
    }
    data.email = email || null;
    changedFields.push("email");
  }
  if (params.hasPhotoField) {
    data.photoUrl = params.sanitizedPhoto;
    changedFields.push("photo url");
  }
  if (params.hasDobField) {
    data.dateOfBirth = params.rawDob.trim() ? parseDateOnly(params.rawDob.trim()) : null;
    changedFields.push("date of birth");
  }
  if (typeof body.blood_group === "string") {
    const bg = body.blood_group.trim();
    data.bloodGroup = bg && ALLOWED_BLOOD_GROUPS.has(bg) ? bg : null;
    changedFields.push("blood group");
  }
  if (body.gender === "male" || body.gender === "female" || body.gender === "other") {
    data.gender = body.gender;
    changedFields.push("gender");
  } else if (body.gender === "") {
    data.gender = null;
    changedFields.push("gender");
  }
  if (typeof body.address === "string") {
    data.address = body.address.trim().slice(0, 300) || null;
    changedFields.push("address");
  }
  if (typeof body.city === "string") {
    data.city = body.city.trim().slice(0, 100) || null;
    changedFields.push("city");
  }
  if (typeof body.emergency_contact_name === "string") {
    data.emergencyContactName = body.emergency_contact_name.trim().slice(0, 120) || null;
    changedFields.push("emergency contact name");
  }
  if (typeof body.emergency_contact_phone === "string") {
    data.emergencyContactPhone = body.emergency_contact_phone.trim().slice(0, 25) || null;
    changedFields.push("emergency contact phone");
  }
  if (
    typeof body.join_date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(body.join_date.trim())
  ) {
    data.joinDate = parseDateOnly(body.join_date.trim());
    changedFields.push("join date");
  }
  if (typeof body.notes === "string") {
    data.notes = body.notes.trim().slice(0, 2000) || null;
    changedFields.push("notes");
  }

  if (changedFields.length === 0) {
    return { ok: false as const, statusCode: 400, error: "No valid member updates were supplied." };
  }

  const updated = await prisma.$transaction(async (tx) => {
    const existing = await tx.member.findFirst({
      where: { id: params.memberId, businessId: params.businessId },
      select: { id: true },
    });
    if (!existing) return null;

    const row = await tx.member.update({
      where: { id: params.memberId },
      data,
    });

    await tx.activityLog.create({
      data: {
        id: crypto.randomUUID(),
        businessId: params.businessId,
        userName: params.actorName,
        entityType: "member",
        entityId: params.memberId,
        action: "Profile Updated",
        description: `Updated ${row.fullName}'s details (${changedFields.join(", ")})`,
      },
    });

    return row;
  });

  if (!updated) {
    return { ok: false as const, statusCode: 404, error: "Member not found or access denied." };
  }

  const today = getBusinessLocalDateString(new Date(), DEFAULT_BUSINESS_TIMEZONE);
  return {
    ok: true as const,
    member: serializeMysqlMember(updated, undefined, today, null),
  };
}

export async function mysqlArchiveBusinessMember(params: {
  businessId: string;
  memberId: string;
  actorName: string;
  capacityHint: { subscription_plan?: string | null; member_limit_override?: number | null };
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, statusCode: 503, error: "Database unavailable." };

  const count = await prisma.member.updateMany({
    where: { id: params.memberId, businessId: params.businessId },
    data: {
      lifecycleStatus: "archived",
      archivedAt: new Date(),
      archivedByName: params.actorName,
    },
  });
  if (count.count === 0) {
    return { ok: false as const, statusCode: 404, error: "Member not found or access denied." };
  }
  const capacity = await getSingleBusinessCapacitySummary(params.businessId, params.capacityHint);
  return { ok: true as const, mode: "database" as const, capacity };
}

export async function mysqlRestoreBusinessMember(params: {
  businessId: string;
  memberId: string;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, statusCode: 503, error: "Database unavailable." };

  return prisma.$transaction(async (tx) => {
    const existing = await tx.member.findFirst({
      where: { id: params.memberId, businessId: params.businessId },
      select: { id: true, lifecycleStatus: true },
    });
    if (!existing) {
      return { ok: false as const, statusCode: 404, error: "Member not found or access denied." };
    }

    if (existing.lifecycleStatus === "archived") {
      const capacityBefore = await resolveCapacityInsideTx(tx, params.businessId);
      const capCheck = checkCanAddMembers(capacityBefore, 1);
      if (!capCheck.allowed) {
        return {
          ok: false as const,
          statusCode: 403,
          error: capCheck.error.replace(
            "cannot add new members",
            "cannot restore archived members"
          ),
          code: "MEMBER_CAPACITY_REACHED",
          capacity: capacityBefore,
        };
      }
    }

    await tx.member.updateMany({
      where: { id: params.memberId, businessId: params.businessId },
      data: {
        lifecycleStatus: "active",
        archivedAt: null,
        archivedByName: null,
      },
    });

    const capacity = await resolveCapacityInsideTx(tx, params.businessId);
    return { ok: true as const, mode: "database" as const, capacity };
  });
}

// ---------------------------------------------------------------------------
// 3. MEMBER OPERATIONS (Follow-ups, Non-destructive Renewals, Isolated Payments)
// ---------------------------------------------------------------------------
export async function mysqlPerformMemberOperation(params: {
  businessId: string;
  memberId: string;
  actorUserId: string | null;
  actorName: string;
  business: Business | null | undefined;
  body: Record<string, unknown>;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, statusCode: 503, error: "Database unavailable." };

  const { businessId, memberId, actorName, body } = params;
  const operation = typeof body.operation === "string" ? body.operation : "";
  const PAYMENT_MODES = new Set(["cash", "upi", "manual", "other", "razorpay"]);

  const member = await prisma.member.findFirst({
    where: { id: memberId, businessId },
    select: { id: true, fullName: true, memberCode: true, status: true },
  });
  if (!member) {
    return { ok: false as const, statusCode: 404, error: "Member not found or access denied." };
  }

  if (operation === "add_followup") {
    const note = typeof body.note === "string" ? body.note.trim() : "";
    const rawFollowupDate = typeof body.followupDate === "string" ? body.followupDate.trim() : "";
    if (rawFollowupDate && !/^\d{4}-\d{2}-\d{2}$/.test(rawFollowupDate)) {
      return {
        ok: false as const,
        statusCode: 400,
        error: "Follow-up date must be a valid YYYY-MM-DD date.",
      };
    }
    if (!note || note.length > 2000) {
      return {
        ok: false as const,
        statusCode: 400,
        error: "Enter a follow-up note of up to 2,000 characters.",
      };
    }

    const followupId = crypto.randomUUID();
    await prisma.$transaction([
      prisma.memberFollowup.create({
        data: {
          id: followupId,
          businessId,
          memberId,
          note,
          followupDate: rawFollowupDate ? parseDateOnly(rawFollowupDate) : null,
          status: "pending",
          recordedByUserId: params.actorUserId || null,
          recordedByName: actorName,
        },
      }),
      prisma.activityLog.create({
        data: {
          id: crypto.randomUUID(),
          businessId,
          userName: actorName,
          entityType: "followup",
          entityId: followupId,
          action: "Follow-up Added",
          description: note,
        },
      }),
    ]);

    return { ok: true as const, statusCode: 201, mode: "database" as const, followupId };
  }

  if (operation === "toggle_followup") {
    const followupId = typeof body.followupId === "string" ? body.followupId : "";
    if (!followupId) {
      return { ok: false as const, statusCode: 400, error: "Follow-up ID is required." };
    }

    const result = await prisma.$transaction(async (tx) => {
      const followup = await tx.memberFollowup.findFirst({
        where: { id: followupId, memberId, businessId },
        select: { id: true, status: true, note: true },
      });
      if (!followup) return null;

      const nextStatus = followup.status === "completed" ? "pending" : "completed";
      await tx.memberFollowup.update({
        where: { id: followupId },
        data: { status: nextStatus },
      });
      await tx.activityLog.create({
        data: {
          id: crypto.randomUUID(),
          businessId,
          userName: actorName,
          entityType: "followup",
          entityId: followupId,
          action: nextStatus === "completed" ? "Follow-up Completed" : "Follow-up Reopened",
          description: followup.note,
        },
      });
      return nextStatus;
    });

    if (!result) {
      return { ok: false as const, statusCode: 404, error: "Follow-up not found or access denied." };
    }
    return { ok: true as const, statusCode: 200, mode: "database" as const };
  }

  const timezone = params.business?.timezone || DEFAULT_BUSINESS_TIMEZONE;
  const today = getBusinessLocalDateString(new Date(), timezone);

  if (operation === "renewal" || operation === "plan_change") {
    const planId = typeof body.planId === "string" ? body.planId : "";
    if (!planId) {
      return { ok: false as const, statusCode: 400, error: "Select a membership plan." };
    }

    const discount = Number(body.discount ?? 0);
    const paidInput = Number(body.paidAmount ?? 0);
    const paymentMode =
      typeof body.paymentMode === "string" && PAYMENT_MODES.has(body.paymentMode)
        ? body.paymentMode
        : "upi";
    if (
      !Number.isFinite(discount) ||
      discount < 0 ||
      !Number.isFinite(paidInput) ||
      paidInput < 0
    ) {
      return {
        ok: false as const,
        statusCode: 400,
        error: "Discount and payment amount must be valid non-negative numbers.",
      };
    }

    const manualStartDate = typeof body.startDate === "string" ? body.startDate.trim() : "";
    if (manualStartDate) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(manualStartDate)) {
        return {
          ok: false as const,
          statusCode: 400,
          error: "Renewal start date must use YYYY-MM-DD.",
        };
      }
      const parsed = new Date(`${manualStartDate}T00:00:00.000Z`);
      if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== manualStartDate) {
        return { ok: false as const, statusCode: 400, error: "Enter a valid renewal start date." };
      }
    }

    const graceDays = params.business?.grace_period_enabled
      ? normalizeGracePeriodDays(params.business.grace_period_days ?? DEFAULT_GRACE_PERIOD_DAYS)
      : 0;
    if (graceDays === null) {
      return { ok: false as const, statusCode: 500, error: "Grace Period duration is invalid." };
    }

    const outcome = await prisma.$transaction(async (tx) => {
      if (typeof tx.$queryRawUnsafe === "function") {
        await tx.$queryRawUnsafe(
          "SELECT id FROM members WHERE id = ? AND business_id = ? FOR UPDATE",
          memberId,
          businessId
        );
      }
      const activePause = await tx.membershipPause.findFirst({
        where: { businessId, memberId, status: "paused" },
        select: { id: true },
      });
      if (activePause) {
        return {
          ok: false as const,
          statusCode: 409,
          error: "Resume the paused membership before renewing or changing its plan.",
        };
      }

      const selectedPlan = await tx.membershipPlan.findFirst({
        where: { id: planId, businessId, isActive: true },
        select: { id: true, name: true, durationDays: true, price: true },
      });
      if (!selectedPlan) {
        return {
          ok: false as const,
          statusCode: 400,
          error: "Selected membership plan is unavailable.",
        };
      }

      const previousMembership = await tx.membership.findFirst({
        where: { memberId, businessId },
        orderBy: { createdAt: "desc" },
      });

      const extendFromPreviousExpiry = body.extendFromPreviousExpiry !== false;
      let startDate: string;
      if (manualStartDate) {
        startDate = manualStartDate;
      } else if (
        extendFromPreviousExpiry &&
        previousMembership &&
        toDateOnly(previousMembership.endDate) >= today
      ) {
        startDate = addCalendarDaysToIsoDate(toDateOnly(previousMembership.endDate), 1);
      } else {
        startDate = today;
      }

      const durationDays = Number(selectedPlan.durationDays);
      const planFee = Number(selectedPlan.price);
      const finalAmount = Math.max(0, planFee - discount);
      const paidAmount = Math.min(paidInput, finalAmount);
      const balanceAmount = Math.max(0, finalAmount - paidAmount);
      const endDate = addCalendarDaysToIsoDate(startDate, durationDays);
      const graceUntilDate = addCalendarDaysToIsoDate(endDate, graceDays);
      const nextStatus = startDate > today ? "upcoming" : "active";
      const notes =
        typeof body.notes === "string" ? body.notes.trim().slice(0, 2000) || null : null;

      const newMembershipId = crypto.randomUUID();
      await tx.membership.create({
        data: {
          id: newMembershipId,
          businessId,
          memberId,
          planId: selectedPlan.id,
          startDate: parseDateOnly(startDate),
          endDate: parseDateOnly(endDate),
          graceUntilDate: parseDateOnly(graceUntilDate),
          planFee,
          discount,
          finalAmount,
          paidAmount,
          balanceAmount,
          status: nextStatus,
          actionType: operation,
          notes,
        },
      });

      let paymentId: string | null = null;
      if (paidAmount > 0) {
        paymentId = crypto.randomUUID();
        await tx.memberPayment.create({
          data: {
            id: paymentId,
            businessId,
            membershipId: newMembershipId,
            memberId,
            amount: paidAmount,
            paymentMode,
            transactionRef: `${paymentMode.toUpperCase()}-${crypto.randomUUID().slice(0, 8)}`,
            status: balanceAmount === 0 ? "paid" : "partial",
            notes: notes || `${operation.replace("_", " ")} payment (${selectedPlan.name})`,
          },
        });
      }

      if (previousMembership) {
        await tx.membership.update({
          where: { id: previousMembership.id },
          data: { status: "renewed", renewedIntoId: newMembershipId },
        });
      }

      await tx.member.updateMany({
        where: { id: memberId, businessId },
        data: { status: nextStatus },
      });

      await tx.activityLog.create({
        data: {
          id: crypto.randomUUID(),
          businessId,
          userName: actorName,
          entityType: "renewal",
          entityId: newMembershipId,
          action: operation === "plan_change" ? "Plan Changed" : "Membership Renewed",
          description: `${member.fullName}: ${selectedPlan.name}, ${startDate} to ${endDate}${
            manualStartDate ? ` (manual start date override: ${manualStartDate})` : ""
          }`,
        },
      });

      return { ok: true as const, membershipId: newMembershipId, paymentId, paidAmount };
    });

    if (!outcome.ok) {
      return outcome;
    }

    if (outcome.paymentId && outcome.paidAmount > 0) {
      await emitBusinessPaymentRecordedNotification({
        businessId,
        paymentId: outcome.paymentId,
        memberId,
        memberName: member.fullName || "Member",
        amount: outcome.paidAmount,
        currency: params.business?.currency || "INR",
        paymentMode,
        dataSource: "manual",
      }).catch(() => undefined);
    }
    invalidateNotificationSyncCache("business_admin", businessId);

    return {
      ok: true as const,
      statusCode: 200,
      mode: "database" as const,
      membershipId: outcome.membershipId,
      paymentId: outcome.paymentId,
    };
  }

  if (operation === "record_payment") {
    const membershipId = typeof body.membershipId === "string" ? body.membershipId : "";
    const requestedAmount = Number(body.amount);
    const paymentMode =
      typeof body.paymentMode === "string" && PAYMENT_MODES.has(body.paymentMode)
        ? body.paymentMode
        : "upi";
    if (!membershipId || !Number.isFinite(requestedAmount) || requestedAmount <= 0) {
      return {
        ok: false as const,
        statusCode: 400,
        error: "Select a membership and enter a valid payment amount.",
      };
    }

    const outcome = await prisma.$transaction(async (tx) => {
      if (typeof tx.$queryRawUnsafe === "function") {
        await tx.$queryRawUnsafe(
          "SELECT id FROM memberships WHERE id = ? AND business_id = ? FOR UPDATE",
          membershipId,
          businessId
        );
      }

      const membership = await tx.membership.findFirst({
        where: { id: membershipId, memberId, businessId },
        select: { id: true, paidAmount: true, balanceAmount: true, finalAmount: true },
      });
      if (!membership) {
        return {
          ok: false as const,
          statusCode: 404,
          error: "Membership not found or access denied.",
        };
      }

      const currentBalance = Math.round(Number(membership.balanceAmount || 0) * 100) / 100;
      const safeRequestedAmount = Math.round(requestedAmount * 100) / 100;
      if (safeRequestedAmount > currentBalance) {
        return {
          ok: false as const,
          statusCode: 400,
          error: `Payment amount exceeds the selected charge outstanding balance of ${currentBalance}.`,
        };
      }

      const previousPaid = Math.round(Number(membership.paidAmount || 0) * 100) / 100;
      const nextPaid = Math.round((previousPaid + safeRequestedAmount) * 100) / 100;
      const nextBalance = Math.max(
        0,
        Math.round((Number(membership.finalAmount) - nextPaid) * 100) / 100
      );

      await tx.membership.update({
        where: { id: membershipId },
        data: { paidAmount: nextPaid, balanceAmount: nextBalance },
      });

      const paymentId = crypto.randomUUID();
      const createdPayment = await tx.memberPayment.create({
        data: {
          id: paymentId,
          businessId,
          membershipId,
          memberId,
          amount: safeRequestedAmount,
          paymentMode,
          transactionRef:
            (typeof body.transactionRef === "string" && body.transactionRef.trim().slice(0, 120)) ||
            `${paymentMode.toUpperCase()}-${crypto.randomUUID().slice(0, 8)}`,
          status: nextBalance === 0 ? "paid" : "partial",
          notes: typeof body.notes === "string" ? body.notes.trim().slice(0, 2000) || null : null,
        },
      });

      await tx.activityLog.create({
        data: {
          id: crypto.randomUUID(),
          businessId,
          userName: actorName,
          entityType: "payment",
          entityId: paymentId,
          action: `Collected ${requestedAmount}`,
          description: `Payment recorded for ${member.fullName} via ${paymentMode.toUpperCase()}`,
        },
      });

      return {
        ok: true as const,
        paymentId,
        payment: {
          id: createdPayment.id,
          business_id: createdPayment.businessId,
          membership_id: createdPayment.membershipId,
          member_id: createdPayment.memberId,
          amount: Number(createdPayment.amount),
          payment_mode: createdPayment.paymentMode,
          transaction_ref: createdPayment.transactionRef || undefined,
          status: createdPayment.status,
          data_source: createdPayment.dataSource,
          notes: createdPayment.notes || undefined,
          paid_at: createdPayment.paidAt.toISOString(),
        },
      };
    });

    if (!outcome.ok) return outcome;

    await emitBusinessPaymentRecordedNotification({
      businessId,
      paymentId: outcome.paymentId,
      memberId,
      memberName: member.fullName || "Member",
      amount: requestedAmount,
      currency: params.business?.currency || "INR",
      paymentMode,
      dataSource: "manual",
    }).catch(() => undefined);
    invalidateNotificationSyncCache("business_admin", businessId);

    return {
      ok: true as const,
      statusCode: 200,
      mode: "database" as const,
      paymentId: outcome.paymentId,
      payment: outcome.payment,
    };
  }

  return { ok: false as const, statusCode: 400, error: "Unsupported member operation." };
}

// ---------------------------------------------------------------------------
// 4. MEMBERSHIP PAUSE & RESUME (MySQL ACID Transactions replacing PG RPCs)
// ---------------------------------------------------------------------------
export async function mysqlStartMembershipPause(params: {
  businessId: string;
  memberId: string;
  membershipId: string;
  pauseStartDate: string;
  expectedResumeDate: string | null;
  reason: string | null;
  actorUserId: string | null;
  actorName: string;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, statusCode: 503, error: "Database unavailable." };

  try {
    const result = await prisma.$transaction(async (tx) => {
      const biz = await tx.business.findUnique({
        where: { id: params.businessId },
        select: { membershipPauseEnabled: true, membershipPauseSettings: true },
      });
      const settings = normalizeMembershipPauseSettings(biz?.membershipPauseSettings);
      if (!biz || biz.membershipPauseEnabled !== true || !settings?.enabled) {
        return {
          ok: false as const,
          statusCode: 409,
          error: "Membership pause is not enabled for this business.",
        };
      }

      const requestedDays = params.expectedResumeDate
        ? differenceInIsoDays(params.pauseStartDate, params.expectedResumeDate)
        : 0;
      if (
        params.expectedResumeDate &&
        (requestedDays < 1 || requestedDays > settings.max_days_per_pause)
      ) {
        return {
          ok: false as const,
          statusCode: 409,
          error: "Requested pause duration is outside the configured limit.",
        };
      }

      if (typeof tx.$queryRawUnsafe === "function") {
        await tx.$queryRawUnsafe(
          "SELECT id FROM memberships WHERE id = ? AND business_id = ? FOR UPDATE",
          params.membershipId,
          params.businessId
        );
      }

      const member = await tx.member.findFirst({
        where: { id: params.memberId, businessId: params.businessId },
        select: { id: true, fullName: true },
      });
      if (!member) {
        return { ok: false as const, statusCode: 409, error: "Member not found or access denied." };
      }

      const membership = await tx.membership.findFirst({
        where: {
          id: params.membershipId,
          memberId: params.memberId,
          businessId: params.businessId,
        },
      });
      if (
        !membership ||
        !["active", "expiring_soon"].includes(membership.status) ||
        membership.renewedIntoId !== null ||
        toDateOnly(membership.startDate) > params.pauseStartDate ||
        toDateOnly(membership.endDate) < params.pauseStartDate
      ) {
        return {
          ok: false as const,
          statusCode: 409,
          error: "Only a current, unexpired membership can be paused.",
        };
      }

      const existingPauses = await tx.membershipPause.findMany({
        where: {
          businessId: params.businessId,
          memberId: params.memberId,
          membershipId: params.membershipId,
        },
        select: { pausedDays: true, status: true },
      });
      if (existingPauses.some((p) => p.status === "paused")) {
        return {
          ok: false as const,
          statusCode: 409,
          error: "This membership already has an active pause.",
        };
      }
      const usedDays = existingPauses.reduce((acc, p) => acc + Number(p.pausedDays || 0), 0);
      if (
        existingPauses.length >= settings.max_pauses_per_membership ||
        usedDays + requestedDays > settings.max_total_days_per_membership
      ) {
        return {
          ok: false as const,
          statusCode: 409,
          error: "This membership has reached its configured pause limit.",
        };
      }

      const cleanReason = params.reason?.trim() || null;
      if (settings.reason_required && !cleanReason) {
        return {
          ok: false as const,
          statusCode: 409,
          error: "A reason is required to pause this membership.",
        };
      }

      const pauseId = crypto.randomUUID();
      const pause = await tx.membershipPause.create({
        data: {
          id: pauseId,
          businessId: params.businessId,
          memberId: params.memberId,
          membershipId: params.membershipId,
          activePauseMembershipId: params.membershipId,
          status: "paused",
          pauseStartDate: parseDateOnly(params.pauseStartDate),
          expectedResumeDate: params.expectedResumeDate
            ? parseDateOnly(params.expectedResumeDate)
            : null,
          originalEndDate: membership.endDate,
          originalGraceUntilDate: membership.graceUntilDate,
          reason: cleanReason,
          pausedByUserId: params.actorUserId || null,
          pausedByName: params.actorName.trim().slice(0, 120),
        },
      });

      await tx.membership.update({
        where: { id: params.membershipId },
        data: { status: "paused" },
      });
      await tx.member.update({
        where: { id: params.memberId },
        data: { status: "paused" },
      });

      await tx.activityLog.create({
        data: {
          id: crypto.randomUUID(),
          businessId: params.businessId,
          userName: params.actorName.trim().slice(0, 120),
          entityType: "membership",
          entityId: params.membershipId,
          action: "Membership Paused",
          description: `${member.fullName} paused from ${params.pauseStartDate}; expected to resume ${
            params.expectedResumeDate || "manual resume"
          }. ${cleanReason || ""}`.trim(),
        },
      });

      return { ok: true as const, pause };
    });

    return result;
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      return {
        ok: false as const,
        statusCode: 409,
        error: "This membership already has an active pause.",
      };
    }
    throw err;
  }
}

export async function mysqlResumeMembershipPause(params: {
  businessId: string;
  memberId: string;
  membershipId: string;
  resumeDate: string;
  actorUserId: string | null;
  actorName: string;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, statusCode: 503, error: "Database unavailable." };

  return prisma.$transaction(async (tx) => {
    const biz = await tx.business.findUnique({
      where: { id: params.businessId },
      select: { membershipPauseEnabled: true, membershipPauseSettings: true },
    });
    const settings = normalizeMembershipPauseSettings(biz?.membershipPauseSettings);
    if (!biz || biz.membershipPauseEnabled !== true || !settings?.enabled) {
      return {
        ok: false as const,
        statusCode: 409,
        error: "Membership pause is not enabled for this business.",
      };
    }

    if (typeof tx.$queryRawUnsafe === "function") {
      await tx.$queryRawUnsafe(
        "SELECT id FROM memberships WHERE id = ? AND business_id = ? FOR UPDATE",
        params.membershipId,
        params.businessId
      );
    }

    const activePause = await tx.membershipPause.findFirst({
      where: {
        businessId: params.businessId,
        memberId: params.memberId,
        membershipId: params.membershipId,
        status: "paused",
      },
    });
    if (!activePause) {
      return {
        ok: false as const,
        statusCode: 409,
        error: "No active pause was found for this membership.",
      };
    }

    const pauseStartStr = toDateOnly(activePause.pauseStartDate);
    if (params.resumeDate < pauseStartStr) {
      return {
        ok: false as const,
        statusCode: 409,
        error: "Resume date cannot be before the pause start date.",
      };
    }

    const membership = await tx.membership.findFirst({
      where: {
        id: params.membershipId,
        businessId: params.businessId,
        memberId: params.memberId,
      },
    });
    if (!membership || membership.status !== "paused") {
      return {
        ok: false as const,
        statusCode: 409,
        error: "Membership is not currently paused.",
      };
    }

    const member = await tx.member.findFirst({
      where: { id: params.memberId, businessId: params.businessId },
      select: { id: true, fullName: true },
    });
    if (!member) {
      return { ok: false as const, statusCode: 409, error: "Member not found or access denied." };
    }

    const actualDays = Math.max(0, differenceInIsoDays(pauseStartStr, params.resumeDate));
    if (actualDays > settings.max_days_per_pause) {
      return {
        ok: false as const,
        statusCode: 409,
        error: "Actual pause duration exceeds the configured limit.",
      };
    }

    const resumedHistory = await tx.membershipPause.findMany({
      where: {
        businessId: params.businessId,
        memberId: params.memberId,
        membershipId: params.membershipId,
        status: "resumed",
      },
      select: { pausedDays: true },
    });
    const usedDays = resumedHistory.reduce((acc, p) => acc + Number(p.pausedDays || 0), 0);
    if (
      resumedHistory.length >= settings.max_pauses_per_membership ||
      usedDays + actualDays > settings.max_total_days_per_membership
    ) {
      return {
        ok: false as const,
        statusCode: 409,
        error: "This membership has reached its configured pause limit.",
      };
    }

    let revisedEnd: string;
    let revisedGrace: string;
    try {
      revisedEnd = addIsoDateDays(toDateOnly(membership.endDate), actualDays);
      revisedGrace = addIsoDateDays(toDateOnly(membership.graceUntilDate), actualDays);
    } catch {
      return {
        ok: false as const,
        statusCode: 409,
        error: "Expiry adjustment exceeds the supported date range.",
      };
    }

    const revisedStatus =
      params.resumeDate <= revisedEnd
        ? "active"
        : params.resumeDate <= revisedGrace
          ? "grace_period"
          : "expired";

    await tx.membership.update({
      where: { id: params.membershipId },
      data: {
        endDate: parseDateOnly(revisedEnd),
        graceUntilDate: parseDateOnly(revisedGrace),
        status: revisedStatus,
      },
    });
    await tx.member.update({
      where: { id: params.memberId },
      data: { status: revisedStatus },
    });
    const updatedPause = await tx.membershipPause.update({
      where: { id: activePause.id },
      data: {
        status: "resumed",
        activePauseMembershipId: null,
        actualResumeDate: parseDateOnly(params.resumeDate),
        pausedDays: actualDays,
        adjustedEndDate: parseDateOnly(revisedEnd),
        adjustedGraceUntilDate: parseDateOnly(revisedGrace),
        resumedByUserId: params.actorUserId || null,
        resumedByName: params.actorName.trim().slice(0, 120),
        resumedAt: new Date(),
      },
    });

    await tx.activityLog.create({
      data: {
        id: crypto.randomUUID(),
        businessId: params.businessId,
        userName: params.actorName.trim().slice(0, 120),
        entityType: "membership",
        entityId: params.membershipId,
        action: "Membership Resumed",
        description: `${member.fullName} resumed on ${params.resumeDate} after ${actualDays} paused day(s). Expiry extended to ${revisedEnd}.`,
      },
    });

    return { ok: true as const, pause: updatedPause };
  });
}

// ---------------------------------------------------------------------------
// 5. MEMBERSHIP PLANS & MESSAGE TEMPLATES CRUD (Closes localStorage-only gap)
// ---------------------------------------------------------------------------
export async function mysqlListMembershipPlans(businessId: string): Promise<MembershipPlan[]> {
  const prisma = getPrismaClient();
  if (!prisma) return [];

  const rows = await prisma.membershipPlan.findMany({
    where: { businessId },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((p) => ({
    id: p.id,
    business_id: businessId,
    name: p.name,
    duration_days: Number(p.durationDays || 0),
    price: Number(p.price || 0),
    grace_period_days: Number(p.gracePeriodDays || 0),
    description: p.description || undefined,
    is_active: Boolean(p.isActive),
    created_at: p.createdAt.toISOString(),
  }));
}

export async function mysqlSaveMembershipPlan(params: {
  businessId: string;
  actorName: string;
  planId?: string;
  name?: string;
  durationDays?: number;
  price?: number;
  gracePeriodDays?: number;
  description?: string;
  isActive?: boolean;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, statusCode: 503, error: "Database unavailable." };

  const normalizedDescription =
    params.description !== undefined
      ? params.description.replace(/\r\n/g, "\n")
      : undefined;
  if (normalizedDescription !== undefined && normalizedDescription.length > 1000) {
    return {
      ok: false as const,
      statusCode: 400,
      error: "Plan description must be 1,000 characters or fewer.",
    };
  }
  const sanitizedDescription =
    normalizedDescription !== undefined
      ? normalizedDescription.trim().length > 0
        ? normalizedDescription.replace(/^\n+|\n+$/g, "")
        : null
      : undefined;

  return prisma.$transaction(async (tx) => {
    if (params.planId) {
      const existing = await tx.membershipPlan.findFirst({
        where: { id: params.planId, businessId: params.businessId },
      });
      if (!existing) {
        return { ok: false as const, statusCode: 404, error: "Membership plan not found." };
      }
      const next = await tx.membershipPlan.update({
        where: { id: existing.id },
        data: {
          ...(params.name !== undefined ? { name: params.name.trim() } : {}),
          ...(params.durationDays !== undefined ? { durationDays: params.durationDays } : {}),
          ...(params.price !== undefined ? { price: params.price } : {}),
          ...(params.gracePeriodDays !== undefined
            ? { gracePeriodDays: params.gracePeriodDays }
            : {}),
          ...(sanitizedDescription !== undefined ? { description: sanitizedDescription } : {}),
          ...(params.isActive !== undefined ? { isActive: params.isActive } : {}),
        },
      });
      await tx.activityLog.create({
        data: {
          id: crypto.randomUUID(),
          businessId: params.businessId,
          userName: params.actorName,
          entityType: "business",
          entityId: next.id,
          action: params.isActive === false ? "Membership Plan Archived" : "Membership Plan Updated",
          description: `Updated plan ${next.name} (₹${Number(next.price)} / ${next.durationDays}d)`,
        },
      });
      return {
        ok: true as const,
        plan: {
          id: next.id,
          business_id: params.businessId,
          name: next.name,
          duration_days: next.durationDays,
          price: Number(next.price),
          grace_period_days: next.gracePeriodDays,
          description: next.description || undefined,
          is_active: next.isActive,
          created_at: next.createdAt.toISOString(),
        } satisfies MembershipPlan,
      };
    }

    if (!params.name?.trim() || !params.durationDays || params.durationDays < 1 || !params.price || params.price <= 0) {
      return {
        ok: false as const,
        statusCode: 400,
        error: "Valid plan name, duration days, and positive price are required.",
      };
    }

    const created = await tx.membershipPlan.create({
      data: {
        id: crypto.randomUUID(),
        businessId: params.businessId,
        name: params.name.trim(),
        durationDays: params.durationDays,
        price: params.price,
        gracePeriodDays: params.gracePeriodDays ?? 3,
        description: sanitizedDescription ?? null,
        isActive: params.isActive !== false,
      },
    });
    await tx.activityLog.create({
      data: {
        id: crypto.randomUUID(),
        businessId: params.businessId,
        userName: params.actorName,
        entityType: "business",
        entityId: created.id,
        action: "Membership Plan Created",
        description: `Created plan ${created.name} (₹${Number(created.price)} / ${created.durationDays}d)`,
      },
    });

    return {
      ok: true as const,
      plan: {
        id: created.id,
        business_id: params.businessId,
        name: created.name,
        duration_days: created.durationDays,
        price: Number(created.price),
        grace_period_days: created.gracePeriodDays,
        description: created.description || undefined,
        is_active: created.isActive,
        created_at: created.createdAt.toISOString(),
      } satisfies MembershipPlan,
    };
  });
}

export async function mysqlListMessageTemplates(businessId: string): Promise<MessageTemplate[]> {
  return ensureDefaultMysqlTemplates(businessId);
}

export async function mysqlSaveMessageTemplate(params: {
  businessId: string;
  templateId?: string;
  templateKey?: string;
  title?: string;
  content: string;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false as const, statusCode: 503, error: "Database unavailable." };

  const existing = params.templateId
    ? await prisma.messageTemplate.findFirst({
        where: { id: params.templateId, businessId: params.businessId },
      })
    : params.templateKey
      ? await prisma.messageTemplate.findFirst({
          where: { templateKey: params.templateKey, businessId: params.businessId },
        })
      : null;

  if (existing) {
    const updated = await prisma.messageTemplate.update({
      where: { id: existing.id },
      data: {
        content: params.content,
        ...(params.title?.trim() ? { title: params.title.trim() } : {}),
      },
    });
    return {
      ok: true as const,
      template: serializeMysqlTemplate(updated),
    };
  }

  if (!params.templateKey?.trim() || !params.title?.trim()) {
    return { ok: false as const, statusCode: 404, error: "Message template not found." };
  }

  try {
    const created = await prisma.messageTemplate.create({
      data: {
        id: crypto.randomUUID(),
        businessId: params.businessId,
        templateKey: params.templateKey.trim(),
        title: params.title.trim(),
        content: params.content,
        isDefault: true,
      },
    });
    return {
      ok: true as const,
      template: serializeMysqlTemplate(created),
    };
  } catch (err) {
    if ((err as { code?: string })?.code === "P2002") {
      const conflict = await prisma.messageTemplate.findFirst({
        where: { templateKey: params.templateKey.trim(), businessId: params.businessId },
      });
      if (conflict) {
        const updated = await prisma.messageTemplate.update({
          where: { id: conflict.id },
          data: {
            content: params.content,
            ...(params.title?.trim() ? { title: params.title.trim() } : {}),
          },
        });
        return {
          ok: true as const,
          template: serializeMysqlTemplate(updated),
        };
      }
    }
    throw err;
  }
}

export async function mysqlGetMemberPhotoRecord(businessId: string, memberId: string) {
  const prisma = getPrismaClient();
  if (!prisma) return null;
  return prisma.member.findFirst({
    where: { id: memberId, businessId },
    select: { id: true, photoUrl: true, photoStoragePath: true },
  });
}

export async function mysqlSetMemberPhotoStoragePath(
  businessId: string,
  memberId: string,
  storagePath: string | null,
  clearPhotoUrl = false
) {
  const prisma = getPrismaClient();
  if (!prisma) return false;
  const res = await prisma.member.updateMany({
    where: { id: memberId, businessId },
    data: {
      photoStoragePath: storagePath,
      ...(clearPhotoUrl ? { photoUrl: null } : {}),
    },
  });
  return res.count > 0;
}

export function validateSafeMemberPhotoInput(value: unknown) {
  if (value !== null && typeof value !== "string") {
    return { ok: false as const, error: "Invalid photo URL format." };
  }
  return validateSafeImageUrl(value as string | null);
}
