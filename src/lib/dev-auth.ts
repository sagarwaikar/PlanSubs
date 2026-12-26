import "server-only";

import crypto from "node:crypto";
import { cookies } from "next/headers";
import { isSupabaseConfigured, timingSafeStringEqual } from "@/lib/security";
import type { Business } from "@/types";

export const DEV_AUTH_COOKIE = "memsubs-dev-session";
export const AUTH_SESSION_COOKIE = "memsubs-auth-session";

const MAX_SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days hard cap

export interface SessionData {
  userId: string;
  username: string;
  email: string;
  fullName: string;
  role: "super_admin" | "business_admin";
  businessId?: string;
  accountStatus?: "active" | "suspended";
  accountLifecycleStatus?: "active" | "suspended" | "archived";
  subscriptionEndDate?: string;
  iat?: number;
  exp?: number;
}

export interface DemoAccount {
  username: string;
  email: string;
  fullName: string;
  passwords: string[];
  role: "super_admin" | "business_admin";
  businessId?: string;
  business?: Business;
  accountStatus: "active" | "suspended";
}

export const DEMO_BUSINESSES: Record<string, Business> = {
  "biz-1": {
    id: "biz-1",
    name: "Elite Fitness & CrossFit Gym",
    category: "gym",
    phone: "+91 98765 43210",
    email: "contact@elitefit.com",
    address: "Plot 42, 2nd Floor, MG Road, Indiranagar, Bengaluru",
    upi_id: "elitefitness@oksbi",
    upi_name: "Elite Fitness Club",
    status: "active",
    currency: "INR",
    timezone: "Asia/Kolkata",
    attendance_enabled: true,
    qr_attendance_enabled: false,
    manual_attendance_enabled: true,
    leads_management_enabled: true,
    created_at: "2026-01-15T10:00:00Z",
    current_plan_name: "Growth",
    subscription_end_date: "2027-12-31",
    total_members_count: 142,
  },
  "biz-2": {
    id: "biz-2",
    name: "Apex Tuition & Coaching Centre",
    category: "coaching",
    phone: "+91 98230 11223",
    email: "admin@apexclasses.in",
    address: "Building B, Sector 14, Rohini, New Delhi",
    upi_id: "apexclasses@icici",
    upi_name: "Apex Coaching Institute",
    status: "active",
    currency: "INR",
    timezone: "Asia/Kolkata",
    attendance_enabled: true,
    qr_attendance_enabled: false,
    manual_attendance_enabled: true,
    leads_management_enabled: true,
    created_at: "2026-02-01T08:30:00Z",
    current_plan_name: "Starter",
    subscription_end_date: "2026-12-08",
    total_members_count: 85,
  },
  "biz-suspended": {
    id: "biz-suspended",
    name: "Titan Sports & Fitness Academy",
    category: "sports",
    phone: "+91 99887 76655",
    email: "admin@titansports.com",
    address: "Sports Complex Road, Pune",
    upi_id: "titansports@upi",
    upi_name: "Titan Sports",
    status: "suspended",
    currency: "INR",
    timezone: "Asia/Kolkata",
    attendance_enabled: false,
    qr_attendance_enabled: false,
    manual_attendance_enabled: true,
    leads_management_enabled: true,
    created_at: "2026-01-01T10:00:00Z",
    current_plan_name: "Starter",
    subscription_end_date: "2026-10-15",
    total_members_count: 24,
  },
};

export const DEMO_ACCOUNTS: DemoAccount[] = [
  {
    username: "admin",
    email: "admin@memsubs.plansubs.com",
    fullName: "Platform Super Admin",
    passwords: ["admin", "admin123", "password", process.env.MEMSUBS_DEV_ADMIN_PASSWORD || "admin123"],
    role: "super_admin",
    accountStatus: "active",
  },
  {
    username: "superadmin",
    email: "superadmin@memsubs.plansubs.com",
    fullName: "Platform Super Admin",
    passwords: ["admin", "admin123", "password"],
    role: "super_admin",
    accountStatus: "active",
  },
  {
    username: "fitness",
    email: "contact@elitefit.com",
    fullName: "Rohit Verma (Gym Owner)",
    passwords: ["business123", "fitness123", "password"],
    role: "business_admin",
    businessId: "biz-1",
    business: DEMO_BUSINESSES["biz-1"],
    accountStatus: "active",
  },
  {
    username: "business",
    email: "business@elitefit.com",
    fullName: "Rohit Verma (Gym Owner)",
    passwords: ["business123", "fitness123", "password"],
    role: "business_admin",
    businessId: "biz-1",
    business: DEMO_BUSINESSES["biz-1"],
    accountStatus: "active",
  },
  {
    username: "coaching",
    email: "admin@apexclasses.in",
    fullName: "Dr. K. Sharma (Director)",
    passwords: ["business123", "coaching123", "password"],
    role: "business_admin",
    businessId: "biz-2",
    business: DEMO_BUSINESSES["biz-2"],
    accountStatus: "active",
  },
  {
    username: "titan",
    email: "admin@titansports.com",
    fullName: "Titan Academy (Suspended Account)",
    passwords: ["suspended123", "password"],
    role: "business_admin",
    businessId: "biz-suspended",
    business: DEMO_BUSINESSES["biz-suspended"],
    accountStatus: "suspended",
  },
  {
    username: "suspended",
    email: "suspended@titansports.com",
    fullName: "Titan Academy (Suspended Account)",
    passwords: ["suspended123", "password"],
    role: "business_admin",
    businessId: "biz-suspended",
    business: DEMO_BUSINESSES["biz-suspended"],
    accountStatus: "suspended",
  },
];

function getSessionSigningSecret(): string | null {
  const configured = process.env.MEMSUBS_SESSION_SECRET?.trim();
  if (configured && configured.length >= 32) {
    return configured;
  }

  // Fail closed in production: NEVER fall back to a hardcoded string or SUPABASE_SERVICE_ROLE_KEY
  if (process.env.NODE_ENV === "production") {
    return null;
  }

  // Local non-production fallback only (never uses SUPABASE_SERVICE_ROLE_KEY)
  return configured || "memsubs-local-dev-only-signing-key-32b";
}

function signPayload(payloadB64: string): string | null {
  const secret = getSessionSigningSecret();
  if (!secret) return null;
  return crypto
    .createHmac("sha256", secret)
    .update(payloadB64)
    .digest("base64url");
}

export function findDemoAccount(identifier: string): DemoAccount | null {
  if (!isDevAuthEnabled()) return null;
  const norm = identifier.trim().toLowerCase();
  const match =
    DEMO_ACCOUNTS.find(
      (acc) => acc.username.toLowerCase() === norm || acc.email.toLowerCase() === norm
    ) ?? null;
  if (!match) return null;

  // If MEMSUBS_DEV_ADMIN_PASSWORD is explicitly configured, don't allow hardcoded weak fallbacks for admin
  const customAdminPass = process.env.MEMSUBS_DEV_ADMIN_PASSWORD?.trim();
  if (customAdminPass && (match.username === "admin" || match.username === "superadmin")) {
    return { ...match, passwords: [customAdminPass] };
  }
  return match;
}

/**
 * Verifies a password against a DemoAccount using constant-time comparison.
 */
export function verifyDemoAccountPassword(account: DemoAccount, password: string): boolean {
  return account.passwords.some((candidate) => timingSafeStringEqual(candidate, password));
}

/**
 * Serializes session data into an HMAC-SHA256 signed token with mandatory `iat` & `exp` claims:
 * `<payload>.<signature>`. Throws in production if `MEMSUBS_SESSION_SECRET` is missing.
 */
export function serializeSession(
  session: SessionData,
  ttlSeconds = 60 * 60 * 24
): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const clampedTtl = Math.max(60, Math.min(Math.floor(ttlSeconds), MAX_SESSION_TTL_SECONDS));
  const payloadObj: SessionData = {
    ...session,
    iat: session.iat ?? nowSec,
    exp: session.exp ?? nowSec + clampedTtl,
  };
  const payload = Buffer.from(JSON.stringify(payloadObj), "utf-8").toString("base64url");
  const signature = signPayload(payload);
  if (!signature) {
    throw new Error(
      "MEMSUBS_SESSION_SECRET (min 32 characters) must be configured in production."
    );
  }
  return `${payload}.${signature}`;
}

/**
 * Verifies the HMAC-SHA256 signature AND `exp` expiration claim before parsing session JSON.
 * Any forged, tampered, expired, or unsigned cookie returns null.
 */
export function deserializeSession(token: string): SessionData | null {
  try {
    const dotIndex = token.indexOf(".");
    if (dotIndex <= 0 || dotIndex === token.length - 1) return null;

    const payload = token.slice(0, dotIndex);
    const providedSig = token.slice(dotIndex + 1);
    const expectedSig = signPayload(payload);
    if (!expectedSig) return null;

    const a = Buffer.from(providedSig, "utf-8");
    const b = Buffer.from(expectedSig, "utf-8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }

    const json = Buffer.from(payload, "base64url").toString("utf-8");
    const data = JSON.parse(json) as Partial<SessionData>;
    const nowSec = Math.floor(Date.now() / 1000);

    if (
      data &&
      typeof data === "object" &&
      typeof data.userId === "string" &&
      (data.role === "super_admin" || data.role === "business_admin") &&
      typeof data.exp === "number" &&
      Number.isFinite(data.exp) &&
      data.exp > nowSec
    ) {
      return data as SessionData;
    }
  } catch {
    // Reject malformed, expired, or tampered tokens
  }
  return null;
}

/**
 * Demo/dev accounts are strictly disabled when Supabase is configured in production,
 * and disabled by default in production unless explicitly opted in without Supabase.
 */
export function isDevAuthEnabled(): boolean {
  if (Boolean(process.env.DATABASE_URL?.trim() && /^mysqls?:\/\//i.test(process.env.DATABASE_URL.trim()))) {
    return false;
  }
  if (process.env.NODE_ENV === "production") {
    // Never allow dev/demo auth in production when Supabase is configured
    if (isSupabaseConfigured()) return false;
    return process.env.MEMSUBS_ENABLE_DEMO_AUTH === "true";
  }
  if (process.env.MEMSUBS_ENABLE_DEMO_AUTH === "false") return false;
  return true;
}

export function getDevAdminUsername(): string {
  return process.env.MEMSUBS_DEV_ADMIN_USERNAME || "admin";
}

export function getDevAdminPassword(): string {
  return process.env.MEMSUBS_DEV_ADMIN_PASSWORD || "admin123";
}

export function isDevAdminCredentials(username: string, password: string): boolean {
  if (!isDevAuthEnabled()) return false;
  const norm = username.trim().toLowerCase();
  const configuredUser = getDevAdminUsername().toLowerCase();
  const customEnvPass = process.env.MEMSUBS_DEV_ADMIN_PASSWORD?.trim();

  if (customEnvPass) {
    return norm === configuredUser && timingSafeStringEqual(password, customEnvPass);
  }

  return (
    norm === configuredUser &&
    (timingSafeStringEqual(password, "admin123") || timingSafeStringEqual(password, "admin"))
  );
}

export async function hasDevAuthSession(): Promise<boolean> {
  if (!isDevAuthEnabled()) return false;
  const session = await getActiveSession();
  return session !== null;
}

export async function getActiveSession(): Promise<SessionData | null> {
  if (!isDevAuthEnabled()) return null;
  const cookieStore = await cookies();
  const sessionToken = cookieStore.get(AUTH_SESSION_COOKIE)?.value;
  if (!sessionToken) return null;
  return deserializeSession(sessionToken);
}
