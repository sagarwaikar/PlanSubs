import "server-only";

import crypto from "node:crypto";
import { getPrismaClient } from "@/lib/db";
import { consumeMysqlRateLimit } from "@/lib/rate-limit-server";
import { sanitizeBrandTheme } from "@/lib/brand-themes";
import { resolveCurrentMembershipStatus } from "@/lib/membership-grace-period";
import {
  DEFAULT_BUSINESS_TIMEZONE,
  getBusinessLocalDateString,
  getSafeTimezone,
} from "@/lib/attendance-utils";
import { verifyQrAttendanceGps } from "@/lib/attendance-gps";
import { hashRateLimitKey, timingSafeStringEqual } from "@/lib/security";
import type {
  AttendanceAuditLog,
  AttendanceStatus,
  BrandThemeConfig,
  Member,
  MemberAttendance,
  Membership,
} from "@/types";

const VALID_ATTENDANCE_STATUSES: AttendanceStatus[] = [
  "present",
  "late",
  "absent",
  "leave",
];

function isValidIsoDate(val: unknown): val is string {
  return typeof val === "string" && /^\d{4}-\d{2}-\d{2}$/.test(val);
}

function isValidAttendanceStatus(val: unknown): val is AttendanceStatus {
  return typeof val === "string" && VALID_ATTENDANCE_STATUSES.includes(val as AttendanceStatus);
}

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

function normalizePhoneDigits(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length > 10) return digits.slice(-10);
  return digits;
}

function verifyMemberCheckInFactor(submittedCode: string, phone: string | null | undefined): boolean {
  const cleaned = submittedCode.trim().toUpperCase();
  if (cleaned.length !== 4) return false;
  const phoneDigits = normalizePhoneDigits(phone || "");
  return phoneDigits.length === 10 && timingSafeStringEqual(cleaned, phoneDigits.slice(-4));
}

function isUniqueConstraintError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === "P2002"
  );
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

function serializeAttendanceRow(
  row: {
    id: string;
    businessId: string;
    memberId: string;
    attendanceDate: Date;
    checkInTime: Date | null;
    checkOutTime: Date | null;
    status: string;
    source: string;
    gpsVerificationStatus: string | null;
    gpsDistanceM: unknown;
    gpsAccuracyM: unknown;
    gpsVerifiedAt: Date | null;
    notes: string | null;
    recordedByUserId: string | null;
    recordedByName: string;
    updatedByUserId: string | null;
    updatedByName: string | null;
    createdAt: Date;
    updatedAt: Date;
  },
  memberInfo?: { fullName?: string | null; memberCode?: string | null } | null
): MemberAttendance {
  return {
    id: row.id,
    business_id: row.businessId,
    member_id: row.memberId,
    member_name: memberInfo?.fullName ?? undefined,
    member_code: memberInfo?.memberCode ?? undefined,
    attendance_date: toDateOnly(row.attendanceDate),
    check_in_time: row.checkInTime ? row.checkInTime.toISOString() : null,
    check_out_time: row.checkOutTime ? row.checkOutTime.toISOString() : null,
    status: row.status as AttendanceStatus,
    source: (row.source === "qr" ? "qr" : "manual"),
    gps_verification_status: (row.gpsVerificationStatus as "verified" | null) ?? null,
    gps_distance_m: toFiniteNumber(row.gpsDistanceM),
    gps_accuracy_m: toFiniteNumber(row.gpsAccuracyM),
    gps_verified_at: row.gpsVerifiedAt ? row.gpsVerifiedAt.toISOString() : null,
    notes: row.notes ?? null,
    recorded_by_user_id: row.recordedByUserId ?? null,
    recorded_by_name: row.recordedByName || "Business Admin",
    updated_by_user_id: row.updatedByUserId ?? null,
    updated_by_name: row.updatedByName ?? null,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

function serializeAuditLogRow(row: {
  id: string;
  businessId: string;
  attendanceId: string;
  memberId: string;
  action: string;
  previousStatus: string | null;
  newStatus: string;
  previousCheckInTime: Date | null;
  newCheckInTime: Date | null;
  previousCheckOutTime: Date | null;
  newCheckOutTime: Date | null;
  reason: string | null;
  performedByUserId: string | null;
  performedByName: string;
  createdAt: Date;
}): AttendanceAuditLog {
  return {
    id: row.id,
    business_id: row.businessId,
    attendance_id: row.attendanceId,
    member_id: row.memberId,
    action: row.action as AttendanceAuditLog["action"],
    previous_status: (row.previousStatus as AttendanceStatus | null) ?? null,
    new_status: row.newStatus as AttendanceStatus,
    previous_check_in_time: row.previousCheckInTime ? row.previousCheckInTime.toISOString() : null,
    new_check_in_time: row.newCheckInTime ? row.newCheckInTime.toISOString() : null,
    previous_check_out_time: row.previousCheckOutTime
      ? row.previousCheckOutTime.toISOString()
      : null,
    new_check_out_time: row.newCheckOutTime ? row.newCheckOutTime.toISOString() : null,
    reason: row.reason ?? null,
    performed_by_user_id: row.performedByUserId ?? null,
    performed_by_name: row.performedByName,
    created_at: row.createdAt.toISOString(),
  };
}

export async function mysqlGetBusinessAttendanceConfig(
  businessId: string,
  fallbackTimezone?: string
) {
  const prisma = getPrismaClient();
  if (!prisma) {
    return {
      timezone: getSafeTimezone(fallbackTimezone || DEFAULT_BUSINESS_TIMEZONE),
      attendanceEnabled: false,
      qrAttendanceEnabled: false,
      manualAttendanceEnabled: false,
      attendanceQrToken: "",
      usingSupabase: false,
    };
  }
  const biz = await prisma.business.findUnique({
    where: { id: businessId },
    select: {
      timezone: true,
      attendanceEnabled: true,
      qrAttendanceEnabled: true,
      manualAttendanceEnabled: true,
      attendanceQrToken: true,
    },
  });
  if (!biz) {
    return {
      timezone: getSafeTimezone(fallbackTimezone || DEFAULT_BUSINESS_TIMEZONE),
      attendanceEnabled: false,
      qrAttendanceEnabled: false,
      manualAttendanceEnabled: false,
      attendanceQrToken: "",
      usingSupabase: false,
    };
  }
  return {
    timezone: getSafeTimezone(biz.timezone || fallbackTimezone),
    attendanceEnabled: biz.attendanceEnabled !== false,
    qrAttendanceEnabled: Boolean(biz.qrAttendanceEnabled),
    manualAttendanceEnabled: biz.manualAttendanceEnabled !== false,
    attendanceQrToken: biz.attendanceQrToken || "",
    usingSupabase: false,
  };
}

export async function mysqlGetPublicAttendanceBusinessByToken(qrToken: string): Promise<{
  isOpen: boolean;
  reason?: "not_found" | "disabled" | "suspended";
  business?: {
    name: string;
    logo_url: string;
    timezone: string;
    brand_theme: BrandThemeConfig;
  };
}> {
  const token = qrToken.trim();
  if (!token || token.length < 8) {
    return { isOpen: false, reason: "not_found" };
  }
  const prisma = getPrismaClient();
  if (!prisma) return { isOpen: false, reason: "not_found" };

  const biz = await prisma.business.findUnique({
    where: { attendanceQrToken: token },
    select: {
      id: true,
      name: true,
      logoUrl: true,
      brandTheme: true,
      timezone: true,
      status: true,
      accountStatus: true,
      accountLifecycleStatus: true,
      attendanceEnabled: true,
      qrAttendanceEnabled: true,
    },
  });

  if (!biz || biz.accountLifecycleStatus === "archived") {
    return { isOpen: false, reason: "not_found" };
  }
  if (biz.accountStatus === "suspended" || biz.status === "suspended") {
    return { isOpen: false, reason: "suspended" };
  }
  if (biz.attendanceEnabled === false || !biz.qrAttendanceEnabled) {
    return { isOpen: false, reason: "disabled" };
  }

  return {
    isOpen: true,
    business: {
      name: biz.name,
      logo_url: biz.logoUrl || "",
      timezone: getSafeTimezone(biz.timezone),
      brand_theme: sanitizeBrandTheme(biz.brandTheme),
    },
  };
}

export async function mysqlRegenerateAttendanceQrToken(
  businessId: string,
  actorName: string
): Promise<{ ok: true; attendance_qr_token: string } | { ok: false; error: string }> {
  const prisma = getPrismaClient();
  if (!prisma) {
    return { ok: false, error: "Attendance QR service is unavailable." };
  }
  const nextToken = `qr_${crypto.randomBytes(16).toString("hex")}`;
  await prisma.$transaction([
    prisma.business.update({
      where: { id: businessId },
      data: { attendanceQrToken: nextToken },
    }),
    prisma.activityLog.create({
      data: {
        id: crypto.randomUUID(),
        businessId,
        userName: actorName,
        entityType: "business",
        entityId: businessId,
        action: "Regenerated attendance QR",
        description:
          "Business Admin regenerated the attendance QR; the previous link was invalidated.",
      },
    }),
  ]);
  return { ok: true, attendance_qr_token: nextToken };
}

export async function mysqlSubmitQrAttendanceCheckIn(params: {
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

  const prisma = getPrismaClient();
  if (!prisma) {
    return {
      ok: false,
      statusCode: 503,
      error: "Check-in service is temporarily unavailable. Please check in at the front desk.",
    };
  }

  const safeIpHash = hashRateLimitKey(`qr-ip:${params.ipAddress || "unknown"}`);
  const ipAllowed = await consumeMysqlRateLimit({
    scope: "qr_attendance",
    rateKey: `ip:${safeIpHash}`,
    maxAttempts: 10,
    windowMinutes: 10,
    failClosed: true,
  });
  if (!ipAllowed) {
    return {
      ok: false,
      statusCode: 429,
      error: "Too many check-in attempts. Please wait a few minutes and try again.",
    };
  }

  const biz = await prisma.business.findUnique({
    where: { attendanceQrToken: token },
    select: {
      id: true,
      name: true,
      timezone: true,
      status: true,
      accountStatus: true,
      accountLifecycleStatus: true,
      attendanceEnabled: true,
      qrAttendanceEnabled: true,
      attendanceLatitude: true,
      attendanceLongitude: true,
      gracePeriodEnabled: true,
      gracePeriodEnabledAt: true,
    },
  });

  if (!biz || biz.accountLifecycleStatus === "archived") {
    return { ok: false, statusCode: 404, error: "This QR check-in link is invalid or has expired." };
  }
  if (biz.accountStatus === "suspended" || biz.status === "suspended") {
    return {
      ok: false,
      statusCode: 403,
      error: "Check-in is currently unavailable for this business.",
    };
  }
  if (biz.attendanceEnabled === false || !biz.qrAttendanceEnabled) {
    return {
      ok: false,
      statusCode: 403,
      error: "QR attendance is currently disabled for this business.",
    };
  }

  const gpsVerification = verifyQrAttendanceGps({
    reading: {
      latitude: params.latitude,
      longitude: params.longitude,
      accuracy: params.accuracy,
    },
    businessLatitude: toFiniteNumber(biz.attendanceLatitude),
    businessLongitude: toFiniteNumber(biz.attendanceLongitude),
  });
  if (!gpsVerification.ok) {
    return { ok: false, statusCode: 403, error: gpsVerification.error };
  }

  const phoneHash = hashRateLimitKey(`qr-phone:${biz.id}:${phoneDigits}`);
  const phoneAllowed = await consumeMysqlRateLimit({
    scope: "qr_attendance",
    rateKey: `phone:${phoneHash}`,
    maxAttempts: 5,
    windowMinutes: 15,
    failClosed: true,
  });
  if (!phoneAllowed) {
    return {
      ok: false,
      statusCode: 429,
      error: "Too many check-in attempts for this number. Please ask the front desk for assistance.",
    };
  }

  const genericMismatch =
    "Could not verify member details. Check your registered mobile number and 4-digit PIN, or contact the front desk.";

  const last10Digits = phoneDigits.length > 10 ? phoneDigits.slice(-10) : phoneDigits;
  const candidates = await prisma.member.findMany({
    where: {
      businessId: biz.id,
      lifecycleStatus: { not: "archived" },
      OR: [
        { phoneDigits },
        ...(last10Digits !== phoneDigits ? [{ phoneDigits: last10Digits }] : []),
        { phoneDigits: { endsWith: last10Digits } },
      ],
    },
    select: {
      id: true,
      businessId: true,
      fullName: true,
      memberCode: true,
      phone: true,
      phoneDigits: true,
      status: true,
    },
    take: 25,
  });

  const matched = candidates.find(
    (m) => normalizePhoneDigits(m.phoneDigits || m.phone || "") === phoneDigits
  );
  if (!matched || !verifyMemberCheckInFactor(verificationInput, matched.phone)) {
    return { ok: false, statusCode: 401, error: genericMismatch };
  }

  const timezone = getSafeTimezone(biz.timezone);
  const attendanceDate = getBusinessLocalDateString(new Date(), timezone);
  const now = new Date();
  const nowIso = now.toISOString();

  const latestMembership = await prisma.membership.findFirst({
    where: { businessId: biz.id, memberId: matched.id },
    orderBy: { createdAt: "desc" },
    select: {
      startDate: true,
      endDate: true,
      graceUntilDate: true,
      status: true,
      createdAt: true,
      dataSource: true,
    },
  });

  const effectiveStatus = resolveCurrentMembershipStatus({
    memberStatus: matched.status as Member["status"],
    membership: latestMembership
      ? {
          start_date: toDateOnly(latestMembership.startDate),
          end_date: toDateOnly(latestMembership.endDate),
          grace_until_date: toDateOnly(latestMembership.graceUntilDate),
          created_at: latestMembership.createdAt.toISOString(),
          data_source: latestMembership.dataSource === "import" ? "import" : "manual",
          status: latestMembership.status as Membership["status"],
        }
      : undefined,
    today: attendanceDate,
    gracePeriodEnabled: biz.gracePeriodEnabled === true,
    gracePeriodEnabledAt: biz.gracePeriodEnabledAt ? biz.gracePeriodEnabledAt.toISOString() : null,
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

  try {
    const outcome = await prisma.$transaction(async (tx) => {
      const existing = await tx.memberAttendance.findFirst({
        where: {
          businessId: biz.id,
          memberId: matched.id,
          attendanceDate: parseDateOnly(attendanceDate),
        },
        select: { id: true },
      });
      if (existing) {
        return { duplicate: true as const };
      }

      const attendanceId = crypto.randomUUID();
      await tx.memberAttendance.create({
        data: {
          id: attendanceId,
          businessId: biz.id,
          memberId: matched.id,
          attendanceDate: parseDateOnly(attendanceDate),
          checkInTime: now,
          checkOutTime: null,
          status: "present",
          source: "qr",
          gpsVerificationStatus: "verified",
          gpsDistanceM: gpsVerification.distanceMetres,
          gpsAccuracyM: params.accuracy,
          gpsVerifiedAt: now,
          notes: "Self check-in via Business QR",
          recordedByUserId: null,
          recordedByName: "Member QR Check-In",
        },
      });

      await tx.memberAttendanceAuditLog.create({
        data: {
          id: crypto.randomUUID(),
          businessId: biz.id,
          attendanceId,
          memberId: matched.id,
          action: "check_in",
          previousStatus: null,
          newStatus: "present",
          previousCheckInTime: null,
          newCheckInTime: now,
          reason: "Member QR Check-In",
          performedByUserId: null,
          performedByName: "Member QR Check-In",
        },
      });

      await tx.activityLog.create({
        data: {
          id: crypto.randomUUID(),
          businessId: biz.id,
          userName: "Member QR Check-In",
          entityType: "attendance",
          entityId: attendanceId,
          action: "QR Attendance Check-In",
          description: `${matched.fullName} (${matched.memberCode}) checked in via QR on ${attendanceDate}`,
        },
      });

      return { duplicate: false as const };
    });

    if (outcome.duplicate) {
      return {
        ok: false,
        statusCode: 409,
        alreadyCheckedIn: true,
        error: "You have already checked in today.",
      };
    }
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      return {
        ok: false,
        statusCode: 409,
        alreadyCheckedIn: true,
        error: "You have already checked in today.",
      };
    }
    return {
      ok: false,
      statusCode: 500,
      error: "Could not complete check-in. Please try again.",
    };
  }

  return {
    ok: true,
    memberName: matched.fullName,
    checkInTime: nowIso,
    attendanceDate,
    businessName: biz.name,
    timezone,
  };
}

export async function mysqlListBusinessAttendance(params: {
  businessId: string;
  timezone?: string;
  memberId?: string | null;
  date?: string | null;
  from?: string | null;
  to?: string | null;
  status?: string | null;
  includeLogs?: boolean;
}) {
  const { businessId, memberId, date, from, to, status, includeLogs } = params;
  const tz = getSafeTimezone(params.timezone);
  const todayDate = getBusinessLocalDateString(new Date(), tz);
  const prisma = getPrismaClient();
  if (!prisma) {
    return {
      records: [] as MemberAttendance[],
      auditLogs: [] as AttendanceAuditLog[],
      todayDate,
      timezone: tz,
      todaySummary: computeStatusCounts([]),
    };
  }

  if (memberId) {
    const owned = await prisma.member.findFirst({
      where: { id: memberId },
      select: { businessId: true },
    });
    if (owned && owned.businessId !== businessId) {
      throw Object.assign(new Error("Cross-business member attendance access is forbidden."), {
        statusCode: 403,
      });
    }
  }

  const dateFilter: { equals?: Date; gte?: Date; lte?: Date } = {};
  if (date && isValidIsoDate(date)) dateFilter.equals = parseDateOnly(date);
  if (from && isValidIsoDate(from)) dateFilter.gte = parseDateOnly(from);
  if (to && isValidIsoDate(to)) dateFilter.lte = parseDateOnly(to);

  const [rows, todayRows, logRows] = await Promise.all([
    prisma.memberAttendance.findMany({
      where: {
        businessId,
        ...(memberId ? { memberId } : {}),
        ...(Object.keys(dateFilter).length > 0 ? { attendanceDate: dateFilter } : {}),
        ...(status && isValidAttendanceStatus(status) ? { status } : {}),
      },
      include: {
        member: { select: { fullName: true, memberCode: true } },
      },
      orderBy: [{ attendanceDate: "desc" }, { createdAt: "desc" }],
      take: 1000,
    }),
    prisma.memberAttendance.findMany({
      where: { businessId, attendanceDate: parseDateOnly(todayDate) },
      select: { status: true },
    }),
    includeLogs
      ? prisma.memberAttendanceAuditLog.findMany({
          where: { businessId, ...(memberId ? { memberId } : {}) },
          orderBy: { createdAt: "desc" },
          take: 200,
        })
      : Promise.resolve([]),
  ]);

  return {
    records: rows.map((row) => serializeAttendanceRow(row, row.member)),
    auditLogs: logRows.map(serializeAuditLogRow),
    todayDate,
    timezone: tz,
    todaySummary: computeStatusCounts(todayRows.map((r) => r.status as AttendanceStatus)),
  };
}

export async function mysqlCreateBusinessAttendance(params: {
  businessId: string;
  userId: string;
  userName: string;
  timezone?: string;
  memberId: string;
  membershipBusinessId?: string;
  status: AttendanceStatus;
  attendanceDate?: string;
  notes?: string;
}): Promise<
  | { ok: true; record: MemberAttendance; auditLog: AttendanceAuditLog }
  | { ok: false; statusCode: number; error: string; duplicate?: boolean; existingRecord?: MemberAttendance }
> {
  const { businessId, userId, userName, memberId, membershipBusinessId, status, notes } = params;

  if (!memberId || !memberId.trim()) {
    return { ok: false, statusCode: 400, error: "Valid Member ID is required." };
  }
  if (membershipBusinessId && membershipBusinessId !== businessId) {
    return { ok: false, statusCode: 403, error: "Membership does not belong to your business." };
  }

  const prisma = getPrismaClient();
  if (!prisma) {
    return { ok: false, statusCode: 503, error: "Database service unavailable." };
  }

  const tz = getSafeTimezone(params.timezone);
  const attendanceDate =
    params.attendanceDate && isValidIsoDate(params.attendanceDate)
      ? params.attendanceDate
      : getBusinessLocalDateString(new Date(), tz);
  const now = new Date();
  const checkInTime = status === "present" || status === "late" ? now : null;
  const cleanNotes = typeof notes === "string" ? notes.trim().slice(0, 500) || null : null;

  try {
    return await prisma.$transaction(async (tx) => {
      const memberRow = await tx.member.findFirst({
        where: { id: memberId },
        select: { id: true, businessId: true, fullName: true, memberCode: true, status: true },
      });
      if (!memberRow) {
        return { ok: false as const, statusCode: 404, error: "Member record not found." };
      }
      if (memberRow.businessId !== businessId) {
        return {
          ok: false as const,
          statusCode: 403,
          error: "Cross-business attendance access is not permitted.",
        };
      }
      if (memberRow.status === "paused") {
        return {
          ok: false as const,
          statusCode: 403,
          error: "Membership is paused. Attendance cannot be recorded until it is resumed.",
        };
      }

      const existing = await tx.memberAttendance.findFirst({
        where: { businessId, memberId, attendanceDate: parseDateOnly(attendanceDate) },
      });
      if (existing) {
        return {
          ok: false as const,
          statusCode: 409,
          duplicate: true,
          error: `Attendance is already recorded for ${memberRow.fullName} on ${attendanceDate}.`,
          existingRecord: serializeAttendanceRow(existing, memberRow),
        };
      }

      const attendanceId = crypto.randomUUID();
      const inserted = await tx.memberAttendance.create({
        data: {
          id: attendanceId,
          businessId,
          memberId,
          attendanceDate: parseDateOnly(attendanceDate),
          checkInTime,
          checkOutTime: null,
          status,
          source: "manual",
          notes: cleanNotes,
          recordedByUserId: userId,
          recordedByName: userName,
        },
      });

      const action: AttendanceAuditLog["action"] =
        status === "present" || status === "late" ? "check_in" : "manual_entry";
      const auditInserted = await tx.memberAttendanceAuditLog.create({
        data: {
          id: crypto.randomUUID(),
          businessId,
          attendanceId,
          memberId,
          action,
          previousStatus: null,
          newStatus: status,
          previousCheckInTime: null,
          newCheckInTime: checkInTime,
          reason: cleanNotes,
          performedByUserId: userId,
          performedByName: userName,
        },
      });

      await tx.activityLog.create({
        data: {
          id: crypto.randomUUID(),
          businessId,
          userName,
          entityType: "attendance",
          entityId: attendanceId,
          action:
            action === "check_in" ? `Attendance Check-In (${status})` : `Attendance Marked (${status})`,
          description: `${memberRow.fullName} (${memberRow.memberCode}) marked ${status} for ${attendanceDate}`,
        },
      });

      return {
        ok: true as const,
        record: serializeAttendanceRow(inserted, memberRow),
        auditLog: serializeAuditLogRow(auditInserted),
      };
    });
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      return {
        ok: false,
        statusCode: 409,
        duplicate: true,
        error: `Attendance is already recorded on ${attendanceDate}.`,
      };
    }
    return { ok: false, statusCode: 500, error: "Could not save attendance record." };
  }
}

export async function mysqlUpdateBusinessAttendance(params: {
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

  const cleanReason =
    typeof correctionReason === "string" ? correctionReason.trim().slice(0, 400) || null : null;
  if (actionType === "correction" && !cleanReason) {
    return {
      ok: false,
      statusCode: 400,
      error: "Please provide a brief reason for this attendance correction.",
    };
  }

  const prisma = getPrismaClient();
  if (!prisma) {
    return { ok: false, statusCode: 503, error: "Database service unavailable." };
  }

  return prisma.$transaction(async (tx) => {
    const existing = await tx.memberAttendance.findFirst({
      where: { id: attendanceId },
      include: { member: { select: { fullName: true, memberCode: true } } },
    });
    if (!existing) {
      return { ok: false as const, statusCode: 404, error: "Attendance record not found." };
    }
    if (existing.businessId !== businessId) {
      return {
        ok: false as const,
        statusCode: 403,
        error: "Cross-business attendance modification is not permitted.",
      };
    }

    const now = new Date();
    const nextStatus: AttendanceStatus = status || (existing.status as AttendanceStatus);
    const nextCheckIn =
      actionType === "check_out"
        ? existing.checkInTime
        : checkInTime !== undefined
          ? checkInTime
            ? new Date(checkInTime)
            : null
          : nextStatus === "absent" || nextStatus === "leave"
            ? null
            : existing.checkInTime || now;
    const nextCheckOut =
      actionType === "check_out"
        ? checkOutTime
          ? new Date(checkOutTime)
          : now
        : checkOutTime !== undefined
          ? checkOutTime
            ? new Date(checkOutTime)
            : null
          : nextStatus === "absent" || nextStatus === "leave"
            ? null
            : existing.checkOutTime;

    if (nextCheckIn && nextCheckOut && nextCheckOut.getTime() < nextCheckIn.getTime()) {
      return {
        ok: false as const,
        statusCode: 400,
        error: "Check-out time cannot be earlier than check-in time.",
      };
    }

    const nextNotes =
      notes !== undefined ? (notes ? notes.trim().slice(0, 500) : null) : existing.notes;

    const updated = await tx.memberAttendance.update({
      where: { id: attendanceId },
      data: {
        status: nextStatus,
        checkInTime: nextCheckIn,
        checkOutTime: nextCheckOut,
        notes: nextNotes,
        updatedByUserId: userId,
        updatedByName: userName,
      },
    });

    const auditInserted = await tx.memberAttendanceAuditLog.create({
      data: {
        id: crypto.randomUUID(),
        businessId,
        attendanceId,
        memberId: existing.memberId,
        action: actionType,
        previousStatus: existing.status,
        newStatus: nextStatus,
        previousCheckInTime: existing.checkInTime,
        newCheckInTime: nextCheckIn,
        previousCheckOutTime: existing.checkOutTime,
        newCheckOutTime: nextCheckOut,
        reason: cleanReason || (actionType === "check_out" ? "Manual check-out recorded" : null),
        performedByUserId: userId,
        performedByName: userName,
      },
    });

    await tx.activityLog.create({
      data: {
        id: crypto.randomUUID(),
        businessId,
        userName,
        entityType: "attendance",
        entityId: attendanceId,
        action: actionType === "check_out" ? "Attendance Check-Out" : "Attendance Corrected",
        description:
          actionType === "check_out"
            ? `Recorded check-out for ${existing.member?.fullName || "member"} on ${toDateOnly(existing.attendanceDate)}`
            : `Corrected ${existing.member?.fullName || "member"} (${toDateOnly(existing.attendanceDate)}) from ${existing.status} to ${nextStatus}. Reason: ${cleanReason}`,
      },
    });

    return {
      ok: true as const,
      record: serializeAttendanceRow(updated, existing.member),
      auditLog: serializeAuditLogRow(auditInserted),
    };
  });
}
