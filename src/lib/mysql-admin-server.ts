import "server-only";

import crypto from "node:crypto";
import type { Prisma } from "@prisma/client";
import { getPrismaClient } from "@/lib/db";
import { hashPassword } from "@/lib/password-hash";
import { sanitizePublicWebsiteConfig, validatePublicUsername } from "@/lib/public-website";
import { validateSafeImageUrl } from "@/lib/security";
import {
  generateBusinessUsernameFromMobile,
  sanitizePublicEmail,
  usernameToAuthEmail,
  validateIndianMobile10,
} from "@/lib/auth-username";
import { normalizePlanMaxMembers, parsePositiveCapacityInt } from "@/lib/member-capacity";
import { getBusinessesCapacityMap } from "@/lib/member-capacity-server";
import {
  emitSuperAdminBusinessSuspendedNotification,
  emitSuperAdminNewBusinessNotification,
  emitSuperAdminSubscriptionPaymentNotification,
  invalidateNotificationSyncCache,
} from "@/lib/notifications-server";
import type { AdminBusinessRecord } from "@/lib/admin-server";
import type {
  ActivityLog,
  BusinessCategory,
  PlatformSettings,
  SaaSBillingCycle,
  SaaSPayment,
  SaaSPlan,
  SaaSSubscription,
} from "@/types";

const MYSQL_DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
  platform_name: "MemSubs",
  support_email: "support@memsubs.plansubs.com",
  support_phone: "+91 98000 00000",
  default_currency: "INR",
  default_timezone: "Asia/Kolkata",
  default_trial_days: 14,
  renewal_reminder_days: 15,
  renewal_alert_template:
    "Dear {business_name} Owner, your MemSubs SaaS subscription ({plan_name}) is valid until {expiry_date}. Please renew to maintain uninterrupted access. Thank you!",
  super_admin_name: "Platform Super Admin",
  super_admin_email: "admin@memsubs.plansubs.com",
  enforce_strong_passwords: true,
  session_timeout_days: 30,
};

function toDateOnly(value: Date | string | null | undefined): string {
  if (!value) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

function parseDateOnly(dateStr: string): Date {
  return new Date(`${dateStr}T00:00:00.000Z`);
}

function isUniqueConstraintError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === "P2002"
  );
}

function isRecordNotFoundError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === "P2025"
  );
}

function getCycleDurationDays(cycle: SaaSBillingCycle, customDays?: number): number {
  if (customDays && customDays > 0) return customDays;
  switch (cycle) {
    case "quarterly":
      return 90;
    case "half_yearly":
      return 180;
    case "annual":
      return 365;
    case "monthly":
    default:
      return 30;
  }
}

function buildSaasInvoiceNumber(): string {
  return `INV-${new Date().getFullYear()}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
}

// ---------------------------------------------------------------------------
// 1. LIST & GET BUSINESSES
// ---------------------------------------------------------------------------
export async function mysqlListAdminBusinesses(
  filterBusinessId?: string
): Promise<AdminBusinessRecord[]> {
  const prisma = getPrismaClient();
  if (!prisma) return [];

  const businesses = await prisma.business.findMany({
    where: filterBusinessId ? { id: filterBusinessId } : undefined,
    orderBy: filterBusinessId ? undefined : { createdAt: "desc" },
    take: filterBusinessId ? 1 : 500,
  });

  if (businesses.length === 0) return [];
  const ids = businesses.map((b) => b.id);

  const [adminUsers, attendanceAgg, capacityMap] = await Promise.all([
    prisma.user.findMany({
      where: { role: "business_admin", businessId: { in: ids } },
      select: {
        id: true,
        businessId: true,
        email: true,
        fullName: true,
        phone: true,
        username: true,
        lastLoginAt: true,
      },
    }),
    prisma.memberAttendance.groupBy({
      by: ["businessId"],
      where: { businessId: { in: ids } },
      _count: { _all: true },
      _max: { createdAt: true },
    }),
    getBusinessesCapacityMap(
      businesses.map((b) => ({
        id: b.id,
        subscription_plan: b.subscriptionPlan,
        member_limit_override: parsePositiveCapacityInt(b.memberLimitOverride),
      }))
    ),
  ]);

  const userByBiz = new Map(adminUsers.filter((u) => u.businessId).map((u) => [u.businessId!, u]));
  const usageByBiz = new Map(
    attendanceAgg.map((row) => [
      row.businessId,
      {
        count: Math.max(0, Number(row._count._all || 0)),
        lastAt: row._max.createdAt ? row._max.createdAt.toISOString() : null,
      },
    ])
  );

  return businesses.map((b) => {
    const prof = userByBiz.get(b.id);
    const usage = usageByBiz.get(b.id);
    const capacity = capacityMap.get(b.id);
    const accountStatus: "active" | "suspended" =
      b.accountStatus === "suspended" ? "suspended" : "active";

    return {
      id: b.id,
      business_code: b.businessCode || `WAI-${b.id.slice(0, 8).toUpperCase()}`,
      name: b.name,
      owner_name: b.ownerName || prof?.fullName || "",
      category: (b.category as BusinessCategory) || "other",
      phone: b.phone,
      email: sanitizePublicEmail(b.email || prof?.email || ""),
      address: b.address || "",
      logo_url: b.logoUrl || "",
      upi_id: b.upiId || "",
      upi_name: b.upiName || "",
      currency: b.currency || "INR",
      timezone: b.timezone || "Asia/Kolkata",
      account_status: accountStatus,
      account_lifecycle_status:
        b.accountLifecycleStatus === "archived"
          ? "archived"
          : accountStatus === "suspended"
            ? "suspended"
            : "active",
      deleted_at: b.deletedAt ? b.deletedAt.toISOString() : null,
      deleted_by: b.deletedBy ?? null,
      deletion_reason: b.deletionReason ?? null,
      previous_account_status:
        b.previousAccountStatus === "suspended" || b.previousAccountStatus === "active"
          ? b.previousAccountStatus
          : null,
      restored_at: b.restoredAt ? b.restoredAt.toISOString() : null,
      restored_by: b.restoredBy ?? null,
      status: (b.status as AdminBusinessRecord["status"]) || "active",
      subscription_plan: b.subscriptionPlan || "Starter",
      subscription_start_date: toDateOnly(b.subscriptionStartDate),
      subscription_end_date: toDateOnly(b.subscriptionEndDate),
      subscription_status:
        (b.subscriptionStatus as AdminBusinessRecord["subscription_status"]) || "active",
      attendance_enabled: b.attendanceEnabled !== false,
      qr_attendance_enabled: Boolean(b.qrAttendanceEnabled),
      manual_attendance_enabled: b.manualAttendanceEnabled !== false,
      membership_pause_enabled: b.membershipPauseEnabled === true,
      grace_period_enabled: b.gracePeriodEnabled === true,
      grace_period_enabled_at: b.gracePeriodEnabledAt ? b.gracePeriodEnabledAt.toISOString() : null,
      grace_period_days: Number(b.gracePeriodDays || 3),
      leads_management_enabled: b.leadsManagementEnabled !== false,
      public_enquiry_feature_enabled: b.publicEnquiryFeatureEnabled !== false,
      public_website_enabled: b.publicWebsiteEnabled === true,
      public_username: b.publicUsername ?? null,
      public_website_published: b.publicWebsitePublished === true,
      public_page_mode: b.publicPageMode === "full_website" ? "full_website" : "enquiry_only",
      public_enquiry_slug: b.publicEnquirySlug ?? null,
      attendance_qr_token: b.attendanceQrToken || "",
      attendance_latitude:
        b.attendanceLatitude !== null ? Number(b.attendanceLatitude) : null,
      attendance_longitude:
        b.attendanceLongitude !== null ? Number(b.attendanceLongitude) : null,
      attendance_records_count: usage?.count ?? 0,
      last_attendance_at: usage?.lastAt ?? null,
      member_count: capacity?.member_count ?? null,
      member_limit: capacity?.member_limit ?? null,
      member_limit_override: parsePositiveCapacityInt(b.memberLimitOverride),
      member_usage_percent: capacity?.usage_percent ?? null,
      member_capacity_remaining: capacity?.remaining ?? null,
      member_capacity_status: capacity?.status ?? "unavailable",
      member_capacity: capacity,
      created_at: b.createdAt.toISOString(),
      business_admin: {
        user_id: prof?.id,
        email: sanitizePublicEmail(b.email || prof?.email || ""),
        full_name: prof?.fullName || b.ownerName || "",
        phone: prof?.phone || b.phone || "",
        username: prof?.username || "",
        last_login_at: prof?.lastLoginAt ? prof.lastLoginAt.toISOString() : null,
      },
    };
  });
}

export async function mysqlGetAdminBusinessDetails(businessId: string) {
  const businesses = await mysqlListAdminBusinesses(businessId);
  const business = businesses[0] || null;
  if (!business) return null;

  const [subscriptions, payments, logs] = await Promise.all([
    mysqlListAdminSubscriptions(businessId),
    mysqlListAdminPayments(businessId),
    mysqlListAdminActivityLogs(businessId, 50),
  ]);

  return { business, subscriptions, payments, logs };
}

// ---------------------------------------------------------------------------
// 2. CREATE BUSINESS (Atomic Business + Business Admin User + Subscription)
// ---------------------------------------------------------------------------
export async function mysqlCreateAdminBusiness(params: {
  name: string;
  ownerName: string;
  category: BusinessCategory;
  phone: string;
  email?: string;
  address?: string;
  upiId?: string;
  upiName?: string;
  logoUrl?: string;
  plan: string;
  memberLimitOverride?: number | null;
  subscriptionStartDate: string;
  subscriptionEndDate: string;
  accountStatus: "active" | "suspended";
  password: string;
  attendanceEnabled?: boolean;
  qrAttendanceEnabled?: boolean;
  manualAttendanceEnabled?: boolean;
  membershipPauseEnabled?: boolean;
  gracePeriodEnabled?: boolean;
  leadsManagementEnabled?: boolean;
  actorName: string;
}): Promise<
  | { ok: true; business: AdminBusinessRecord }
  | { ok: false; statusCode: number; error: string }
> {
  const prisma = getPrismaClient();
  if (!prisma) {
    return { ok: false, statusCode: 503, error: "Platform database service is unavailable." };
  }

  const name = params.name.trim();
  const ownerName = params.ownerName.trim();
  const mobileValidation = validateIndianMobile10(params.phone || "");
  const email = (params.email || "").trim().toLowerCase();
  const address = (params.address || "").trim();
  const password = params.password;

  if (!name || !ownerName) {
    return {
      ok: false,
      statusCode: 400,
      error: "Business name, owner name, and registered mobile number are required.",
    };
  }
  if (!mobileValidation.ok) {
    return { ok: false, statusCode: 400, error: mobileValidation.error };
  }
  const phone = mobileValidation.digits;
  const username = generateBusinessUsernameFromMobile(phone);
  if (!username) {
    return {
      ok: false,
      statusCode: 400,
      error: "Could not generate a valid username from the registered mobile number.",
    };
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return {
      ok: false,
      statusCode: 400,
      error: "Please enter a valid contact email or leave it blank.",
    };
  }
  if (password.length < 8) {
    return {
      ok: false,
      statusCode: 400,
      error: "Initial password must be at least 8 characters.",
    };
  }
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(params.subscriptionStartDate) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(params.subscriptionEndDate) ||
    params.subscriptionEndDate < params.subscriptionStartDate
  ) {
    return {
      ok: false,
      statusCode: 400,
      error: "Enter valid subscription start and expiry dates.",
    };
  }

  const logoCheck = validateSafeImageUrl(params.logoUrl);
  if (!logoCheck.ok) {
    return { ok: false, statusCode: 400, error: logoCheck.error };
  }

  const existingUser = await prisma.user.findFirst({
    where: { username: { in: [username, username.toLowerCase()] } },
    select: { id: true },
  });
  if (existingUser) {
    return {
      ok: false,
      statusCode: 409,
      error: `A business admin account with username "${username}" already exists for this mobile number. Duplicate accounts are not allowed.`,
    };
  }

  const businessId = crypto.randomUUID();
  const userId = crypto.randomUUID();
  const businessCode = `WAI-${crypto.randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase()}`;
  const qrToken = `qr_${crypto.randomBytes(16).toString("hex")}`;
  const today = new Date().toISOString().slice(0, 10);
  const subStatus: AdminBusinessRecord["subscription_status"] =
    params.subscriptionEndDate < today ? "expired" : "active";
  const authEmail = usernameToAuthEmail(username);
  const passwordHash = await hashPassword(password);
  const memberLimitOverride = parsePositiveCapacityInt(params.memberLimitOverride);

  try {
    await prisma.$transaction(async (tx) => {
      await tx.business.create({
        data: {
          id: businessId,
          businessCode,
          name,
          ownerName,
          category: params.category,
          phone,
          email: email || null,
          address: address || null,
          logoUrl: logoCheck.value,
          upiId: (params.upiId || "").trim(),
          upiName: (params.upiName || "").trim(),
          status: params.accountStatus,
          accountStatus: params.accountStatus,
          accountLifecycleStatus:
            params.accountStatus === "suspended" ? "suspended" : "active",
          subscriptionPlan: params.plan,
          memberLimitOverride,
          subscriptionStartDate: parseDateOnly(params.subscriptionStartDate),
          subscriptionEndDate: parseDateOnly(params.subscriptionEndDate),
          subscriptionStatus: subStatus,
          attendanceEnabled: params.attendanceEnabled !== false,
          qrAttendanceEnabled: Boolean(params.qrAttendanceEnabled),
          manualAttendanceEnabled: params.manualAttendanceEnabled !== false,
          membershipPauseEnabled: params.membershipPauseEnabled === true,
          gracePeriodEnabled: params.gracePeriodEnabled === true,
          leadsManagementEnabled: params.leadsManagementEnabled === true,
          gracePeriodEnabledAt: null,
          gracePeriodDays: 3,
          attendanceQrToken: qrToken,
          currency: "INR",
        },
      });

      await tx.user.create({
        data: {
          id: userId,
          username,
          email: authEmail,
          passwordHash,
          fullName: ownerName,
          phone,
          role: "business_admin",
          businessId,
          activeAdminBizId: businessId,
        },
      });

      const plans = await tx.saasPlan.findMany({
        select: { id: true, name: true, price: true },
      });
      const planKey = params.plan.trim().toLowerCase();
      const matchedPlan = plans.find((p) => p.name.trim().toLowerCase() === planKey);

      if (matchedPlan) {
        await tx.saasSubscription.create({
          data: {
            id: crypto.randomUUID(),
            businessId,
            saasPlanId: matchedPlan.id,
            planName: matchedPlan.name,
            startDate: parseDateOnly(params.subscriptionStartDate),
            currentPeriodEnd: parseDateOnly(params.subscriptionEndDate),
            billingAmount: matchedPlan.price,
            status: subStatus,
            actionType: "initial",
          },
        });
      }

      await tx.activityLog.create({
        data: {
          id: crypto.randomUUID(),
          businessId,
          userName: params.actorName,
          entityType: "business",
          entityId: businessId,
          action: "Business Onboarded",
          description: `Onboarded ${name} (${businessCode}) with username ${username} on ${params.plan}`,
        },
      });
    });
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      return {
        ok: false,
        statusCode: 409,
        error: `A business admin account with username "${username}" already exists for this mobile number. Duplicate accounts are not allowed.`,
      };
    }
    return {
      ok: false,
      statusCode: 500,
      error: "Failed to onboard business record in MySQL.",
    };
  }

  const details = await mysqlGetAdminBusinessDetails(businessId);
  if (!details) {
    return { ok: false, statusCode: 500, error: "Business was created but could not be loaded." };
  }

  await emitSuperAdminNewBusinessNotification({
    businessId,
    businessName: name,
    planName: details.business.subscription_plan || params.plan,
  }).catch(() => undefined);

  return { ok: true, business: details.business };
}

// ---------------------------------------------------------------------------
// 3. UPDATE BUSINESS (Details, Owner Sync, Feature Flags & Session Revocation)
// ---------------------------------------------------------------------------
export async function mysqlUpdateAdminBusiness(params: {
  businessId: string;
  actorName: string;
  updates: {
    name?: string;
    ownerName?: string;
    category?: BusinessCategory;
    phone?: string;
    email?: string;
    address?: string;
    upiId?: string;
    upiName?: string;
    logoUrl?: string;
    accountStatus?: "active" | "suspended";
    plan?: string;
    memberLimitOverride?: number | null;
    subscriptionStartDate?: string;
    subscriptionEndDate?: string;
    attendanceEnabled?: boolean;
    qrAttendanceEnabled?: boolean;
    manualAttendanceEnabled?: boolean;
    membershipPauseEnabled?: boolean;
    gracePeriodEnabled?: boolean;
    leadsManagementEnabled?: boolean;
    publicEnquiryFeatureEnabled?: boolean;
    publicWebsiteEnabled?: boolean;
    publicUsername?: string | null;
    regenerateQrToken?: boolean;
  };
}): Promise<
  | { ok: true; business: AdminBusinessRecord }
  | { ok: false; statusCode: number; error: string }
> {
  const prisma = getPrismaClient();
  if (!prisma) {
    return { ok: false, statusCode: 503, error: "Platform database service is unavailable." };
  }

  const { businessId, actorName, updates } = params;
  const data: Prisma.BusinessUpdateInput = {};
  const changedLabels: string[] = [];

  if (typeof updates.name === "string" && updates.name.trim()) {
    data.name = updates.name.trim().slice(0, 140);
    changedLabels.push("business name");
  }
  if (typeof updates.ownerName === "string" && updates.ownerName.trim()) {
    data.ownerName = updates.ownerName.trim().slice(0, 120);
    changedLabels.push("owner name");
  }
  if (updates.category) {
    data.category = updates.category;
    changedLabels.push("category");
  }
  if (typeof updates.phone === "string" && updates.phone.trim()) {
    data.phone = updates.phone.trim().slice(0, 32);
    changedLabels.push("phone");
  }
  if (typeof updates.email === "string") {
    const cleanEmail = updates.email.trim().toLowerCase();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { ok: false, statusCode: 400, error: "Invalid contact email address." };
    }
    data.email = cleanEmail || null;
    changedLabels.push("email");
  }
  if (typeof updates.address === "string") {
    data.address = updates.address.trim().slice(0, 500);
    changedLabels.push("address");
  }
  if (typeof updates.upiId === "string") {
    data.upiId = updates.upiId.trim().slice(0, 120);
    changedLabels.push("UPI ID");
  }
  if (typeof updates.upiName === "string") {
    data.upiName = updates.upiName.trim().slice(0, 120);
    changedLabels.push("UPI display name");
  }
  if (typeof updates.logoUrl === "string") {
    const logoCheck = validateSafeImageUrl(updates.logoUrl);
    if (!logoCheck.ok) {
      return { ok: false, statusCode: 400, error: logoCheck.error };
    }
    data.logoUrl = logoCheck.value;
    changedLabels.push("business logo");
  }
  if (updates.accountStatus === "active" || updates.accountStatus === "suspended") {
    data.accountStatus = updates.accountStatus;
    data.status = updates.accountStatus;
    changedLabels.push(`account status (${updates.accountStatus})`);
  }
  if (typeof updates.plan === "string" && updates.plan.trim()) {
    data.subscriptionPlan = updates.plan.trim();
    changedLabels.push(`plan (${updates.plan.trim()})`);
  }
  if (updates.memberLimitOverride !== undefined) {
    const parsedOverride =
      updates.memberLimitOverride === null
        ? null
        : parsePositiveCapacityInt(updates.memberLimitOverride);
    if (updates.memberLimitOverride !== null && parsedOverride === null) {
      return {
        ok: false,
        statusCode: 400,
        error: "Member capacity override must be a positive whole number or left blank.",
      };
    }
    data.memberLimitOverride = parsedOverride;
    changedLabels.push(
      parsedOverride === null
        ? "cleared individual capacity override"
        : `capacity override (${parsedOverride})`
    );
  }
  if (
    typeof updates.subscriptionStartDate === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(updates.subscriptionStartDate)
  ) {
    data.subscriptionStartDate = parseDateOnly(updates.subscriptionStartDate);
    changedLabels.push("subscription start date");
  }
  if (
    typeof updates.subscriptionEndDate === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(updates.subscriptionEndDate)
  ) {
    data.subscriptionEndDate = parseDateOnly(updates.subscriptionEndDate);
    data.subscriptionStatus =
      updates.subscriptionEndDate < new Date().toISOString().slice(0, 10)
        ? "expired"
        : "active";
    changedLabels.push("subscription expiry date");
  }
  if (typeof updates.attendanceEnabled === "boolean") {
    data.attendanceEnabled = updates.attendanceEnabled;
    changedLabels.push(`attendance (${updates.attendanceEnabled ? "enabled" : "disabled"})`);
  }
  if (typeof updates.qrAttendanceEnabled === "boolean") {
    data.qrAttendanceEnabled = updates.qrAttendanceEnabled;
    changedLabels.push(`QR attendance (${updates.qrAttendanceEnabled ? "enabled" : "disabled"})`);
  }
  if (typeof updates.manualAttendanceEnabled === "boolean") {
    data.manualAttendanceEnabled = updates.manualAttendanceEnabled;
    changedLabels.push(
      `manual attendance (${updates.manualAttendanceEnabled ? "enabled" : "disabled"})`
    );
  }
  if (typeof updates.membershipPauseEnabled === "boolean") {
    data.membershipPauseEnabled = updates.membershipPauseEnabled;
    changedLabels.push(
      `membership pause availability (${updates.membershipPauseEnabled ? "enabled" : "disabled"})`
    );
  }
  if (typeof updates.gracePeriodEnabled === "boolean") {
    data.gracePeriodEnabled = updates.gracePeriodEnabled;
    changedLabels.push(
      `grace period availability (${updates.gracePeriodEnabled ? "enabled" : "disabled"})`
    );
  }
  if (typeof updates.leadsManagementEnabled === "boolean") {
    data.leadsManagementEnabled = updates.leadsManagementEnabled;
    changedLabels.push(
      `Leads Management (${updates.leadsManagementEnabled ? "enabled" : "disabled"})`
    );
  }
  if (typeof updates.publicEnquiryFeatureEnabled === "boolean") {
    data.publicEnquiryFeatureEnabled = updates.publicEnquiryFeatureEnabled;
    changedLabels.push(
      `Public Enquiry Form (${updates.publicEnquiryFeatureEnabled ? "enabled" : "disabled"})`
    );
  }
  let validatedPublicUsername: string | null | undefined = undefined;
  if (updates.publicUsername !== undefined) {
    if (updates.publicUsername === null || updates.publicUsername.trim() === "") {
      validatedPublicUsername = null;
      data.publicUsername = null;
      changedLabels.push("cleared public username");
    } else {
      const check = validatePublicUsername(updates.publicUsername);
      if (!check.valid) {
        return { ok: false, statusCode: 400, error: check.error || "Invalid username." };
      }
      validatedPublicUsername = check.username;
      data.publicUsername = check.username;
      changedLabels.push(`public username (${check.username})`);
    }
  }
  if (typeof updates.publicWebsiteEnabled === "boolean") {
    data.publicWebsiteEnabled = updates.publicWebsiteEnabled;
    changedLabels.push(
      `Public Website (${updates.publicWebsiteEnabled ? "enabled" : "disabled"})`
    );
  }
  if (updates.regenerateQrToken) {
    data.attendanceQrToken = `qr_${crypto.randomBytes(16).toString("hex")}`;
    changedLabels.push("regenerated attendance QR token");
  }

  if (Object.keys(data).length === 0) {
    return { ok: false, statusCode: 400, error: "No valid changes supplied." };
  }

  let outcome:
    | { found: false }
    | {
        found: true;
        error?: string;
        statusCode?: number;
        businessName: string;
        previousAccountStatus: string;
      };

  try {
    outcome = await prisma.$transaction(async (tx) => {
      const current = await tx.business.findUnique({
        where: { id: businessId },
        select: {
          id: true,
          name: true,
          gracePeriodEnabled: true,
          accountStatus: true,
          accountLifecycleStatus: true,
          publicUsername: true,
          publicWebsiteConfig: true,
        },
      });
      if (!current) {
        return { found: false as const };
      }

      if (validatedPublicUsername) {
        const conflict = await tx.business.findFirst({
          where: { publicUsername: validatedPublicUsername, id: { not: businessId } },
          select: { id: true, name: true },
        });
        if (conflict) {
          return {
            found: true as const,
            statusCode: 409,
            error: `Username "${validatedPublicUsername}" is already assigned to ${conflict.name}.`,
            businessName: current.name,
            previousAccountStatus: current.accountStatus,
          };
        }
        // Preserve previous username as an alias for THIS business only
        if (
          current.publicUsername &&
          current.publicUsername.toLowerCase() !== validatedPublicUsername
        ) {
          const existingCfg = sanitizePublicWebsiteConfig(current.publicWebsiteConfig);
          const prevList = Array.from(
            new Set([
              ...(existingCfg.previous_usernames || []),
              current.publicUsername.toLowerCase(),
            ])
          ).filter((u) => u !== validatedPublicUsername);
          data.publicWebsiteConfig = {
            ...existingCfg,
            previous_usernames: prevList,
          } as unknown as Prisma.InputJsonValue;
        }
      }

      const effectiveUsername =
        validatedPublicUsername !== undefined ? validatedPublicUsername : current.publicUsername;
      if (updates.publicWebsiteEnabled === true && !effectiveUsername) {
        return {
          found: true as const,
          statusCode: 400,
          error: "Assign a unique public username before enabling the Public Website feature.",
          businessName: current.name,
          previousAccountStatus: current.accountStatus,
        };
      }

      if (
      typeof updates.gracePeriodEnabled === "boolean" &&
      current.gracePeriodEnabled !== updates.gracePeriodEnabled
    ) {
      data.gracePeriodEnabledAt = updates.gracePeriodEnabled ? new Date() : null;
    }

    if (
      (updates.accountStatus === "active" || updates.accountStatus === "suspended") &&
      current.accountLifecycleStatus !== "archived"
    ) {
      data.accountLifecycleStatus = updates.accountStatus;
    }

    const updated = await tx.business.update({
      where: { id: businessId },
      data,
      select: { id: true, name: true },
    });

    if (updates.ownerName || updates.phone) {
      await tx.user.updateMany({
        where: { businessId, role: "business_admin" },
        data: {
          ...(updates.ownerName ? { fullName: updates.ownerName.trim().slice(0, 120) } : {}),
          ...(updates.phone ? { phone: updates.phone.trim().slice(0, 32) } : {}),
        },
      });
    }

    if (updates.accountStatus === "suspended") {
      await tx.session.updateMany({
        where: {
          revokedAt: null,
          user: { businessId, role: "business_admin" },
        },
        data: { revokedAt: new Date() },
      });
    }

    await tx.activityLog.create({
      data: {
        id: crypto.randomUUID(),
        businessId,
        userName: actorName,
        entityType: "business",
        entityId: businessId,
        action: "Business Updated",
        description: `Updated ${updated.name}: ${changedLabels.join(", ")}`,
      },
    });

      return {
        found: true as const,
        previousAccountStatus: current.accountStatus,
        businessName: updated.name,
      };
    });
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      return {
        ok: false,
        statusCode: 409,
        error: "That public username is already assigned to another business. Please choose a different username.",
      };
    }
    return { ok: false, statusCode: 500, error: "Could not update business details." };
  }

  if (!outcome.found) {
    return { ok: false, statusCode: 404, error: "Business not found." };
  }
  if (outcome.error) {
    return { ok: false, statusCode: outcome.statusCode ?? 400, error: outcome.error };
  }

  const details = await mysqlGetAdminBusinessDetails(businessId);
  if (!details) {
    return { ok: false, statusCode: 500, error: "Business was updated but could not be reloaded." };
  }

  if (updates.accountStatus === "suspended" && outcome.previousAccountStatus !== "suspended") {
    await emitSuperAdminBusinessSuspendedNotification({
      businessId,
      businessName: details.business.name,
    }).catch(() => undefined);
  } else {
    invalidateNotificationSyncCache("super_admin", null);
  }

  return { ok: true, business: details.business };
}

// ---------------------------------------------------------------------------
// 4. ARCHIVE / RESTORE BUSINESS & RESET PASSWORD
// ---------------------------------------------------------------------------
export async function mysqlArchiveAdminBusiness(params: {
  businessId: string;
  actorName: string;
  actorUserId?: string | null;
  reason: string;
}): Promise<
  | { ok: true; business: AdminBusinessRecord }
  | { ok: false; statusCode: number; error: string }
> {
  const prisma = getPrismaClient();
  if (!prisma) {
    return { ok: false, statusCode: 503, error: "Platform database service is unavailable." };
  }

  const reason = params.reason.trim().slice(0, 1000);
  if (!reason) {
    return { ok: false, statusCode: 400, error: "A deletion reason is required." };
  }

  const outcome = await prisma.$transaction(async (tx) => {
    const business = await tx.business.findUnique({ where: { id: params.businessId } });
    if (!business) {
      return { status: 404 as const, error: "Business not found." };
    }
    if (business.accountLifecycleStatus === "archived") {
      return { status: 409 as const, error: "This business is already archived." };
    }

    const now = new Date();
    const featureSnapshot = {
      attendance_enabled: business.attendanceEnabled,
      qr_attendance_enabled: business.qrAttendanceEnabled,
      manual_attendance_enabled: business.manualAttendanceEnabled,
      membership_pause_enabled: business.membershipPauseEnabled,
      grace_period_enabled: business.gracePeriodEnabled,
      leads_management_enabled: business.leadsManagementEnabled,
    };

    await tx.business.update({
      where: { id: params.businessId },
      data: {
        accountLifecycleStatus: "archived",
        deletedAt: now,
        deletedBy: params.actorName,
        deletionReason: reason,
        previousAccountStatus: business.accountStatus,
        previousSubscriptionStatus: business.subscriptionStatus,
        previousFeatureConfig: featureSnapshot as Prisma.InputJsonValue,
      },
    });

    await tx.session.updateMany({
      where: {
        revokedAt: null,
        user: { businessId: params.businessId, role: "business_admin" },
      },
      data: { revokedAt: now },
    });

    await tx.platformBusinessLifecycleAudit.create({
      data: {
        id: crypto.randomUUID(),
        businessId: params.businessId,
        businessName: business.name,
        action: "soft_delete",
        reason,
        actorUserId: params.actorUserId || null,
        actorName: params.actorName,
        permissionUsed: "business.archive",
        validationResult: { lifecycle_status: "archived" },
        retainedRecordSummary: { preserved: true },
      },
    });

    return { status: 200 as const };
  });

  if (outcome.status !== 200) {
    return { ok: false, statusCode: outcome.status, error: outcome.error };
  }

  const details = await mysqlGetAdminBusinessDetails(params.businessId);
  if (!details) {
    return { ok: false, statusCode: 500, error: "Business was archived but could not be reloaded." };
  }
  return { ok: true, business: details.business };
}

export async function mysqlRestoreAdminBusiness(params: {
  businessId: string;
  actorName: string;
  actorUserId?: string | null;
}): Promise<
  | { ok: true; business: AdminBusinessRecord }
  | { ok: false; statusCode: number; error: string }
> {
  const prisma = getPrismaClient();
  if (!prisma) {
    return { ok: false, statusCode: 503, error: "Platform database service is unavailable." };
  }

  const outcome = await prisma.$transaction(async (tx) => {
    const business = await tx.business.findUnique({ where: { id: params.businessId } });
    if (!business) {
      return { status: 404 as const, error: "Business not found." };
    }
    if (business.accountLifecycleStatus !== "archived") {
      return { status: 409 as const, error: "Only archived businesses can be restored." };
    }

    const previous = business.previousAccountStatus === "suspended" ? "suspended" : "active";
    await tx.business.update({
      where: { id: params.businessId },
      data: {
        accountLifecycleStatus: previous,
        accountStatus: previous,
        status: previous,
        restoredAt: new Date(),
        restoredBy: params.actorName,
      },
    });

    await tx.platformBusinessLifecycleAudit.create({
      data: {
        id: crypto.randomUUID(),
        businessId: params.businessId,
        businessName: business.name,
        action: "restore",
        reason: "Business restored by authorized Super Admin.",
        actorUserId: params.actorUserId || null,
        actorName: params.actorName,
        permissionUsed: "business.restore",
        validationResult: { restored_to: previous },
      },
    });

    return { status: 200 as const };
  });

  if (outcome.status !== 200) {
    return { ok: false, statusCode: outcome.status, error: outcome.error };
  }

  const details = await mysqlGetAdminBusinessDetails(params.businessId);
  if (!details) {
    return { ok: false, statusCode: 500, error: "Business was restored but could not be reloaded." };
  }
  return { ok: true, business: details.business };
}

export async function mysqlResetAdminBusinessPassword(params: {
  businessId: string;
  password: string;
  actorName: string;
}): Promise<{ ok: true; message: string } | { ok: false; statusCode: number; error: string }> {
  const prisma = getPrismaClient();
  if (!prisma) {
    return { ok: false, statusCode: 503, error: "Platform database service is unavailable." };
  }

  if (params.password.length < 8) {
    return { ok: false, statusCode: 400, error: "New password must be at least 8 characters." };
  }

  const passwordHash = await hashPassword(params.password);
  const outcome = await prisma.$transaction(async (tx) => {
    const adminUser = await tx.user.findFirst({
      where: { businessId: params.businessId, role: "business_admin" },
      select: { id: true, username: true },
    });
    if (!adminUser) {
      return { found: false as const };
    }

    const now = new Date();
    await tx.user.update({
      where: { id: adminUser.id },
      data: { passwordHash },
    });
    await tx.session.updateMany({
      where: { userId: adminUser.id, revokedAt: null },
      data: { revokedAt: now },
    });
    await tx.activityLog.create({
      data: {
        id: crypto.randomUUID(),
        businessId: params.businessId,
        userName: params.actorName,
        entityType: "business",
        entityId: params.businessId,
        action: "Password Reset",
        description: `Super Admin reset login password for username "${adminUser.username}"`,
      },
    });

    return { found: true as const, username: adminUser.username };
  });

  if (!outcome.found) {
    return { ok: false, statusCode: 404, error: "Business Admin account not found." };
  }

  return {
    ok: true,
    message: `Password updated for username "${outcome.username}". Share it securely with the business owner.`,
  };
}

// ---------------------------------------------------------------------------
// 5. SAAS PAYMENTS (Strictly isolated from member_payments)
// ---------------------------------------------------------------------------
export async function mysqlListAdminPayments(businessId?: string): Promise<SaaSPayment[]> {
  const prisma = getPrismaClient();
  if (!prisma) return [];

  const rows = await prisma.saasPayment.findMany({
    where: businessId ? { businessId } : undefined,
    include: { business: { select: { name: true } } },
    orderBy: { paidAt: "desc" },
    take: 500,
  });

  return rows.map((row) => ({
    id: row.id,
    subscription_id: row.subscriptionId,
    business_id: row.businessId,
    business_name: row.business?.name || "Business",
    plan_name: row.planName || undefined,
    amount: Number(row.amount || 0),
    payment_method: row.paymentMethod as SaaSPayment["payment_method"],
    reference_no: row.referenceNo || "",
    invoice_number: row.invoiceNumber || "",
    status: (row.status as SaaSPayment["status"]) || "completed",
    notes: row.notes || undefined,
    paid_at: row.paidAt.toISOString(),
  }));
}

export async function mysqlRecordAdminPayment(params: {
  businessId: string;
  amount: number;
  paymentMethod: SaaSPayment["payment_method"];
  referenceNo?: string;
  status?: SaaSPayment["status"];
  paidAt?: string;
  notes?: string;
  extendDays?: number;
  actorName: string;
}): Promise<{ ok: true; payment: SaaSPayment } | { ok: false; statusCode: number; error: string }> {
  const prisma = getPrismaClient();
  if (!prisma) {
    return { ok: false, statusCode: 503, error: "Platform database service is unavailable." };
  }

  if (!params.businessId || params.amount <= 0) {
    return { ok: false, statusCode: 400, error: "Select a valid business and positive amount." };
  }

  const status: SaaSPayment["status"] = params.status || "completed";
  const invoiceNumber = buildSaasInvoiceNumber();
  const referenceNo = params.referenceNo?.trim() || `SAAS-${Date.now().toString().slice(-6)}`;
  const paidAtDate = params.paidAt ? new Date(params.paidAt) : new Date();

  const result = await prisma.$transaction(async (tx) => {
    const biz = await tx.business.findUnique({
      where: { id: params.businessId },
      select: {
        id: true,
        name: true,
        subscriptionPlan: true,
        subscriptionEndDate: true,
        accountLifecycleStatus: true,
      },
    });
    if (!biz) {
      return { ok: false as const, statusCode: 404, error: "Business not found." };
    }

    let sub = await tx.saasSubscription.findFirst({
      where: { businessId: biz.id },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });

    if (!sub) {
      const plans = await tx.saasPlan.findMany({ select: { id: true, name: true } });
      const planRow =
        plans.find(
          (p) => p.name.trim().toLowerCase() === (biz.subscriptionPlan || "").trim().toLowerCase()
        ) ?? plans[0];
      if (!planRow) {
        return {
          ok: false as const,
          statusCode: 500,
          error: "Could not resolve business subscription for payment.",
        };
      }
      const createdSub = await tx.saasSubscription.create({
        data: {
          id: crypto.randomUUID(),
          businessId: biz.id,
          saasPlanId: planRow.id,
          planName: biz.subscriptionPlan || planRow.name || "Starter",
          startDate: parseDateOnly(new Date().toISOString().slice(0, 10)),
          currentPeriodEnd:
            biz.subscriptionEndDate ?? parseDateOnly(new Date().toISOString().slice(0, 10)),
          billingAmount: params.amount,
          status: "active",
          actionType: "initial",
        },
        select: { id: true },
      });
      sub = createdSub;
    }

    const inserted = await tx.saasPayment.create({
      data: {
        id: crypto.randomUUID(),
        subscriptionId: sub.id,
        businessId: biz.id,
        planName: biz.subscriptionPlan || "Starter",
        amount: params.amount,
        paymentMethod: params.paymentMethod,
        referenceNo,
        invoiceNumber,
        status,
        notes: params.notes?.trim() || null,
        paidAt: paidAtDate,
      },
    });

    if (status === "completed" && params.extendDays && params.extendDays > 0) {
      const currentEndMs = biz.subscriptionEndDate ? biz.subscriptionEndDate.getTime() : Date.now();
      const nextEnd = new Date(Math.max(currentEndMs, Date.now()));
      nextEnd.setUTCDate(nextEnd.getUTCDate() + params.extendDays);
      await tx.business.update({
        where: { id: biz.id },
        data: {
          subscriptionEndDate: parseDateOnly(nextEnd.toISOString().slice(0, 10)),
          subscriptionStatus: "active",
          accountStatus: "active",
          status: "active",
          ...(biz.accountLifecycleStatus !== "archived"
            ? { accountLifecycleStatus: "active" }
            : {}),
        },
      });
    }

    await tx.activityLog.create({
      data: {
        id: crypto.randomUUID(),
        businessId: biz.id,
        userName: params.actorName,
        entityType: "saas",
        entityId: inserted.id,
        action: status === "completed" ? "SaaS Payment Recorded" : `SaaS Payment (${status})`,
        description: `Recorded ₹${params.amount.toLocaleString("en-IN")} (${invoiceNumber}) for ${biz.name}`,
      },
    });

    const payment: SaaSPayment = {
      id: inserted.id,
      subscription_id: inserted.subscriptionId,
      business_id: biz.id,
      business_name: biz.name,
      plan_name: biz.subscriptionPlan,
      amount: Number(inserted.amount),
      payment_method: inserted.paymentMethod as SaaSPayment["payment_method"],
      reference_no: inserted.referenceNo,
      invoice_number: inserted.invoiceNumber,
      status: inserted.status as SaaSPayment["status"],
      notes: inserted.notes || undefined,
      paid_at: inserted.paidAt.toISOString(),
    };
    return { ok: true as const, payment };
  });

  if (!result.ok) {
    return { ok: false, statusCode: result.statusCode, error: result.error };
  }

  await emitSuperAdminSubscriptionPaymentNotification({
    paymentId: result.payment.id,
    businessId: result.payment.business_id,
    businessName: result.payment.business_name,
    amount: result.payment.amount,
    status,
    invoiceNumber: result.payment.invoice_number,
  }).catch(() => undefined);

  return { ok: true, payment: result.payment };
}

export async function mysqlUpdateAdminPaymentStatus(params: {
  paymentId: string;
  status: SaaSPayment["status"];
  actorName: string;
}): Promise<{ ok: true; payment: SaaSPayment } | { ok: false; statusCode: number; error: string }> {
  const prisma = getPrismaClient();
  if (!prisma) {
    return { ok: false, statusCode: 503, error: "Platform database service is unavailable." };
  }

  try {
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.saasPayment.update({
        where: { id: params.paymentId },
        data: { status: params.status },
        include: { business: { select: { name: true } } },
      });
      await tx.activityLog.create({
        data: {
          id: crypto.randomUUID(),
          businessId: row.businessId,
          userName: params.actorName,
          entityType: "saas",
          entityId: row.id,
          action: `SaaS Payment Marked ${params.status}`,
          description: `Updated invoice ${row.invoiceNumber} to ${params.status}`,
        },
      });
      return row;
    });

    const payment: SaaSPayment = {
      id: updated.id,
      subscription_id: updated.subscriptionId,
      business_id: updated.businessId,
      business_name: updated.business?.name || "Business",
      plan_name: updated.planName || undefined,
      amount: Number(updated.amount),
      payment_method: updated.paymentMethod as SaaSPayment["payment_method"],
      reference_no: updated.referenceNo,
      invoice_number: updated.invoiceNumber,
      status: updated.status as SaaSPayment["status"],
      notes: updated.notes || undefined,
      paid_at: updated.paidAt.toISOString(),
    };

    await emitSuperAdminSubscriptionPaymentNotification({
      paymentId: payment.id,
      businessId: payment.business_id,
      businessName: payment.business_name,
      amount: payment.amount,
      status: params.status,
      invoiceNumber: payment.invoice_number,
    }).catch(() => undefined);

    return { ok: true, payment };
  } catch (err) {
    if (isRecordNotFoundError(err)) {
      return { ok: false, statusCode: 404, error: "Payment record not found." };
    }
    return { ok: false, statusCode: 500, error: "Could not update payment status." };
  }
}

// ---------------------------------------------------------------------------
// 6. SAAS SUBSCRIPTIONS & NON-DESTRUCTIVE RENEWALS
// ---------------------------------------------------------------------------
export async function mysqlListAdminSubscriptions(
  businessId?: string
): Promise<SaaSSubscription[]> {
  const prisma = getPrismaClient();
  if (!prisma) return [];

  const rows = await prisma.saasSubscription.findMany({
    where: businessId ? { businessId } : undefined,
    include: {
      business: { select: { name: true } },
      saasPlan: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 500,
  });

  return rows.map((row) => ({
    id: row.id,
    business_id: row.businessId,
    business_name: row.business?.name || "Business",
    plan_id: row.saasPlanId,
    plan_name: row.planName || row.saasPlan?.name || "Starter",
    start_date: toDateOnly(row.startDate),
    current_period_end: toDateOnly(row.currentPeriodEnd),
    billing_amount: Number(row.billingAmount || 0),
    status: (row.status as SaaSSubscription["status"]) || "active",
    action_type: (row.actionType as SaaSSubscription["action_type"]) || "initial",
    renewed_into_id: row.renewedIntoId ?? null,
    notes: row.notes || undefined,
    created_at: row.createdAt.toISOString(),
  }));
}

export async function mysqlProcessAdminRenewal(params: {
  businessId: string;
  planName: string;
  startDate: string;
  expiryDate: string;
  amount: number;
  paymentMethod?: SaaSPayment["payment_method"];
  referenceNo?: string;
  recordPayment?: boolean;
  actionType: "renewal" | "plan_change";
  notes?: string;
  actorName: string;
}): Promise<
  | { ok: true; subscription: SaaSSubscription; payment: SaaSPayment | null }
  | { ok: false; statusCode: number; error: string }
> {
  const prisma = getPrismaClient();
  if (!prisma) {
    return { ok: false, statusCode: 503, error: "Platform database service is unavailable." };
  }

  if (
    !params.businessId ||
    !/^\d{4}-\d{2}-\d{2}$/.test(params.startDate) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(params.expiryDate) ||
    params.expiryDate < params.startDate
  ) {
    return { ok: false, statusCode: 400, error: "Enter valid start and expiry dates." };
  }

  const today = new Date().toISOString().slice(0, 10);
  const nextSubStatus: SaaSSubscription["status"] =
    params.expiryDate < today ? "expired" : "active";

  const outcome = await prisma.$transaction(async (tx) => {
    const biz = await tx.business.findUnique({
      where: { id: params.businessId },
      select: { id: true, name: true, accountLifecycleStatus: true },
    });
    if (!biz) {
      return { ok: false as const, statusCode: 404, error: "Business not found." };
    }

    const plans = await tx.saasPlan.findMany({
      select: { id: true, name: true, price: true },
    });
    const targetPlanKey = params.planName.trim().toLowerCase();
    const planRow = plans.find((p) => p.name.trim().toLowerCase() === targetPlanKey);
    if (!planRow) {
      return {
        ok: false as const,
        statusCode: 400,
        error: `SaaS plan "${params.planName}" was not found.`,
      };
    }

    const prevSub = await tx.saasSubscription.findFirst({
      where: {
        businessId: biz.id,
        status: { in: ["active", "trialing", "past_due", "expired"] },
      },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });

    const createdSub = await tx.saasSubscription.create({
      data: {
        id: crypto.randomUUID(),
        businessId: biz.id,
        saasPlanId: planRow.id,
        planName: planRow.name,
        startDate: parseDateOnly(params.startDate),
        currentPeriodEnd: parseDateOnly(params.expiryDate),
        billingAmount: params.amount,
        status: nextSubStatus,
        actionType: params.actionType,
        notes: params.notes?.trim() || null,
      },
    });

    if (prevSub?.id) {
      await tx.saasSubscription.update({
        where: { id: prevSub.id },
        data: { status: "renewed", renewedIntoId: createdSub.id },
      });
    }

    await tx.business.update({
      where: { id: biz.id },
      data: {
        subscriptionPlan: planRow.name,
        subscriptionStartDate: parseDateOnly(params.startDate),
        subscriptionEndDate: parseDateOnly(params.expiryDate),
        subscriptionStatus: nextSubStatus,
        accountStatus: "active",
        status: "active",
        ...(biz.accountLifecycleStatus !== "archived"
          ? { accountLifecycleStatus: "active" }
          : {}),
      },
    });

    let createdPayment: SaaSPayment | null = null;
    if (params.recordPayment !== false && params.amount > 0) {
      const invoiceNumber = buildSaasInvoiceNumber();
      const ref = params.referenceNo?.trim() || `REN-${Date.now().toString().slice(-6)}`;
      const payRow = await tx.saasPayment.create({
        data: {
          id: crypto.randomUUID(),
          subscriptionId: createdSub.id,
          businessId: biz.id,
          planName: planRow.name,
          amount: params.amount,
          paymentMethod: params.paymentMethod || "upi",
          referenceNo: ref,
          invoiceNumber,
          status: "completed",
          notes: params.notes?.trim() || `${params.actionType} payment`,
        },
      });
      createdPayment = {
        id: payRow.id,
        subscription_id: payRow.subscriptionId,
        business_id: biz.id,
        business_name: biz.name,
        plan_name: planRow.name,
        amount: Number(payRow.amount),
        payment_method: payRow.paymentMethod as SaaSPayment["payment_method"],
        reference_no: payRow.referenceNo,
        invoice_number: payRow.invoiceNumber,
        status: payRow.status as SaaSPayment["status"],
        notes: payRow.notes || undefined,
        paid_at: payRow.paidAt.toISOString(),
      };
    }

    await tx.activityLog.create({
      data: {
        id: crypto.randomUUID(),
        businessId: biz.id,
        userName: params.actorName,
        entityType: "saas",
        entityId: createdSub.id,
        action:
          params.actionType === "plan_change" ? "SaaS Plan Changed" : "SaaS License Renewed",
        description: `${biz.name}: ${planRow.name} (${params.startDate} to ${params.expiryDate})`,
      },
    });

    return {
      ok: true as const,
      subscription: {
        id: createdSub.id,
        business_id: biz.id,
        business_name: biz.name,
        plan_id: planRow.id,
        plan_name: planRow.name,
        start_date: toDateOnly(createdSub.startDate),
        current_period_end: toDateOnly(createdSub.currentPeriodEnd),
        billing_amount: Number(createdSub.billingAmount),
        status: createdSub.status as SaaSSubscription["status"],
        action_type: createdSub.actionType as SaaSSubscription["action_type"],
        notes: createdSub.notes || undefined,
        created_at: createdSub.createdAt.toISOString(),
      },
      payment: createdPayment,
    };
  });

  if (!outcome.ok) {
    return { ok: false, statusCode: outcome.statusCode, error: outcome.error };
  }

  if (outcome.payment) {
    await emitSuperAdminSubscriptionPaymentNotification({
      paymentId: outcome.payment.id,
      businessId: outcome.payment.business_id,
      businessName: outcome.payment.business_name,
      amount: outcome.payment.amount,
      status: "completed",
      invoiceNumber: outcome.payment.invoice_number,
    }).catch(() => undefined);
  } else {
    invalidateNotificationSyncCache("super_admin", null);
  }

  return { ok: true, subscription: outcome.subscription, payment: outcome.payment };
}

// ---------------------------------------------------------------------------
// 7. SAAS PLANS, SETTINGS & ACTIVITY LOGS
// ---------------------------------------------------------------------------
export async function mysqlListAdminSaasPlans(): Promise<SaaSPlan[]> {
  const prisma = getPrismaClient();
  if (!prisma) return [];

  const rows = await prisma.saasPlan.findMany({ orderBy: { price: "asc" } });
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    price: Number(row.price || 0),
    billing_cycle: (row.billingCycle as SaaSBillingCycle) || "monthly",
    custom_cycle_label: row.customCycleLabel || undefined,
    duration_days: Number(row.durationDays || 30),
    max_members: normalizePlanMaxMembers(row.maxMembers),
    is_popular: Boolean(row.isPopular),
    is_active: row.isActive !== false,
    features: Array.isArray(row.features) ? (row.features as string[]) : [],
  }));
}

export async function mysqlSaveAdminSaasPlan(params: {
  id?: string;
  name: string;
  price: number;
  billing_cycle: SaaSBillingCycle;
  custom_cycle_label?: string;
  duration_days?: number;
  max_members: number | null;
  is_popular?: boolean;
  is_active?: boolean;
  features: string[];
  actorName: string;
}): Promise<{ ok: true; plan: SaaSPlan } | { ok: false; statusCode: number; error: string }> {
  const prisma = getPrismaClient();
  if (!prisma) {
    return { ok: false, statusCode: 503, error: "Platform database service is unavailable." };
  }

  if (!params.name.trim() || params.price <= 0 || params.features.length === 0) {
    return {
      ok: false,
      statusCode: 400,
      error: "Plan name, positive price, and at least one feature are required.",
    };
  }

  const normalizedMaxMembers = normalizePlanMaxMembers(params.max_members);
  const durationDays = getCycleDurationDays(params.billing_cycle, params.duration_days);

  try {
    const saved = await prisma.$transaction(async (tx) => {
      const data = {
        name: params.name.trim(),
        price: params.price,
        billingCycle: params.billing_cycle,
        customCycleLabel: params.custom_cycle_label?.trim() || null,
        durationDays,
        maxMembers: normalizedMaxMembers,
        isPopular: Boolean(params.is_popular),
        isActive: params.is_active !== false,
        features: params.features as Prisma.InputJsonValue,
      };

      const row = params.id
        ? await tx.saasPlan.update({ where: { id: params.id }, data })
        : await tx.saasPlan.create({ data: { id: crypto.randomUUID(), ...data } });

      await tx.activityLog.create({
        data: {
          id: crypto.randomUUID(),
          businessId: null,
          userName: params.actorName,
          entityType: "saas",
          entityId: row.id,
          action: params.id ? "SaaS Plan Updated" : "SaaS Plan Created",
          description: `${params.id ? "Updated" : "Created"} plan ${row.name} (₹${Number(row.price)})`,
        },
      });

      return row;
    });

    return {
      ok: true,
      plan: {
        id: saved.id,
        name: saved.name,
        price: Number(saved.price),
        billing_cycle: saved.billingCycle as SaaSBillingCycle,
        custom_cycle_label: saved.customCycleLabel || undefined,
        duration_days: Number(saved.durationDays || 30),
        max_members: normalizePlanMaxMembers(saved.maxMembers),
        is_popular: Boolean(saved.isPopular),
        is_active: saved.isActive !== false,
        features: Array.isArray(saved.features) ? (saved.features as string[]) : [],
      },
    };
  } catch (err) {
    if (isRecordNotFoundError(err)) {
      return { ok: false, statusCode: 404, error: "SaaS plan not found." };
    }
    return { ok: false, statusCode: 500, error: "Could not save SaaS plan." };
  }
}

export async function mysqlGetAdminPlatformSettings(): Promise<PlatformSettings> {
  const prisma = getPrismaClient();
  if (!prisma) return MYSQL_DEFAULT_PLATFORM_SETTINGS;

  const rows = await prisma.platformSetting.findMany({
    where: { key: { in: ["general_settings", "general"] } },
  });
  const preferred =
    rows.find((r) => r.key === "general_settings") ?? rows.find((r) => r.key === "general");

  if (preferred?.value && typeof preferred.value === "object" && !Array.isArray(preferred.value)) {
    return {
      ...MYSQL_DEFAULT_PLATFORM_SETTINGS,
      ...(preferred.value as Partial<PlatformSettings>),
    };
  }
  return MYSQL_DEFAULT_PLATFORM_SETTINGS;
}

export async function mysqlUpdateAdminPlatformSettings(
  updates: Partial<PlatformSettings>,
  actorName: string
): Promise<PlatformSettings> {
  const prisma = getPrismaClient();
  if (!prisma) {
    throw new Error("Platform database service is unavailable.");
  }

  const current = await mysqlGetAdminPlatformSettings();
  const next: PlatformSettings = {
    ...current,
    ...updates,
    default_trial_days: Math.max(1, Number(updates.default_trial_days ?? current.default_trial_days)),
    renewal_reminder_days: Math.max(
      1,
      Number(updates.renewal_reminder_days ?? current.renewal_reminder_days)
    ),
    session_timeout_days: Math.max(
      1,
      Number(updates.session_timeout_days ?? current.session_timeout_days)
    ),
  };

  await prisma.$transaction([
    prisma.platformSetting.upsert({
      where: { key: "general_settings" },
      create: {
        key: "general_settings",
        value: next as unknown as Prisma.InputJsonValue,
      },
      update: {
        value: next as unknown as Prisma.InputJsonValue,
      },
    }),
    prisma.activityLog.create({
      data: {
        id: crypto.randomUUID(),
        businessId: null,
        userName: actorName,
        entityType: "saas",
        entityId: "platform-settings",
        action: "Platform Settings Updated",
        description: "Updated MemSubs platform configuration",
      },
    }),
  ]);

  return next;
}

export async function mysqlListAdminActivityLogs(
  businessId?: string,
  limit = 50
): Promise<ActivityLog[]> {
  const prisma = getPrismaClient();
  if (!prisma) return [];

  const rows = await prisma.activityLog.findMany({
    where: businessId
      ? { businessId }
      : { entityType: { in: ["business", "saas", "business_lifecycle"] } },
    orderBy: { createdAt: "desc" },
    take: limit,
  });

  return rows.map((row) => ({
    id: row.id,
    business_id: row.businessId ?? "",
    user_name: row.userName,
    entity_type: row.entityType as ActivityLog["entity_type"],
    entity_id: row.entityId,
    action: row.action,
    description: row.description,
    created_at: row.createdAt.toISOString(),
  }));
}
