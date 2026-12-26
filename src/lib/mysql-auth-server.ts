import "server-only";

import crypto from "node:crypto";
import { cookies } from "next/headers";
import { getPrismaClient, isMysqlConfigured } from "@/lib/db";
import { hashPassword, sha256Hex, verifyPassword } from "@/lib/password-hash";
import {
  INDIAN_MOBILE_10_PATTERN,
  isInternalAuthEmail,
  sanitizeIndianMobile,
  sanitizePublicEmail,
} from "@/lib/auth-username";
import { sanitizeBrandTheme } from "@/lib/brand-themes";
import { buildMemberCapacitySummary, parsePositiveCapacityInt } from "@/lib/member-capacity";
import type { AuthContext } from "@/lib/supabase/auth";
import type { BrandThemeConfig, Business, BusinessCategory, MembershipPauseSettings } from "@/types";

export const APP_SESSION_COOKIE = "memsubs-session";

const DEFAULT_SESSION_TIMEOUT_DAYS = 30;
const SHORT_SESSION_DAYS = 1;
const PASSWORD_RESET_TTL_MINUTES = 15;

function toFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = typeof value === "number" ? value : Number(value);
  return Number.isFinite(num) ? num : null;
}

function formatDateOnly(val: Date | null | undefined): string | null {
  if (!val) return null;
  return val.toISOString().slice(0, 10);
}

async function getConfiguredSessionTimeoutDays(): Promise<number> {
  const prisma = getPrismaClient();
  if (!prisma) return DEFAULT_SESSION_TIMEOUT_DAYS;
  try {
    const row = await prisma.platformSetting.findUnique({
      where: { key: "general_settings" },
      select: { value: true },
    });
    const raw =
      row?.value && typeof row.value === "object" && !Array.isArray(row.value)
        ? Number((row.value as Record<string, unknown>).session_timeout_days)
        : NaN;
    if (Number.isFinite(raw) && raw >= 1 && raw <= 90) {
      return Math.floor(raw);
    }
  } catch {
    // Fallback to default
  }
  return DEFAULT_SESSION_TIMEOUT_DAYS;
}

export async function getMysqlBusinessCapacitySummary(
  businessId: string,
  subscriptionPlan: string | null,
  memberLimitOverride: number | null
) {
  const prisma = getPrismaClient();
  if (!prisma) {
    return buildMemberCapacitySummary({ memberCount: null, unavailable: true });
  }

  try {
    const [memberCount, plans, latestSub] = await Promise.all([
      prisma.member.count({
        where: {
          businessId,
          lifecycleStatus: { not: "archived" },
        },
      }),
      prisma.saasPlan.findMany({
        select: { id: true, name: true, maxMembers: true },
      }),
      prisma.saasSubscription.findFirst({
        where: { businessId, status: { not: "renewed" } },
        orderBy: { createdAt: "desc" },
        select: { saasPlanId: true },
      }),
    ]);

    const planKey = (subscriptionPlan || "").trim().toLowerCase();
    const matchedByName = planKey
      ? plans.find((p) => p.name.trim().toLowerCase() === planKey)
      : undefined;
    const matchedBySub = latestSub
      ? plans.find((p) => p.id === latestSub.saasPlanId)
      : undefined;
    const matchedPlan = matchedByName ?? matchedBySub;

    return buildMemberCapacitySummary({
      memberCount,
      overrideLimit: memberLimitOverride,
      planMaxMembers: matchedPlan ? matchedPlan.maxMembers : null,
    });
  } catch {
    return buildMemberCapacitySummary({ memberCount: null, unavailable: true });
  }
}

function buildMysqlIdentifierWhere(identifier: string) {
  const raw = identifier.trim();
  const norm = raw.toLowerCase();
  if (raw.includes("@")) {
    return { email: norm };
  }
  const cleanedMobile = sanitizeIndianMobile(raw);
  const mobileVariants = INDIAN_MOBILE_10_PATTERN.test(cleanedMobile)
    ? [`W${cleanedMobile}`, `w${cleanedMobile}`, cleanedMobile]
    : [];
  const variants = Array.from(
    new Set([
      norm,
      raw,
      ...(norm.startsWith("w") ? [`W${norm.slice(1)}`] : []),
      ...mobileVariants,
    ])
  );
  return variants.length === 1 ? { username: variants[0] } : { username: { in: variants } };
}

export async function authenticateWithMysql(params: {
  identifier: string;
  password: string;
  rememberMe: boolean;
}): Promise<
  | {
      ok: true;
      token: string;
      maxAgeSeconds: number;
      role: "super_admin" | "business_admin";
      accountStatus: "active" | "suspended";
    }
  | {
      ok: false;
      statusCode: number;
      error: string;
    }
> {
  const prisma = getPrismaClient();
  if (!prisma || !isMysqlConfigured()) {
    return { ok: false, statusCode: 503, error: "Database authentication service unavailable." };
  }

  const user = await prisma.user.findFirst({
    where: buildMysqlIdentifierWhere(params.identifier),
    select: {
      id: true,
      role: true,
      businessId: true,
      passwordHash: true,
      business: {
        select: {
          accountStatus: true,
          accountLifecycleStatus: true,
        },
      },
    },
  });

  if (!user) {
    // Run dummy scrypt check to equalize timing for nonexistent accounts
    const dummySalt = "00000000000000000000000000000000";
    const dummyHash = `scrypt$${dummySalt}$${"0".repeat(128)}`;
    await verifyPassword(params.password, dummyHash).catch(() => false);
    return {
      ok: false,
      statusCode: 401,
      error: "Invalid username or password. Please check your credentials and try again.",
    };
  }

  const passwordValid = await verifyPassword(params.password, user.passwordHash);
  if (!passwordValid) {
    return {
      ok: false,
      statusCode: 401,
      error: "Invalid username or password. Please check your credentials and try again.",
    };
  }

  if (user.role === "business_admin" && !user.businessId) {
    return {
      ok: false,
      statusCode: 403,
      error: "This account is not linked to an active MemSubs workspace.",
    };
  }

  if (user.role === "business_admin" && user.business?.accountLifecycleStatus === "archived") {
    return {
      ok: false,
      statusCode: 403,
      error: "This business account is archived and unavailable.",
    };
  }

  const timeoutDays = await getConfiguredSessionTimeoutDays();
  const ttlDays = params.rememberMe ? timeoutDays : SHORT_SESSION_DAYS;
  const maxAgeSeconds = ttlDays * 24 * 60 * 60;
  const rawToken = crypto.randomBytes(32).toString("base64url");
  const tokenHash = sha256Hex(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + maxAgeSeconds * 1000);

  await prisma.$transaction([
    prisma.session.create({
      data: {
        id: crypto.randomUUID(),
        userId: user.id,
        tokenHash,
        rememberMe: params.rememberMe,
        expiresAt,
      },
    }),
    prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: now },
    }),
  ]);

  const accountStatus: "active" | "suspended" =
    user.business?.accountStatus === "suspended" ? "suspended" : "active";

  return {
    ok: true,
    token: rawToken,
    maxAgeSeconds,
    role: user.role,
    accountStatus,
  };
}

export async function getMysqlAuthContext(options?: {
  includeCapacity?: boolean;
  rawTokenOverride?: string;
}): Promise<AuthContext | null> {
  const prisma = getPrismaClient();
  if (!prisma || !isMysqlConfigured()) return null;

  let rawToken = options?.rawTokenOverride;
  if (!rawToken) {
    const cookieStore = await cookies();
    rawToken = cookieStore.get(APP_SESSION_COOKIE)?.value;
  }
  if (!rawToken) return null;

  const tokenHash = sha256Hex(rawToken);
  const now = new Date();
  const session = await prisma.session.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      revokedAt: true,
      expiresAt: true,
      user: {
        select: {
          id: true,
          email: true,
          fullName: true,
          role: true,
          businessId: true,
          business: true,
        },
      },
    },
  });

  if (!session || session.revokedAt || session.expiresAt <= now || !session.user) {
    return null;
  }

  const { user } = session;
  const includeCapacity = options?.includeCapacity !== false;

  if (user.role === "super_admin") {
    return {
      userId: user.id,
      email: sanitizePublicEmail(user.email),
      fullName: user.fullName || "Platform Super Admin",
      role: "super_admin",
      businessId: null,
      businessName: null,
      accountStatus: null,
      accountLifecycleStatus: null,
      subscriptionStatus: null,
      subscriptionStartDate: null,
      subscriptionEndDate: null,
      business: null,
    };
  }

  if (user.role === "business_admin" && user.businessId && user.business) {
    const data = user.business;
    const accountStatus: "active" | "suspended" =
      data.accountStatus === "suspended" ? "suspended" : "active";
    const accountLifecycleStatus: "active" | "suspended" | "archived" =
      data.accountLifecycleStatus === "archived" ? "archived" : accountStatus;
    const memberLimitOverride = parsePositiveCapacityInt(data.memberLimitOverride);
    const memberCapacity = includeCapacity
      ? await getMysqlBusinessCapacitySummary(
          data.id,
          data.subscriptionPlan,
          memberLimitOverride
        )
      : undefined;

    const business: Business = {
      id: data.id,
      name: data.name,
      category: (data.category || "gym") as BusinessCategory,
      phone: data.phone,
      email: data.email ?? "",
      address: data.address ?? "",
      business_description: data.businessDescription ?? undefined,
      logo_url: data.logoUrl ?? undefined,
      brand_theme: sanitizeBrandTheme(
        data.brandTheme && typeof data.brandTheme === "object"
          ? (data.brandTheme as Partial<BrandThemeConfig>)
          : undefined
      ),
      upi_id: data.upiId || "",
      upi_name: data.upiName || "",
      upi_qr_url: data.upiQrUrl ?? undefined,
      currency: data.currency || "INR",
      timezone: data.timezone || "Asia/Kolkata",
      attendance_enabled: data.attendanceEnabled !== false,
      qr_attendance_enabled: Boolean(data.qrAttendanceEnabled),
      manual_attendance_enabled: data.manualAttendanceEnabled !== false,
      attendance_qr_token: data.attendanceQrToken ?? undefined,
      attendance_latitude: toFiniteNumber(data.attendanceLatitude),
      attendance_longitude: toFiniteNumber(data.attendanceLongitude),
      attendance_location_accuracy_m: toFiniteNumber(data.attendanceLocationAccuracyM),
      attendance_location_updated_at: data.attendanceLocationUpdatedAt
        ? data.attendanceLocationUpdatedAt.toISOString()
        : null,
      attendance_location_address: data.attendanceLocationAddress ?? null,
      membership_pause_enabled: data.membershipPauseEnabled === true,
      membership_pause_settings:
        data.membershipPauseSettings && typeof data.membershipPauseSettings === "object"
          ? (data.membershipPauseSettings as unknown as MembershipPauseSettings)
          : undefined,
      grace_period_enabled: data.gracePeriodEnabled === true,
      grace_period_enabled_at: data.gracePeriodEnabledAt
        ? data.gracePeriodEnabledAt.toISOString()
        : null,
      grace_period_days: Number(data.gracePeriodDays || 3),
      leads_management_enabled: data.leadsManagementEnabled !== false,
      public_enquiry_feature_enabled: data.publicEnquiryFeatureEnabled !== false,
      public_website_enabled: data.publicWebsiteEnabled === true,
      public_username: data.publicUsername ?? null,
      public_website_published: data.publicWebsitePublished === true,
      public_page_mode: data.publicPageMode === "full_website" ? "full_website" : "enquiry_only",
      member_limit_override: memberLimitOverride,
      member_capacity: memberCapacity,
      created_at: data.createdAt.toISOString(),
      status: accountStatus,
      current_plan_name: data.subscriptionPlan,
      subscription_end_date: formatDateOnly(data.subscriptionEndDate) ?? undefined,
      account_lifecycle_status: accountLifecycleStatus,
      instagram_url: data.instagramUrl ?? undefined,
      facebook_url: data.facebookUrl ?? undefined,
      google_business_url: data.googleBusinessUrl ?? undefined,
    };

    return {
      userId: user.id,
      email: sanitizePublicEmail(user.email),
      fullName: user.fullName || data.name,
      role: "business_admin",
      businessId: data.id,
      businessName: data.name,
      accountStatus,
      accountLifecycleStatus,
      subscriptionStatus: data.subscriptionStatus || "active",
      subscriptionStartDate: formatDateOnly(data.subscriptionStartDate),
      subscriptionEndDate: formatDateOnly(data.subscriptionEndDate),
      business,
    };
  }

  return null;
}

export async function revokeMysqlSessionByToken(rawToken?: string | null): Promise<void> {
  if (!rawToken) return;
  const prisma = getPrismaClient();
  if (!prisma) return;
  try {
    await prisma.session.updateMany({
      where: { tokenHash: sha256Hex(rawToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  } catch (err) {
    console.error("Failed to revoke MySQL session:", err);
  }
}

export async function revokeAllUserSessionsInMysql(
  userId: string,
  exceptRawToken?: string | null
): Promise<void> {
  const prisma = getPrismaClient();
  if (!prisma) return;
  const exceptHash = exceptRawToken ? sha256Hex(exceptRawToken) : null;
  await prisma.session.updateMany({
    where: {
      userId,
      revokedAt: null,
      ...(exceptHash ? { tokenHash: { not: exceptHash } } : {}),
    },
    data: { revokedAt: new Date() },
  });
}

export async function revokeBusinessAdminSessionsInMysql(businessId: string): Promise<void> {
  const prisma = getPrismaClient();
  if (!prisma) return;
  try {
    const users = await prisma.user.findMany({
      where: { businessId, role: "business_admin" },
      select: { id: true },
    });
    if (users.length === 0) return;
    await prisma.session.updateMany({
      where: {
        userId: { in: users.map((u) => u.id) },
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });
  } catch (err) {
    console.error("Failed to revoke business admin sessions:", err);
  }
}

export async function changeMysqlPassword(params: {
  userId: string;
  currentPassword: string;
  newPassword: string;
  currentRawToken?: string | null;
}): Promise<{ ok: true } | { ok: false; statusCode: number; error: string }> {
  const prisma = getPrismaClient();
  if (!prisma) {
    return { ok: false, statusCode: 503, error: "Database service unavailable." };
  }

  const user = await prisma.user.findUnique({
    where: { id: params.userId },
    select: { id: true, passwordHash: true },
  });
  if (!user) {
    return { ok: false, statusCode: 404, error: "User account not found." };
  }

  const validCurrent = await verifyPassword(params.currentPassword, user.passwordHash);
  if (!validCurrent) {
    return { ok: false, statusCode: 400, error: "Current password is incorrect." };
  }

  const nextHash = await hashPassword(params.newPassword);
  const now = new Date();
  const keepHash = params.currentRawToken ? sha256Hex(params.currentRawToken) : null;

  await prisma.$transaction([
    prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: nextHash },
    }),
    prisma.session.updateMany({
      where: {
        userId: user.id,
        revokedAt: null,
        ...(keepHash ? { tokenHash: { not: keepHash } } : {}),
      },
      data: { revokedAt: now },
    }),
  ]);

  return { ok: true };
}

async function getConfiguredSuperAdminEmail(): Promise<string | null> {
  const prisma = getPrismaClient();
  if (!prisma) return null;
  try {
    const row = await prisma.platformSetting.findUnique({
      where: { key: "general_settings" },
      select: { value: true },
    });
    const raw =
      row?.value && typeof row.value === "object" && !Array.isArray(row.value)
        ? (row.value as Record<string, unknown>).super_admin_email
        : null;
    if (typeof raw === "string") {
      const cleaned = raw.trim().toLowerCase();
      if (cleaned && cleaned.includes("@") && !isInternalAuthEmail(cleaned)) {
        return cleaned;
      }
    }
  } catch {
    // Ignore settings lookup errors
  }
  return null;
}

export const PASSWORD_RESET_TOKEN_TTL_MINUTES = PASSWORD_RESET_TTL_MINUTES;

export async function createMysqlPasswordResetToken(identifier: string): Promise<{
  created: boolean;
  rawToken?: string;
  expiresAt?: Date;
  recipientEmail?: string | null;
  recipientName?: string | null;
  role?: "super_admin" | "business_admin";
}> {
  const prisma = getPrismaClient();
  if (!prisma) return { created: false };

  const trimmed = identifier.trim();
  if (!trimmed) return { created: false };

  let user = await prisma.user.findFirst({
    where: buildMysqlIdentifierWhere(trimmed),
    select: { id: true, email: true, fullName: true, role: true },
  });

  // Fallback: if Super Admin entered their configured contact email from platform_settings
  // while their users.email is still the bootstrap `@auth.memsubs.local` placeholder.
  let configuredSuperAdminEmail: string | null = null;
  if (!user && trimmed.includes("@")) {
    configuredSuperAdminEmail = await getConfiguredSuperAdminEmail();
    if (configuredSuperAdminEmail && configuredSuperAdminEmail === trimmed.toLowerCase()) {
      user = await prisma.user.findFirst({
        where: { role: "super_admin" },
        select: { id: true, email: true, fullName: true, role: true },
      });
    }
  }

  if (!user) return { created: false };

  let recipientEmail: string | null =
    user.email && !isInternalAuthEmail(user.email) ? user.email.trim().toLowerCase() : null;
  if (!recipientEmail && user.role === "super_admin") {
    recipientEmail = configuredSuperAdminEmail ?? (await getConfiguredSuperAdminEmail());
  }

  const rawToken = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MINUTES * 60_000);
  const now = new Date();

  await prisma.$transaction([
    // Revoke any prior unused reset tokens for this user
    prisma.passwordResetToken.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: now },
    }),
    prisma.passwordResetToken.create({
      data: {
        id: crypto.randomUUID(),
        userId: user.id,
        tokenHash: sha256Hex(rawToken),
        expiresAt,
      },
    }),
  ]);

  return {
    created: true,
    rawToken,
    expiresAt,
    recipientEmail,
    recipientName: user.fullName,
    role: user.role,
  };
}

export async function completeMysqlPasswordReset(params: {
  rawToken: string;
  newPassword: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const prisma = getPrismaClient();
  if (!prisma) return { ok: false, error: "Database service unavailable." };

  const tokenHash = sha256Hex(params.rawToken);
  const now = new Date();
  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
    select: { id: true, userId: true, expiresAt: true, usedAt: true },
  });

  if (!record || record.usedAt || record.expiresAt <= now) {
    return {
      ok: false,
      error: "This password link may have expired or already been used. Request a new one and try again.",
    };
  }

  const nextHash = await hashPassword(params.newPassword);
  const claimed = await prisma.$transaction(async (tx) => {
    const updated = await tx.passwordResetToken.updateMany({
      where: { id: record.id, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (updated.count !== 1) {
      return false;
    }
    await tx.user.update({
      where: { id: record.userId },
      data: { passwordHash: nextHash },
    });
    await tx.session.updateMany({
      where: { userId: record.userId, revokedAt: null },
      data: { revokedAt: now },
    });
    return true;
  });

  if (!claimed) {
    return {
      ok: false,
      error: "This password link may have expired or already been used. Request a new one and try again.",
    };
  }

  return { ok: true };
}
