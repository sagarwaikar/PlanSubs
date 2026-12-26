import "server-only";

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { isMysqlConfigured } from "@/lib/db";
import {
  mysqlCreateBusinessAttendance,
  mysqlGetBusinessAttendanceConfig,
  mysqlGetPublicAttendanceBusinessByToken,
  mysqlListBusinessAttendance,
  mysqlSubmitQrAttendanceCheckIn,
  mysqlUpdateBusinessAttendance,
} from "@/lib/mysql-attendance-server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  findLocalBusinessIdByQrToken,
  getLocalBusinessAttendanceFeatures,
} from "@/lib/business-features-server";
import { isLocalMembershipPaused } from "@/lib/membership-pause-server";
import { DEMO_BUSINESSES } from "@/lib/dev-auth";
import { getLocalAdminBusinessById } from "@/lib/admin-server";
import { getLocalBusinessBranding } from "@/lib/business-branding-server";
import { sanitizeBrandTheme } from "@/lib/brand-themes";
import {
  resolveCurrentMembershipStatus,
} from "@/lib/membership-grace-period";
import type { BrandThemeConfig, Member, Membership } from "@/types";
import {
  DEFAULT_BUSINESS_TIMEZONE,
  getBusinessLocalDateString,
  getSafeTimezone,
} from "@/lib/attendance-utils";
import { verifyQrAttendanceGps } from "@/lib/attendance-gps";
import {
  allowLocalFallback,
  escapeIlikePattern,
  hashRateLimitKey,
  timingSafeStringEqual,
} from "@/lib/security";
import type { AttendanceAuditLog, AttendanceStatus, MemberAttendance } from "@/types";

function toFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = typeof value === "number" ? value : Number(value);
  return Number.isFinite(num) ? num : null;
}

export const VALID_ATTENDANCE_STATUSES: AttendanceStatus[] = [
  "present",
  "late",
  "absent",
  "leave",
];

// Known demo seed member-to-business ownership map for local fallback verification
// so cross-business member IDs are always rejected server-side even without Supabase.
const KNOWN_DEMO_MEMBER_OWNERSHIP: Record<string, string> = {
  "mem-1": "biz-1",
  "mem-2": "biz-1",
  "mem-3": "biz-1",
  "mem-4": "biz-1",
  "mem-5": "biz-1",
  "mem-6": "biz-1",
  "mem-7": "biz-1",
  "mem-8": "biz-1",
  "mem-9": "biz-1",
  "mem-10": "biz-1",
  "mem-biz2-1": "biz-2",
  "mem-biz2-2": "biz-2",
};

interface DemoMemberSeed {
  id: string;
  business_id: string;
  member_code: string;
  full_name: string;
  phone: string;
  date_of_birth?: string;
  status: "active" | "expiring_soon" | "grace_period" | "expired";
}

const KNOWN_DEMO_MEMBERS: DemoMemberSeed[] = [
  {
    id: "mem-1",
    business_id: "biz-1",
    member_code: "EF-101",
    full_name: "Rohit Sharma",
    phone: "+91 98765 00001",
    date_of_birth: "1994-04-30",
    status: "active",
  },
  {
    id: "mem-2",
    business_id: "biz-1",
    member_code: "EF-102",
    full_name: "Priya Venkatesh",
    phone: "+91 98765 00002",
    date_of_birth: "1996-08-14",
    status: "expiring_soon",
  },
  {
    id: "mem-3",
    business_id: "biz-1",
    member_code: "EF-103",
    full_name: "Ankit Verma",
    phone: "+91 98765 00003",
    date_of_birth: "1992-11-22",
    status: "grace_period",
  },
  {
    id: "mem-4",
    business_id: "biz-1",
    member_code: "EF-104",
    full_name: "Sneha Mukherjee",
    phone: "+91 98765 00004",
    date_of_birth: "1995-02-09",
    status: "expired",
  },
  {
    id: "mem-5",
    business_id: "biz-1",
    member_code: "EF-105",
    full_name: "Vikramaditya Nair",
    phone: "+91 98765 00005",
    date_of_birth: "1991-07-19",
    status: "active",
  },
  {
    id: "mem-6",
    business_id: "biz-1",
    member_code: "EF-106",
    full_name: "Kavita Deshmukh",
    phone: "+91 98765 00006",
    date_of_birth: "1990-09-18",
    status: "active",
  },
  {
    id: "mem-7",
    business_id: "biz-1",
    member_code: "EF-107",
    full_name: "Rohan Kulkarni",
    phone: "+91 98765 00007",
    date_of_birth: "1997-01-25",
    status: "expiring_soon",
  },
  {
    id: "mem-8",
    business_id: "biz-1",
    member_code: "EF-108",
    full_name: "Neha Kapoor",
    phone: "+91 98765 00008",
    date_of_birth: "1993-06-11",
    status: "active",
  },
  {
    id: "mem-10",
    business_id: "biz-1",
    member_code: "EF-110",
    full_name: "Zoya Khan",
    phone: "+91 98765 00010",
    date_of_birth: "1994-10-19",
    status: "grace_period",
  },
  {
    id: "mem-biz2-1",
    business_id: "biz-2",
    member_code: "AC-201",
    full_name: "Aarav Mehta",
    phone: "+91 98230 00011",
    date_of_birth: "2002-05-12",
    status: "active",
  },
];

// Bounded in-memory rate-limit buckets for local/dev fallback
const localRateLimitBuckets = new Map<string, { count: number; resetAt: number }>();

function consumeLocalRateLimit(key: string, maxRequests: number, windowSeconds: number): boolean {
  const now = Date.now();
  if (localRateLimitBuckets.size >= 5000) {
    for (const [k, v] of localRateLimitBuckets.entries()) {
      if (v.resetAt <= now) localRateLimitBuckets.delete(k);
    }
  }
  const existing = localRateLimitBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    localRateLimitBuckets.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
    return true;
  }
  if (existing.count >= maxRequests) {
    return false;
  }
  existing.count += 1;
  return true;
}

/**
 * Verifies the member's registered mobile number plus the last four digits of
 * that same number. The comparison is constant-time and remains server-side.
 */
function verifyMemberCheckInFactor(
  submittedCode: string,
  member: { phone?: string | null }
): boolean {
  const cleaned = submittedCode.trim().toUpperCase();
  if (cleaned.length !== 4) return false;
  const phoneDigits = normalizePhoneDigits(member.phone || "");
  return phoneDigits.length === 10 && timingSafeStringEqual(cleaned, phoneDigits.slice(-4));
}

function normalizePhoneDigits(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length > 10) return digits.slice(-10);
  return digits;
}

interface LocalAttendanceStoreData {
  records: MemberAttendance[];
  auditLogs: AttendanceAuditLog[];
  memberBusinessMap: Record<string, string>;
}

const LOCAL_DATA_DIR = path.join(process.cwd(), ".memsubs-local-data");
const LOCAL_ATTENDANCE_FILE = path.join(LOCAL_DATA_DIR, "attendance.json");

function readLocalStore(): LocalAttendanceStoreData {
  try {
    if (fs.existsSync(LOCAL_ATTENDANCE_FILE)) {
      const raw = fs.readFileSync(LOCAL_ATTENDANCE_FILE, "utf-8");
      const parsed = JSON.parse(raw) as Partial<LocalAttendanceStoreData>;
      return {
        records: Array.isArray(parsed.records) ? parsed.records : [],
        auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
        memberBusinessMap:
          parsed.memberBusinessMap && typeof parsed.memberBusinessMap === "object"
            ? { ...KNOWN_DEMO_MEMBER_OWNERSHIP, ...parsed.memberBusinessMap }
            : { ...KNOWN_DEMO_MEMBER_OWNERSHIP },
      };
    }
  } catch {
    // Fall back to empty real store
  }
  return {
    records: [],
    auditLogs: [],
    memberBusinessMap: { ...KNOWN_DEMO_MEMBER_OWNERSHIP },
  };
}

function writeLocalStore(data: LocalAttendanceStoreData) {
  try {
    if (!fs.existsSync(LOCAL_DATA_DIR)) {
      fs.mkdirSync(LOCAL_DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(LOCAL_ATTENDANCE_FILE, JSON.stringify(data, null, 2), "utf-8");
  } catch (err) {
    console.error("Failed to write local attendance store:", err);
  }
}

export function isValidIsoDate(val: unknown): val is string {
  return typeof val === "string" && /^\d{4}-\d{2}-\d{2}$/.test(val);
}

export function isValidAttendanceStatus(val: unknown): val is AttendanceStatus {
  return typeof val === "string" && VALID_ATTENDANCE_STATUSES.includes(val as AttendanceStatus);
}

export async function getBusinessAttendanceConfig(businessId: string, fallbackTimezone?: string) {
  if (isMysqlConfigured()) {
    return mysqlGetBusinessAttendanceConfig(businessId, fallbackTimezone);
  }
  const admin = createSupabaseAdminClient();
  if (admin) {
    const { data, error } = await admin
      .from("businesses")
      .select(
        "timezone, attendance_enabled, qr_attendance_enabled, manual_attendance_enabled, attendance_qr_token"
      )
      .eq("id", businessId)
      .maybeSingle();
    if (!error && data) {
      return {
        timezone: getSafeTimezone(data.timezone || fallbackTimezone),
        attendanceEnabled: data.attendance_enabled !== false,
        qrAttendanceEnabled: Boolean(data.qr_attendance_enabled),
        manualAttendanceEnabled: data.manual_attendance_enabled !== false,
        attendanceQrToken: String(data.attendance_qr_token || ""),
        usingSupabase: true,
      };
    }
  }
  const features = getLocalBusinessAttendanceFeatures(businessId, {
    attendanceEnabled: true,
    qrAttendanceEnabled: false,
    manualAttendanceEnabled: true,
  });
  return {
    timezone: getSafeTimezone(fallbackTimezone || DEFAULT_BUSINESS_TIMEZONE),
    attendanceEnabled: features.attendanceEnabled,
    qrAttendanceEnabled: features.qrAttendanceEnabled,
    manualAttendanceEnabled: features.manualAttendanceEnabled,
    attendanceQrToken: features.attendanceQrToken,
    usingSupabase: false,
  };
}

export async function getPublicAttendanceBusinessByToken(qrToken: string): Promise<{
  isOpen: boolean;
  reason?: "not_found" | "disabled" | "suspended";
  business?: {
    name: string;
    logo_url: string;
    timezone: string;
    brand_theme: BrandThemeConfig;
  };
}> {
  if (isMysqlConfigured()) {
    return mysqlGetPublicAttendanceBusinessByToken(qrToken);
  }
  const token = qrToken.trim();
  if (!token || token.length < 8) {
    return { isOpen: false, reason: "not_found" };
  }

  const admin = createSupabaseAdminClient();
  if (admin) {
    const { data, error } = await admin
      .from("businesses")
      .select(
        "id, name, logo_url, brand_theme, timezone, status, account_status, attendance_enabled, qr_attendance_enabled"
      )
      .eq("attendance_qr_token", token)
      .maybeSingle();

    if (error || !data) {
      return { isOpen: false, reason: "not_found" };
    }

    const suspended = data.account_status === "suspended" || data.status === "suspended";
    if (suspended) {
      return { isOpen: false, reason: "suspended" };
    }
    const brandTheme = sanitizeBrandTheme(data.brand_theme);
    if (data.attendance_enabled === false || !data.qr_attendance_enabled) {
      return {
        isOpen: false,
        reason: "disabled",
      };
    }
    return {
      isOpen: true,
      business: {
        name: String(data.name || ""),
        logo_url: String(data.logo_url || ""),
        timezone: getSafeTimezone(data.timezone),
        brand_theme: brandTheme,
      },
    };
  }

  if (!allowLocalFallback()) {
    return { isOpen: false, reason: "not_found" };
  }

  // Local dev fallback only (never reachable when Supabase is configured)
  const bizId = findLocalBusinessIdByQrToken(token);
  if (!bizId) {
    return { isOpen: false, reason: "not_found" };
  }

  const adminBiz = getLocalAdminBusinessById(bizId);
  const demoBiz = DEMO_BUSINESSES[bizId];
  const localBranding = getLocalBusinessBranding(bizId);
  const name = localBranding?.name || adminBiz?.name || demoBiz?.name;
  if (!name) {
    return { isOpen: false, reason: "not_found" };
  }
  const logoUrl = localBranding?.logo_url ?? adminBiz?.logo_url ?? demoBiz?.logo_url ?? "";
  const timezone = getSafeTimezone(localBranding?.timezone || adminBiz?.timezone || demoBiz?.timezone);
  const brandTheme = sanitizeBrandTheme(localBranding?.brand_theme);
  const suspended =
    adminBiz?.account_status === "suspended" ||
    adminBiz?.status === "suspended" ||
    demoBiz?.status === "suspended";

  if (suspended) {
    return { isOpen: false, reason: "suspended" };
  }

  const features = getLocalBusinessAttendanceFeatures(bizId);
  if (!features.attendanceEnabled || !features.qrAttendanceEnabled) {
    return {
      isOpen: false,
      reason: "disabled",
      business: { name, logo_url: logoUrl, timezone, brand_theme: brandTheme },
    };
  }

  return {
    isOpen: true,
    business: { name, logo_url: logoUrl, timezone, brand_theme: brandTheme },
  };
}

export async function submitQrAttendanceCheckIn(params: {
  qrToken: string;
  phone: string;
  pin: string;
  ipAddress: string;
  latitude: number;
  longitude: number;
  accuracy: number;
}): Promise<
  | {
      ok: true;
      memberName: string;
      checkInTime: string;
      attendanceDate: string;
      businessName: string;
      timezone: string;
    }
  | {
      ok: false;
      statusCode: number;
      error: string;
      alreadyCheckedIn?: boolean;
      checkInTime?: string | null;
      memberName?: string;
    }
> {
  if (isMysqlConfigured()) {
    return mysqlSubmitQrAttendanceCheckIn(params);
  }
  const token = params.qrToken.trim();
  const phoneDigits = normalizePhoneDigits(params.phone);

  if (!token || token.length < 8) {
    return { ok: false, statusCode: 404, error: "This QR check-in link is invalid or has expired." };
  }

  const verificationInput = params.pin.trim();
  if (phoneDigits.length < 10 || verificationInput.length !== 4) {
    return {
      ok: false,
      statusCode: 400,
      error: "Enter your 10-digit registered mobile number and the last 4 digits of that number.",
    };
  }

  const admin = createSupabaseAdminClient();
  const safeIpHash = hashRateLimitKey(`qr-ip:${params.ipAddress || "unknown"}`);

  // Rate limit per IP (10 attempts per 10 minutes) — matches SQL signature & fails CLOSED
  if (admin) {
    const { data: ipAllowed, error: ipRateError } = await admin.rpc(
      "consume_qr_attendance_rate_limit",
      {
        p_rate_key: `ip:${safeIpHash}`,
        p_max_attempts: 10,
        p_window_minutes: 10,
      }
    );
    if (ipRateError) {
      return {
        ok: false,
        statusCode: 503,
        error: "Check-in service is temporarily unavailable. Please check in at the front desk.",
      };
    }
    if (ipAllowed !== true) {
      return {
        ok: false,
        statusCode: 429,
        error: "Too many check-in attempts. Please wait a few minutes and try again.",
      };
    }
  } else if (!consumeLocalRateLimit(`ip:${safeIpHash}`, 10, 600)) {
    return {
      ok: false,
      statusCode: 429,
      error: "Too many check-in attempts. Please wait a few minutes and try again.",
    };
  }

  // Resolve business strictly from opaque QR token
  let businessId = "";
  let businessName = "";
  let timezone = DEFAULT_BUSINESS_TIMEZONE;
  let gracePeriodEnabled = false;
  let gracePeriodEnabledAt: string | null = null;
  let businessLatitude: number | null = null;
  let businessLongitude: number | null = null;

  if (admin) {
    const { data: biz, error: bizError } = await admin
      .from("businesses")
      .select(
        "id, name, timezone, status, account_status, attendance_enabled, qr_attendance_enabled, attendance_latitude, attendance_longitude, grace_period_enabled, grace_period_enabled_at"
      )
      .eq("attendance_qr_token", token)
      .maybeSingle();

    if (bizError) {
      return {
        ok: false,
        statusCode: 503,
        error: "Check-in service is temporarily unavailable. Please try again shortly.",
      };
    }
    if (!biz) {
      return { ok: false, statusCode: 404, error: "This QR check-in link is invalid or has expired." };
    }
    if (biz.account_status === "suspended" || biz.status === "suspended") {
      return {
        ok: false,
        statusCode: 403,
        error: "Check-in is currently unavailable for this business.",
      };
    }
    if (biz.attendance_enabled === false || !biz.qr_attendance_enabled) {
      return {
        ok: false,
        statusCode: 403,
        error: "QR attendance is currently disabled for this business.",
      };
    }
    businessId = biz.id;
    businessName = biz.name;
    timezone = getSafeTimezone(biz.timezone);
    gracePeriodEnabled = biz.grace_period_enabled === true;
    gracePeriodEnabledAt =
      typeof biz.grace_period_enabled_at === "string" ? biz.grace_period_enabled_at : null;
    businessLatitude = toFiniteNumber(biz.attendance_latitude);
    businessLongitude = toFiniteNumber(biz.attendance_longitude);
  } else {
    if (!allowLocalFallback()) {
      return { ok: false, statusCode: 503, error: "Check-in service is unavailable." };
    }
    const resolvedId = findLocalBusinessIdByQrToken(token);
    if (!resolvedId) {
      return { ok: false, statusCode: 404, error: "This QR check-in link is invalid or has expired." };
    }
    const adminBiz = getLocalAdminBusinessById(resolvedId);
    const demoBiz = DEMO_BUSINESSES[resolvedId];
    const localBranding = getLocalBusinessBranding(resolvedId);
    const suspended =
      adminBiz?.account_status === "suspended" ||
      adminBiz?.status === "suspended" ||
      demoBiz?.status === "suspended";
    if (suspended) {
      return {
        ok: false,
        statusCode: 403,
        error: "Check-in is currently unavailable for this business.",
      };
    }
    const features = getLocalBusinessAttendanceFeatures(resolvedId);
    if (!features.attendanceEnabled || !features.qrAttendanceEnabled) {
      return {
        ok: false,
        statusCode: 403,
        error: "QR attendance is currently disabled for this business.",
      };
    }
    businessId = resolvedId;
    businessName = adminBiz?.name || demoBiz?.name || "Business";
    timezone = getSafeTimezone(adminBiz?.timezone || demoBiz?.timezone);
    gracePeriodEnabled = adminBiz?.grace_period_enabled === true;
    gracePeriodEnabledAt = adminBiz?.grace_period_enabled_at ?? null;
    businessLatitude = toFiniteNumber(localBranding?.attendance_latitude ?? adminBiz?.attendance_latitude);
    businessLongitude = toFiniteNumber(localBranding?.attendance_longitude ?? adminBiz?.attendance_longitude);
  }

  const gpsVerification = verifyQrAttendanceGps({
    reading: {
      latitude: params.latitude,
      longitude: params.longitude,
      accuracy: params.accuracy,
    },
    businessLatitude,
    businessLongitude,
  });
  if (!gpsVerification.ok) {
    return { ok: false, statusCode: 403, error: gpsVerification.error };
  }
  const gpsDistanceMetres = gpsVerification.distanceMetres;

  // Per-phone brute-force protection (5 attempts / 15 min) — enforced in BOTH Supabase & local modes
  const phoneHash = hashRateLimitKey(`qr-phone:${businessId}:${phoneDigits}`);
  const genericMismatch =
    "Could not verify member details. Check your registered mobile number and 4-digit PIN, or contact the front desk.";

  if (admin) {
    const { data: phoneAllowed, error: phoneRateError } = await admin.rpc(
      "consume_qr_attendance_rate_limit",
      {
        p_rate_key: `phone:${phoneHash}`,
        p_max_attempts: 5,
        p_window_minutes: 15,
      }
    );
    if (phoneRateError) {
      return {
        ok: false,
        statusCode: 503,
        error: "Check-in service is temporarily unavailable. Please check in at the front desk.",
      };
    }
    if (phoneAllowed !== true) {
      return {
        ok: false,
        statusCode: 429,
        error: "Too many check-in attempts for this number. Please ask the front desk for assistance.",
      };
    }
  } else if (!consumeLocalRateLimit(`phone:${phoneHash}`, 5, 900)) {
    return {
      ok: false,
      statusCode: 429,
      error: "Too many check-in attempts for this number. Please ask the front desk for assistance.",
    };
  }

  const attendanceDate = getBusinessLocalDateString(new Date(), timezone);
  const nowIso = new Date().toISOString();

  // Supabase lookup & insert
  if (admin) {
    // Match formatted phone numbers cleanly using last 4 digits suffix + full digit normalization
    const { data: candidates, error: lookupError } = await admin
      .from("members")
      .select("id, business_id, full_name, member_code, phone, date_of_birth, status, lifecycle_status")
      .eq("business_id", businessId)
      .ilike("phone", `%${escapeIlikePattern(phoneDigits.slice(-4))}%`)
      .limit(200);

    if (lookupError) {
      return {
        ok: false,
        statusCode: 503,
        error: "Could not verify attendance right now. Please try again.",
      };
    }

    const matched = (candidates ?? []).find(
      (m: { phone: string; lifecycle_status?: string }) =>
        m.lifecycle_status !== "archived" &&
        normalizePhoneDigits(m.phone || "") === phoneDigits
    );

    if (!matched || !verifyMemberCheckInFactor(verificationInput, matched)) {
      return { ok: false, statusCode: 401, error: genericMismatch };
    }

    const { data: latestMembership, error: membershipError } = await admin
      .from("memberships")
      .select("start_date,end_date,grace_until_date,status,created_at,data_source")
      .eq("business_id", businessId)
      .eq("member_id", matched.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (membershipError) {
      return {
        ok: false,
        statusCode: 503,
        error: "Could not verify membership status right now. Please try again.",
      };
    }
    const effectiveStatus = resolveCurrentMembershipStatus({
      memberStatus: matched.status as Member["status"],
      membership: latestMembership
        ? {
            start_date: String(latestMembership.start_date || ""),
            end_date: String(latestMembership.end_date || ""),
            grace_until_date: String(latestMembership.grace_until_date || ""),
            created_at: String(latestMembership.created_at || ""),
            data_source: latestMembership.data_source === "import" ? "import" : "manual",
            status: latestMembership.status as Membership["status"],
          }
        : undefined,
      today: attendanceDate,
      gracePeriodEnabled,
      gracePeriodEnabledAt,
    });

    if (effectiveStatus === "paused") {
      return {
        ok: false,
        statusCode: 403,
        error: "Membership is paused. Please contact the front desk for assistance.",
      };
    }

    if (effectiveStatus === "expired" || effectiveStatus === "inactive") {
      return {
        ok: false,
        statusCode: 403,
        error: "Membership is not active. Please contact the front desk for assistance.",
      };
    }

    const { data: existing } = await admin
      .from("member_attendance")
      .select("id, check_in_time, status")
      .eq("business_id", businessId)
      .eq("member_id", matched.id)
      .eq("attendance_date", attendanceDate)
      .maybeSingle();

    if (existing) {
      return {
        ok: false,
        statusCode: 409,
        alreadyCheckedIn: true,
        error: "You have already checked in today.",
      };
    }

    const { data: inserted, error: insertError } = await admin
      .from("member_attendance")
      .insert({
        business_id: businessId,
        member_id: matched.id,
        attendance_date: attendanceDate,
        check_in_time: nowIso,
        check_out_time: null,
        status: "present",
        source: "qr",
        gps_verification_status: "verified",
        gps_distance_m: gpsDistanceMetres,
        gps_accuracy_m: params.accuracy,
        gps_verified_at: nowIso,
        notes: "Self check-in via Business QR",
        recorded_by_user_id: null,
        recorded_by_name: "Member QR Check-In",
      })
      .select("*")
      .single();

    if (insertError) {
      if (insertError.code === "23505") {
        return {
          ok: false,
          statusCode: 409,
          alreadyCheckedIn: true,
          error: "You have already checked in today.",
        };
      }
      return { ok: false, statusCode: 500, error: "Could not complete check-in. Please try again." };
    }

    await admin.from("member_attendance_audit_logs").insert({
      business_id: businessId,
      attendance_id: inserted.id,
      member_id: matched.id,
      action: "check_in",
      previous_status: null,
      new_status: "present",
      previous_check_in_time: null,
      new_check_in_time: nowIso,
      reason: "Member QR Check-In",
      performed_by_user_id: null,
      performed_by_name: "Member QR Check-In",
    });

    await admin.from("activity_logs").insert({
      business_id: businessId,
      user_name: "Member QR Check-In",
      entity_type: "attendance",
      entity_id: inserted.id,
      action: "QR Attendance Check-In",
      description: `${matched.full_name} (${matched.member_code}) checked in via QR on ${attendanceDate}`,
    });

    return {
      ok: true,
      memberName: matched.full_name,
      checkInTime: nowIso,
      attendanceDate,
      businessName,
      timezone,
    };
  }

  if (!allowLocalFallback()) {
    return {
      ok: false,
      statusCode: 503,
      error: "Attendance verification service is unavailable. Please try again later.",
    };
  }

  // Local dev fallback
  const matched = KNOWN_DEMO_MEMBERS.find(
    (m) => m.business_id === businessId && normalizePhoneDigits(m.phone) === phoneDigits
  );

  if (!matched || !verifyMemberCheckInFactor(verificationInput, matched)) {
    return { ok: false, statusCode: 401, error: genericMismatch };
  }

  if (isLocalMembershipPaused(businessId, matched.id)) {
    return {
      ok: false,
      statusCode: 403,
      error: "Membership is paused. Please contact the front desk for assistance.",
    };
  }

  if (
    matched.status === "expired" ||
    (matched.status === "grace_period" && !gracePeriodEnabled)
  ) {
    return {
      ok: false,
      statusCode: 403,
      error: "Membership is not active. Please contact the front desk for assistance.",
    };
  }

  const local = readLocalStore();
  const existing = local.records.find(
    (r) =>
      r.business_id === businessId &&
      r.member_id === matched.id &&
      r.attendance_date === attendanceDate
  );

  if (existing) {
    return {
      ok: false,
      statusCode: 409,
      alreadyCheckedIn: true,
      error: "You have already checked in today.",
    };
  }

  const record: MemberAttendance = {
    id: `att-${crypto.randomUUID()}`,
    business_id: businessId,
    member_id: matched.id,
    member_name: matched.full_name,
    member_code: matched.member_code,
    attendance_date: attendanceDate,
    check_in_time: nowIso,
    check_out_time: null,
    status: "present",
    source: "qr",
    gps_verification_status: "verified",
    gps_distance_m: gpsDistanceMetres,
    gps_accuracy_m: params.accuracy,
    gps_verified_at: nowIso,
    notes: "Self check-in via Business QR",
    recorded_by_user_id: null,
    recorded_by_name: "Member QR Check-In",
    updated_by_user_id: null,
    updated_by_name: null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const auditLog: AttendanceAuditLog = {
    id: `attlog-${crypto.randomUUID()}`,
    business_id: businessId,
    attendance_id: record.id,
    member_id: matched.id,
    action: "check_in",
    previous_status: null,
    new_status: "present",
    previous_check_in_time: null,
    new_check_in_time: nowIso,
    previous_check_out_time: null,
    new_check_out_time: null,
    reason: "Member QR Check-In",
    performed_by_user_id: null,
    performed_by_name: "Member QR Check-In",
    created_at: nowIso,
  };

  local.records.unshift(record);
  local.auditLogs.unshift(auditLog);
  writeLocalStore(local);

  return {
    ok: true,
    memberName: matched.full_name,
    checkInTime: nowIso,
    attendanceDate,
    businessName,
    timezone,
  };
}

export async function listBusinessAttendance(params: {
  businessId: string;
  timezone?: string;
  memberId?: string | null;
  date?: string | null;
  from?: string | null;
  to?: string | null;
  status?: string | null;
  includeLogs?: boolean;
}) {
  if (isMysqlConfigured()) {
    return mysqlListBusinessAttendance(params);
  }
  const { businessId, memberId, date, from, to, status, includeLogs } = params;
  const tz = getSafeTimezone(params.timezone);
  const todayDate = getBusinessLocalDateString(new Date(), tz);
  const admin = createSupabaseAdminClient();

  if (admin) {
    let query = admin
      .from("member_attendance")
      .select(
        "id,business_id,member_id,attendance_date,check_in_time,check_out_time,status,source,gps_verification_status,gps_distance_m,gps_accuracy_m,gps_verified_at,notes,recorded_by_user_id,recorded_by_name,updated_by_user_id,updated_by_name,created_at,updated_at,members!inner(full_name,member_code)"
      )
      .eq("business_id", businessId)
      .order("attendance_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(1000);

    if (memberId) query = query.eq("member_id", memberId);
    if (date && isValidIsoDate(date)) query = query.eq("attendance_date", date);
    if (from && isValidIsoDate(from)) query = query.gte("attendance_date", from);
    if (to && isValidIsoDate(to)) query = query.lte("attendance_date", to);
    if (status && isValidAttendanceStatus(status)) query = query.eq("status", status);

    const { data, error } = await query;

    if (!error && data) {
      const records: MemberAttendance[] = data.map((row: Record<string, unknown>) => {
        const mem = row.members as { full_name?: string; member_code?: string } | null;
        return {
          id: String(row.id),
          business_id: String(row.business_id),
          member_id: String(row.member_id),
          member_name: mem?.full_name,
          member_code: mem?.member_code,
          attendance_date: String(row.attendance_date),
          check_in_time: (row.check_in_time as string | null) ?? null,
          check_out_time: (row.check_out_time as string | null) ?? null,
          status: row.status as AttendanceStatus,
          source: (row.source as "manual" | "qr") || "manual",
          gps_verification_status: (row.gps_verification_status as "verified" | null) ?? null,
          gps_distance_m: typeof row.gps_distance_m === "number" ? row.gps_distance_m : null,
          gps_accuracy_m: typeof row.gps_accuracy_m === "number" ? row.gps_accuracy_m : null,
          gps_verified_at: (row.gps_verified_at as string | null) ?? null,
          notes: (row.notes as string | null) ?? null,
          recorded_by_user_id: (row.recorded_by_user_id as string | null) ?? null,
          recorded_by_name: String(row.recorded_by_name || "Business Admin"),
          updated_by_user_id: (row.updated_by_user_id as string | null) ?? null,
          updated_by_name: (row.updated_by_name as string | null) ?? null,
          created_at: String(row.created_at),
          updated_at: String(row.updated_at),
        };
      });

      const { data: todayRows } = await admin
        .from("member_attendance")
        .select("status")
        .eq("business_id", businessId)
        .eq("attendance_date", todayDate);

      const todaySummary = computeStatusCounts(
        (todayRows ?? []).map((r: { status: string }) => r.status as AttendanceStatus)
      );

      let auditLogs: AttendanceAuditLog[] = [];
      if (includeLogs) {
        let logQuery = admin
          .from("member_attendance_audit_logs")
          .select("*")
          .eq("business_id", businessId)
          .order("created_at", { ascending: false })
          .limit(200);
        if (memberId) logQuery = logQuery.eq("member_id", memberId);
        const { data: logsData } = await logQuery;
        if (logsData) auditLogs = logsData as AttendanceAuditLog[];
      }

      return {
        records,
        auditLogs,
        todayDate,
        timezone: tz,
        todaySummary,
      };
    }
  }

  // Local dev/demo fallback store (strictly tenant-scoped, zero fabricated records)
  const local = readLocalStore();
  if (memberId) {
    const owner = local.memberBusinessMap[memberId];
    if (owner && owner !== businessId) {
      throw Object.assign(new Error("Cross-business member attendance access is forbidden."), {
        statusCode: 403,
      });
    }
  }

  const businessRecords = local.records.filter((r) => r.business_id === businessId);
  const filtered = businessRecords
    .filter((r) => {
      if (memberId && r.member_id !== memberId) return false;
      if (date && isValidIsoDate(date) && r.attendance_date !== date) return false;
      if (from && isValidIsoDate(from) && r.attendance_date < from) return false;
      if (to && isValidIsoDate(to) && r.attendance_date > to) return false;
      if (status && isValidAttendanceStatus(status) && r.status !== status) return false;
      return true;
    })
    .sort((a, b) => {
      if (a.attendance_date !== b.attendance_date) {
        return a.attendance_date < b.attendance_date ? 1 : -1;
      }
      return a.created_at < b.created_at ? 1 : -1;
    });

  const todaySummary = computeStatusCounts(
    businessRecords.filter((r) => r.attendance_date === todayDate).map((r) => r.status)
  );

  const auditLogs = includeLogs
    ? local.auditLogs
        .filter((log) => log.business_id === businessId && (!memberId || log.member_id === memberId))
        .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
    : [];

  return {
    records: filtered,
    auditLogs,
    todayDate,
    timezone: tz,
    todaySummary,
  };
}

export async function createBusinessAttendance(params: {
  businessId: string;
  userId: string;
  userName: string;
  timezone?: string;
  memberId: string;
  memberName?: string;
  memberCode?: string;
  membershipBusinessId?: string;
  status: AttendanceStatus;
  attendanceDate?: string;
  notes?: string;
}): Promise<
  | { ok: true; record: MemberAttendance; auditLog: AttendanceAuditLog }
  | { ok: false; statusCode: number; error: string; duplicate?: boolean; existingRecord?: MemberAttendance }
> {
  if (isMysqlConfigured()) {
    return mysqlCreateBusinessAttendance(params);
  }
  const {
    businessId,
    userId,
    userName,
    memberId,
    memberName,
    memberCode,
    membershipBusinessId,
    status,
    notes,
  } = params;

  if (!memberId || typeof memberId !== "string" || !memberId.trim()) {
    return { ok: false, statusCode: 400, error: "Valid Member ID is required." };
  }

  if (membershipBusinessId && membershipBusinessId !== businessId) {
    return {
      ok: false,
      statusCode: 403,
      error: "Membership does not belong to your business.",
    };
  }

  const tz = getSafeTimezone(params.timezone);
  const attendanceDate =
    params.attendanceDate && isValidIsoDate(params.attendanceDate)
      ? params.attendanceDate
      : getBusinessLocalDateString(new Date(), tz);
  const nowIso = new Date().toISOString();
  const checkInTime = status === "present" || status === "late" ? nowIso : null;
  const cleanNotes = typeof notes === "string" ? notes.trim().slice(0, 500) || null : null;

  const admin = createSupabaseAdminClient();
  if (!admin && isLocalMembershipPaused(businessId, memberId)) {
    return {
      ok: false,
      statusCode: 403,
      error: "Membership is paused. Attendance cannot be recorded until it is resumed.",
    };
  }
  if (admin) {
    const { data: memberRow, error: memberError } = await admin
      .from("members")
      .select("id,business_id,full_name,member_code,status")
      .eq("id", memberId)
      .maybeSingle();

    if (!memberError) {
      if (!memberRow) {
        return { ok: false, statusCode: 404, error: "Member record not found." };
      }
      if (memberRow.business_id !== businessId) {
        return {
          ok: false,
          statusCode: 403,
          error: "Cross-business attendance access is not permitted.",
        };
      }
      if (memberRow.status === "paused") {
        return {
          ok: false,
          statusCode: 403,
          error: "Membership is paused. Attendance cannot be recorded until it is resumed.",
        };
      }

      const { data: membershipRow } = await admin
        .from("memberships")
        .select("id,business_id")
        .eq("member_id", memberId)
        .eq("business_id", businessId)
        .limit(1)
        .maybeSingle();

      if (!membershipRow) {
        const { data: otherBizMembership } = await admin
          .from("memberships")
          .select("id")
          .eq("member_id", memberId)
          .neq("business_id", businessId)
          .limit(1)
          .maybeSingle();
        if (otherBizMembership) {
          return {
            ok: false,
            statusCode: 403,
            error: "Membership ownership validation failed.",
          };
        }
      }

      const { data: existing } = await admin
        .from("member_attendance")
        .select("*")
        .eq("business_id", businessId)
        .eq("member_id", memberId)
        .eq("attendance_date", attendanceDate)
        .maybeSingle();

      if (existing) {
        return {
          ok: false,
          statusCode: 409,
          duplicate: true,
          error: `Attendance is already recorded for ${memberRow.full_name} on ${attendanceDate}.`,
          existingRecord: {
            ...(existing as MemberAttendance),
            member_name: memberRow.full_name,
            member_code: memberRow.member_code,
          },
        };
      }

      const { data: inserted, error: insertError } = await admin
        .from("member_attendance")
        .insert({
          business_id: businessId,
          member_id: memberId,
          attendance_date: attendanceDate,
          check_in_time: checkInTime,
          check_out_time: null,
          status,
          source: "manual",
          notes: cleanNotes,
          recorded_by_user_id: userId,
          recorded_by_name: userName,
        })
        .select("*")
        .single();

      if (insertError) {
        if (insertError.code === "23505") {
          const { data: raceExisting } = await admin
            .from("member_attendance")
            .select("*")
            .eq("business_id", businessId)
            .eq("member_id", memberId)
            .eq("attendance_date", attendanceDate)
            .maybeSingle();
          return {
            ok: false,
            statusCode: 409,
            duplicate: true,
            error: `Attendance is already recorded for ${memberRow.full_name} on ${attendanceDate}.`,
            existingRecord: raceExisting
              ? {
                  ...(raceExisting as MemberAttendance),
                  member_name: memberRow.full_name,
                  member_code: memberRow.member_code,
                }
              : undefined,
          };
        }
        return { ok: false, statusCode: 500, error: "Could not save attendance record." };
      }

      const action = status === "present" || status === "late" ? "check_in" : "manual_entry";
      const { data: auditInserted } = await admin
        .from("member_attendance_audit_logs")
        .insert({
          business_id: businessId,
          attendance_id: inserted.id,
          member_id: memberId,
          action,
          previous_status: null,
          new_status: status,
          previous_check_in_time: null,
          new_check_in_time: checkInTime,
          reason: cleanNotes,
          performed_by_user_id: userId,
          performed_by_name: userName,
        })
        .select("*")
        .maybeSingle();

      await admin.from("activity_logs").insert({
        business_id: businessId,
        user_name: userName,
        entity_type: "attendance",
        entity_id: inserted.id,
        action: action === "check_in" ? `Attendance Check-In (${status})` : `Attendance Marked (${status})`,
        description: `${memberRow.full_name} (${memberRow.member_code}) marked ${status} for ${attendanceDate}`,
      });

      return {
        ok: true,
        record: {
          ...(inserted as MemberAttendance),
          member_name: memberRow.full_name,
          member_code: memberRow.member_code,
        },
        auditLog: auditInserted as AttendanceAuditLog,
      };
    }
  }

  // Local dev/demo fallback store
  const local = readLocalStore();
  const knownOwner = local.memberBusinessMap[memberId];
  if (knownOwner && knownOwner !== businessId) {
    return {
      ok: false,
      statusCode: 403,
      error: "Cross-business attendance access is not permitted.",
    };
  }
  if (!knownOwner) {
    local.memberBusinessMap[memberId] = businessId;
  }

  const existing = local.records.find(
    (r) =>
      r.business_id === businessId &&
      r.member_id === memberId &&
      r.attendance_date === attendanceDate
  );

  if (existing) {
    return {
      ok: false,
      statusCode: 409,
      duplicate: true,
      error: `Attendance is already recorded for ${existing.member_name || memberName || "this member"} on ${attendanceDate}.`,
      existingRecord: existing,
    };
  }

  const record: MemberAttendance = {
    id: `att-${crypto.randomUUID()}`,
    business_id: businessId,
    member_id: memberId,
    member_name: memberName?.trim() || undefined,
    member_code: memberCode?.trim() || undefined,
    attendance_date: attendanceDate,
    check_in_time: checkInTime,
    check_out_time: null,
    status,
    source: "manual",
    notes: cleanNotes,
    recorded_by_user_id: userId,
    recorded_by_name: userName,
    updated_by_user_id: null,
    updated_by_name: null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const action: AttendanceAuditLog["action"] =
    status === "present" || status === "late" ? "check_in" : "manual_entry";

  const auditLog: AttendanceAuditLog = {
    id: `attlog-${crypto.randomUUID()}`,
    business_id: businessId,
    attendance_id: record.id,
    member_id: memberId,
    action,
    previous_status: null,
    new_status: status,
    previous_check_in_time: null,
    new_check_in_time: checkInTime,
    previous_check_out_time: null,
    new_check_out_time: null,
    reason: cleanNotes,
    performed_by_user_id: userId,
    performed_by_name: userName,
    created_at: nowIso,
  };

  local.records.unshift(record);
  local.auditLogs.unshift(auditLog);
  writeLocalStore(local);

  return { ok: true, record, auditLog };
}

export async function updateBusinessAttendance(params: {
  attendanceId: string;
  businessId: string;
  userId: string;
  userName: string;
  actionType: "check_out" | "correction";
  status?: AttendanceStatus;
  checkInTime?: string | null;
  checkOutTime?: string | null;
  notes?: string | null;
  correctionReason?: string;
}): Promise<
  | { ok: true; record: MemberAttendance; auditLog: AttendanceAuditLog }
  | { ok: false; statusCode: number; error: string }
> {
  if (isMysqlConfigured()) {
    return mysqlUpdateBusinessAttendance(params);
  }
  const {
    attendanceId,
    businessId,
    userId,
    userName,
    actionType,
    status,
    checkInTime,
    checkOutTime,
    notes,
    correctionReason,
  } = params;

  const nowIso = new Date().toISOString();
  const cleanReason =
    typeof correctionReason === "string" ? correctionReason.trim().slice(0, 400) || null : null;

  if (actionType === "correction" && !cleanReason) {
    return {
      ok: false,
      statusCode: 400,
      error: "Please provide a brief reason for this attendance correction.",
    };
  }

  const admin = createSupabaseAdminClient();
  if (admin) {
    const { data: existing, error: fetchError } = await admin
      .from("member_attendance")
      .select("*, members!inner(full_name,member_code)")
      .eq("id", attendanceId)
      .maybeSingle();

    if (!fetchError) {
      if (!existing) {
        return { ok: false, statusCode: 404, error: "Attendance record not found." };
      }
      if (existing.business_id !== businessId) {
        return {
          ok: false,
          statusCode: 403,
          error: "Cross-business attendance modification is not permitted.",
        };
      }

      const nextStatus: AttendanceStatus = status || (existing.status as AttendanceStatus);
      const nextCheckIn =
        actionType === "check_out"
          ? existing.check_in_time
          : checkInTime !== undefined
            ? checkInTime
            : nextStatus === "absent" || nextStatus === "leave"
              ? null
              : existing.check_in_time || nowIso;
      const nextCheckOut =
        actionType === "check_out"
          ? checkOutTime || nowIso
          : checkOutTime !== undefined
            ? checkOutTime
            : nextStatus === "absent" || nextStatus === "leave"
              ? null
              : existing.check_out_time;

      if (
        nextCheckIn &&
        nextCheckOut &&
        new Date(nextCheckOut).getTime() < new Date(nextCheckIn).getTime()
      ) {
        return {
          ok: false,
          statusCode: 400,
          error: "Check-out time cannot be earlier than check-in time.",
        };
      }

      const nextNotes =
        notes !== undefined ? (notes ? notes.trim().slice(0, 500) : null) : existing.notes;

      const { data: updated, error: updateError } = await admin
        .from("member_attendance")
        .update({
          status: nextStatus,
          check_in_time: nextCheckIn,
          check_out_time: nextCheckOut,
          notes: nextNotes,
          updated_by_user_id: userId,
          updated_by_name: userName,
        })
        .eq("id", attendanceId)
        .eq("business_id", businessId)
        .select("*")
        .single();

      if (updateError || !updated) {
        return { ok: false, statusCode: 500, error: "Could not update attendance record." };
      }

      const mem = existing.members as { full_name?: string; member_code?: string } | null;

      const { data: auditInserted } = await admin
        .from("member_attendance_audit_logs")
        .insert({
          business_id: businessId,
          attendance_id: attendanceId,
          member_id: existing.member_id,
          action: actionType,
          previous_status: existing.status,
          new_status: nextStatus,
          previous_check_in_time: existing.check_in_time,
          new_check_in_time: nextCheckIn,
          previous_check_out_time: existing.check_out_time,
          new_check_out_time: nextCheckOut,
          reason: cleanReason || (actionType === "check_out" ? "Manual check-out recorded" : null),
          performed_by_user_id: userId,
          performed_by_name: userName,
        })
        .select("*")
        .maybeSingle();

      await admin.from("activity_logs").insert({
        business_id: businessId,
        user_name: userName,
        entity_type: "attendance",
        entity_id: attendanceId,
        action: actionType === "check_out" ? "Attendance Check-Out" : "Attendance Corrected",
        description:
          actionType === "check_out"
            ? `Recorded check-out for ${mem?.full_name || "member"} on ${existing.attendance_date}`
            : `Corrected ${mem?.full_name || "member"} (${existing.attendance_date}) from ${existing.status} to ${nextStatus}. Reason: ${cleanReason}`,
      });

      return {
        ok: true,
        record: {
          ...(updated as MemberAttendance),
          member_name: mem?.full_name,
          member_code: mem?.member_code,
        },
        auditLog: auditInserted as AttendanceAuditLog,
      };
    }
  }

  // Local dev/demo fallback store
  const local = readLocalStore();
  const idx = local.records.findIndex((r) => r.id === attendanceId);
  if (idx === -1) {
    return { ok: false, statusCode: 404, error: "Attendance record not found." };
  }

  const existing = local.records[idx];
  if (existing.business_id !== businessId) {
    return {
      ok: false,
      statusCode: 403,
      error: "Cross-business attendance modification is not permitted.",
    };
  }

  const nextStatus: AttendanceStatus = status || existing.status;
  const nextCheckIn =
    actionType === "check_out"
      ? existing.check_in_time
      : checkInTime !== undefined
        ? checkInTime
        : nextStatus === "absent" || nextStatus === "leave"
          ? null
          : existing.check_in_time || nowIso;
  const nextCheckOut =
    actionType === "check_out"
      ? checkOutTime || nowIso
      : checkOutTime !== undefined
        ? checkOutTime
        : nextStatus === "absent" || nextStatus === "leave"
          ? null
          : existing.check_out_time;

  if (
    nextCheckIn &&
    nextCheckOut &&
    new Date(nextCheckOut).getTime() < new Date(nextCheckIn).getTime()
  ) {
    return {
      ok: false,
      statusCode: 400,
      error: "Check-out time cannot be earlier than check-in time.",
    };
  }

  const nextNotes =
    notes !== undefined ? (notes ? notes.trim().slice(0, 500) : null) : existing.notes ?? null;

  const updated: MemberAttendance = {
    ...existing,
    status: nextStatus,
    check_in_time: nextCheckIn,
    check_out_time: nextCheckOut,
    notes: nextNotes,
    updated_by_user_id: userId,
    updated_by_name: userName,
    updated_at: nowIso,
  };

  const auditLog: AttendanceAuditLog = {
    id: `attlog-${crypto.randomUUID()}`,
    business_id: businessId,
    attendance_id: attendanceId,
    member_id: existing.member_id,
    action: actionType,
    previous_status: existing.status,
    new_status: nextStatus,
    previous_check_in_time: existing.check_in_time,
    new_check_in_time: nextCheckIn,
    previous_check_out_time: existing.check_out_time,
    new_check_out_time: nextCheckOut,
    reason: cleanReason || (actionType === "check_out" ? "Manual check-out recorded" : null),
    performed_by_user_id: userId,
    performed_by_name: userName,
    created_at: nowIso,
  };

  local.records[idx] = updated;
  local.auditLogs.unshift(auditLog);
  writeLocalStore(local);

  return { ok: true, record: updated, auditLog };
}

function computeStatusCounts(statuses: AttendanceStatus[]) {
  let present = 0;
  let late = 0;
  let absent = 0;
  let leave = 0;
  for (const s of statuses) {
    if (s === "present") present++;
    else if (s === "late") late++;
    else if (s === "absent") absent++;
    else if (s === "leave") leave++;
  }
  return { present, late, absent, leave, total: present + late + absent + leave };
}
