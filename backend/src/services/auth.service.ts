import crypto from "crypto";
import type { Response } from "express";
import type {
  AuthBusinessContext,
  AuthSessionUser,
  BusinessFeatureFlags,
  UserRole,
} from "@shared/types";
import { env } from "../config/env";
import { getPrismaClient } from "../config/prisma";
import { hashPassword, verifyPasswordWithUpgrade } from "../utils/password-hash";

export const SESSION_COOKIE_NAME = "memsubs_session";
const SHORT_SESSION_MS = 12 * 60 * 60 * 1000; // 12 hours
const REMEMBER_SESSION_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export interface ResolvedAuthContext {
  user: AuthSessionUser;
  business: AuthBusinessContext | null;
  businessId: string | null;
  sessionId: string;
}

interface DevDemoAccount {
  id: string;
  username: string;
  email: string;
  fullName: string;
  passwords: string[];
  role: UserRole;
  businessId: string | null;
  accountStatus: "active" | "suspended";
  business: AuthBusinessContext | null;
}

const DEFAULT_FEATURES: BusinessFeatureFlags = {
  attendanceEnabled: true,
  qrAttendanceEnabled: true,
  manualAttendanceEnabled: true,
  membershipPauseEnabled: true,
  gracePeriodEnabled: true,
  leadsManagementEnabled: true,
  publicEnquiryFeatureEnabled: true,
  publicWebsiteEnabled: true,
  publicWebsitePublished: true,
  paymentReceiptEnabled: true,
  birthdayRemindersEnabled: true,
  birthdayRemindersActive: true,
};

const DEV_DEMO_ACCOUNTS: DevDemoAccount[] = [
  {
    id: "dev-super-admin-1",
    username: "admin",
    email: "admin@memsubs.plansubs.com",
    fullName: "Platform Super Admin",
    passwords: ["admin123", "admin"],
    role: "super_admin",
    businessId: null,
    accountStatus: "active",
    business: null,
  },
  {
    id: "dev-biz-admin-1",
    username: "fitness",
    email: "contact@elitefit.com",
    fullName: "Rohit Verma (Elite Fitness)",
    passwords: ["fitness123", "business123"],
    role: "business_admin",
    businessId: "biz-1",
    accountStatus: "active",
    business: {
      id: "biz-1",
      businessCode: "BIZ-ELITE-01",
      name: "Elite Fitness & CrossFit Gym",
      category: "gym",
      timezone: "Asia/Kolkata",
      currency: "INR",
      accountStatus: "active",
      subscriptionStatus: "active",
      subscriptionPlan: "Growth",
      publicUsername: "elite",
      features: { ...DEFAULT_FEATURES },
    },
  },
  {
    id: "dev-biz-admin-2",
    username: "coaching",
    email: "admin@apexclasses.in",
    fullName: "Dr. K. Sharma (Apex Classes)",
    passwords: ["coaching123", "business123"],
    role: "business_admin",
    businessId: "biz-2",
    accountStatus: "active",
    business: {
      id: "biz-2",
      businessCode: "BIZ-APEX-02",
      name: "Apex Coaching Classes",
      category: "coaching",
      timezone: "Asia/Kolkata",
      currency: "INR",
      accountStatus: "active",
      subscriptionStatus: "active",
      subscriptionPlan: "Starter",
      publicUsername: "apex",
      features: {
        ...DEFAULT_FEATURES,
        publicWebsiteEnabled: false,
        publicWebsitePublished: false,
        paymentReceiptEnabled: false,
        birthdayRemindersEnabled: false,
        birthdayRemindersActive: false,
      },
    },
  },
  {
    id: "dev-biz-suspended",
    username: "titan",
    email: "admin@titansports.com",
    fullName: "Titan Academy (Suspended)",
    passwords: ["suspended123"],
    role: "business_admin",
    businessId: "biz-suspended",
    accountStatus: "suspended",
    business: {
      id: "biz-suspended",
      businessCode: "BIZ-TITAN-03",
      name: "Titan Sports & Fitness Academy",
      category: "sports",
      timezone: "Asia/Kolkata",
      currency: "INR",
      accountStatus: "suspended",
      subscriptionStatus: "suspended",
      subscriptionPlan: "Starter",
      publicUsername: null,
      features: { ...DEFAULT_FEATURES },
    },
  },
];

// In-memory session store used strictly for local-fallback dev mode (when DATABASE_URL is unset)
const devSessions = new Map<
  string,
  { id: string; accountId: string; expiresAt: number; revokedAt: number | null }
>();

function isDemoAuthAllowed(): boolean {
  if (env.isProduction) return false;
  if (!env.hasDatabaseUrl) return true;
  return env.MEMSUBS_ENABLE_DEMO_AUTH === "true";
}

function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function generateOpaqueToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

export function setSessionCookie(res: Response, rawToken: string, rememberMe: boolean): void {
  res.cookie(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.isProduction,
    path: "/",
    maxAge: rememberMe ? REMEMBER_SESSION_MS : SHORT_SESSION_MS,
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.isProduction,
    path: "/",
  });
}

function mapPrismaBusinessToContext(b: {
  id: string;
  businessCode: string;
  name: string;
  category: string;
  timezone: string;
  currency: string;
  accountStatus: string;
  subscriptionStatus: string;
  subscriptionPlan: string;
  publicUsername: string | null;
  attendanceEnabled: boolean;
  qrAttendanceEnabled: boolean;
  manualAttendanceEnabled: boolean;
  membershipPauseEnabled: boolean;
  gracePeriodEnabled: boolean;
  leadsManagementEnabled: boolean;
  publicEnquiryFeatureEnabled: boolean;
  publicWebsiteEnabled: boolean;
  publicWebsitePublished: boolean;
  paymentReceiptEnabled: boolean;
  birthdayRemindersEnabled: boolean;
  birthdayRemindersActive: boolean;
}): AuthBusinessContext {
  return {
    id: b.id,
    businessCode: b.businessCode,
    name: b.name,
    category: b.category,
    timezone: b.timezone || "Asia/Kolkata",
    currency: b.currency || "INR",
    accountStatus: b.accountStatus,
    subscriptionStatus: b.subscriptionStatus,
    subscriptionPlan: b.subscriptionPlan,
    publicUsername: b.publicUsername,
    features: {
      attendanceEnabled: b.attendanceEnabled,
      qrAttendanceEnabled: b.qrAttendanceEnabled,
      manualAttendanceEnabled: b.manualAttendanceEnabled,
      membershipPauseEnabled: b.membershipPauseEnabled,
      gracePeriodEnabled: b.gracePeriodEnabled,
      leadsManagementEnabled: b.leadsManagementEnabled,
      publicEnquiryFeatureEnabled: b.publicEnquiryFeatureEnabled,
      publicWebsiteEnabled: b.publicWebsiteEnabled,
      publicWebsitePublished: b.publicWebsitePublished,
      paymentReceiptEnabled: b.paymentReceiptEnabled,
      birthdayRemindersEnabled: b.birthdayRemindersEnabled,
      birthdayRemindersActive: b.birthdayRemindersActive,
    },
  };
}

export async function loginWithPassword(params: {
  identifier: string;
  password: string;
  rememberMe: boolean;
  portal?: "business" | "admin";
}): Promise<
  | {
      ok: true;
      rawToken: string;
      rememberMe: boolean;
      user: AuthSessionUser;
      business: AuthBusinessContext | null;
      redirectTo: string;
    }
  | { ok: false; status: number; error: string }
> {
  const cleanId = params.identifier.trim().toLowerCase();
  const { password, rememberMe, portal } = params;

  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const userRecord = await prisma.user.findFirst({
      where: {
        OR: [{ username: cleanId }, { email: cleanId }],
      },
      include: { business: true },
    });

    if (!userRecord) {
      return { ok: false, status: 401, error: "Invalid username/email or password." };
    }

    const check = await verifyPasswordWithUpgrade(password, userRecord.passwordHash);
    if (!check.valid) {
      return { ok: false, status: 401, error: "Invalid username/email or password." };
    }

    if (portal === "admin" && userRecord.role !== "super_admin") {
      return { ok: false, status: 403, error: "Super Admin credentials are required for this portal." };
    }
    if (portal === "business" && userRecord.role === "super_admin") {
      return { ok: false, status: 403, error: "Please sign in through the Super Admin portal (/admin/login)." };
    }

    // Transparently upgrade legacy scrypt hash to Argon2id on successful login
    const nextPasswordHash = check.needsRehash ? await hashPassword(password) : undefined;
    await prisma.user.update({
      where: { id: userRecord.id },
      data: {
        lastLoginAt: new Date(),
        ...(nextPasswordHash ? { passwordHash: nextPasswordHash } : {}),
      },
    });

    const rawToken = generateOpaqueToken();
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + (rememberMe ? REMEMBER_SESSION_MS : SHORT_SESSION_MS));

    await prisma.session.create({
      data: {
        userId: userRecord.id,
        tokenHash,
        rememberMe,
        expiresAt,
      },
    });

    const bizCtx = userRecord.business ? mapPrismaBusinessToContext(userRecord.business) : null;
    const isSuspended =
      userRecord.role === "business_admin" &&
      (!bizCtx || bizCtx.accountStatus !== "active");

    const user: AuthSessionUser = {
      id: userRecord.id,
      username: userRecord.username,
      email: userRecord.email,
      fullName: userRecord.fullName,
      role: userRecord.role,
      businessId: userRecord.businessId,
      accountStatus: isSuspended ? "suspended" : "active",
    };

    const redirectTo =
      user.role === "super_admin"
        ? "/super-admin"
        : isSuspended
          ? "/account-status"
          : "/business";

    return { ok: true, rawToken, rememberMe, user, business: bizCtx, redirectTo };
  }

  // Local dev fallback mode (strictly blocked in production)
  if (!isDemoAuthAllowed()) {
    return { ok: false, status: 503, error: "Database connection is required in production." };
  }

  const demo = DEV_DEMO_ACCOUNTS.find(
    (a) => a.username.toLowerCase() === cleanId || a.email.toLowerCase() === cleanId
  );
  if (!demo || !demo.passwords.includes(password)) {
    return { ok: false, status: 401, error: "Invalid username/email or password." };
  }
  if (portal === "admin" && demo.role !== "super_admin") {
    return { ok: false, status: 403, error: "Super Admin credentials are required for this portal." };
  }
  if (portal === "business" && demo.role === "super_admin") {
    return { ok: false, status: 403, error: "Please sign in through the Super Admin portal (/admin/login)." };
  }

  const rawToken = generateOpaqueToken();
  const tokenHash = sha256Hex(rawToken);
  devSessions.set(tokenHash, {
    id: crypto.randomUUID(),
    accountId: demo.id,
    expiresAt: Date.now() + (rememberMe ? REMEMBER_SESSION_MS : SHORT_SESSION_MS),
    revokedAt: null,
  });

  const user: AuthSessionUser = {
    id: demo.id,
    username: demo.username,
    email: demo.email,
    fullName: demo.fullName,
    role: demo.role,
    businessId: demo.businessId,
    accountStatus: demo.accountStatus,
  };

  const redirectTo =
    user.role === "super_admin"
      ? "/super-admin"
      : user.accountStatus === "suspended"
        ? "/account-status"
        : "/business";

  return { ok: true, rawToken, rememberMe, user, business: demo.business, redirectTo };
}

export async function resolveSession(rawToken: string | undefined): Promise<ResolvedAuthContext | null> {
  if (!rawToken || rawToken.length < 32) return null;
  const tokenHash = sha256Hex(rawToken);

  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const session = await prisma.session.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: { business: true },
        },
      },
    });

    if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
      return null;
    }

    const bizCtx = session.user.business ? mapPrismaBusinessToContext(session.user.business) : null;
    const isSuspended =
      session.user.role === "business_admin" &&
      (!bizCtx || bizCtx.accountStatus !== "active");

    return {
      sessionId: session.id,
      businessId: session.user.businessId,
      business: bizCtx,
      user: {
        id: session.user.id,
        username: session.user.username,
        email: session.user.email,
        fullName: session.user.fullName,
        role: session.user.role,
        businessId: session.user.businessId,
        accountStatus: isSuspended ? "suspended" : "active",
      },
    };
  }

  if (!isDemoAuthAllowed()) return null;

  const entry = devSessions.get(tokenHash);
  if (!entry || entry.revokedAt || entry.expiresAt <= Date.now()) {
    return null;
  }
  const demo = DEV_DEMO_ACCOUNTS.find((a) => a.id === entry.accountId);
  if (!demo) return null;

  return {
    sessionId: entry.id,
    businessId: demo.businessId,
    business: demo.business,
    user: {
      id: demo.id,
      username: demo.username,
      email: demo.email,
      fullName: demo.fullName,
      role: demo.role,
      businessId: demo.businessId,
      accountStatus: demo.accountStatus,
    },
  };
}

export async function revokeSession(rawToken: string | undefined): Promise<void> {
  if (!rawToken) return;
  const tokenHash = sha256Hex(rawToken);

  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    await prisma.session.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return;
  }

  const entry = devSessions.get(tokenHash);
  if (entry) {
    entry.revokedAt = Date.now();
  }
}

export async function changeUserPassword(params: {
  userId: string;
  currentPassword: string;
  newPassword: string;
  keepSessionId: string;
}): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (!env.hasDatabaseUrl) {
    return { ok: false, status: 400, error: "Password changes require a connected MySQL database." };
  }

  const prisma = getPrismaClient();
  const user = await prisma.user.findUnique({ where: { id: params.userId } });
  if (!user) {
    return { ok: false, status: 404, error: "User account not found." };
  }

  const check = await verifyPasswordWithUpgrade(params.currentPassword, user.passwordHash);
  if (!check.valid) {
    return { ok: false, status: 400, error: "Current password is incorrect." };
  }

  const nextHash = await hashPassword(params.newPassword);
  await prisma.$transaction([
    prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: nextHash },
    }),
    prisma.session.updateMany({
      where: {
        userId: user.id,
        id: { not: params.keepSessionId },
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    }),
  ]);

  return { ok: true };
}

export async function createPasswordResetToken(identifier: string): Promise<void> {
  if (!env.hasDatabaseUrl) return;
  const cleanId = identifier.trim().toLowerCase();
  const prisma = getPrismaClient();
  const user = await prisma.user.findFirst({
    where: {
      OR: [{ username: cleanId }, { email: cleanId }],
    },
  });
  if (!user) return;

  const rawToken = generateOpaqueToken();
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

  await prisma.passwordResetToken.create({
    data: { userId: user.id, tokenHash, expiresAt },
  });
}

export async function completePasswordReset(params: {
  token: string;
  newPassword: string;
}): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (!env.hasDatabaseUrl) {
    return { ok: false, status: 400, error: "Password reset requires a connected MySQL database." };
  }

  const tokenHash = sha256Hex(params.token);
  const prisma = getPrismaClient();
  const reset = await prisma.passwordResetToken.findUnique({ where: { tokenHash } });
  if (!reset || reset.usedAt || reset.expiresAt.getTime() <= Date.now()) {
    return { ok: false, status: 400, error: "This password reset link is invalid or has expired." };
  }

  const nextHash = await hashPassword(params.newPassword);
  await prisma.$transaction([
    prisma.user.update({
      where: { id: reset.userId },
      data: { passwordHash: nextHash },
    }),
    prisma.passwordResetToken.update({
      where: { id: reset.id },
      data: { usedAt: new Date() },
    }),
    prisma.session.updateMany({
      where: { userId: reset.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
  ]);

  return { ok: true };
}
