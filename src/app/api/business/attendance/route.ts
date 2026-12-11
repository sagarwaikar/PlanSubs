import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import {
  createBusinessAttendance,
  getBusinessAttendanceConfig,
  isValidAttendanceStatus,
  listBusinessAttendance,
} from "@/lib/attendance-server";
import {
  logAndBuildSafeError,
  noStoreJson,
  readJsonBodyWithLimit,
  verifySameOriginRequest,
} from "@/lib/security";

export async function GET(request: NextRequest) {
  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;
  const ctx = auth.context!;
  if (!ctx.businessId) {
    return noStoreJson({ error: "Business scope is required." }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const requestedBusinessId = searchParams.get("businessId");
  if (requestedBusinessId && requestedBusinessId !== ctx.businessId) {
    return noStoreJson(
      { error: "Cross-business attendance access is forbidden." },
      { status: 403 }
    );
  }

  try {
    const config = await getBusinessAttendanceConfig(ctx.businessId, ctx.business?.timezone);
    if (!config.attendanceEnabled) {
      return noStoreJson({
        records: [],
        auditLogs: [],
        todayDate: "",
        timezone: config.timezone,
        todaySummary: { present: 0, late: 0, absent: 0, leave: 0, total: 0 },
        attendanceEnabled: false,
        manualAttendanceEnabled: false,
        qrAttendanceEnabled: false,
      });
    }
    const result = await listBusinessAttendance({
      businessId: ctx.businessId,
      timezone: config.timezone,
      memberId: searchParams.get("memberId"),
      date: searchParams.get("date"),
      from: searchParams.get("from"),
      to: searchParams.get("to"),
      status: searchParams.get("status"),
      includeLogs: searchParams.get("includeLogs") === "1",
    });

    return noStoreJson({
      ...result,
      attendanceEnabled: config.attendanceEnabled,
      manualAttendanceEnabled: config.manualAttendanceEnabled,
      qrAttendanceEnabled: config.qrAttendanceEnabled,
    });
  } catch (err: unknown) {
    const statusCode =
      typeof err === "object" && err !== null && "statusCode" in err
        ? Number((err as { statusCode?: number }).statusCode) || 500
        : 500;
    const safe = logAndBuildSafeError(
      "api/business/attendance:GET",
      err,
      "Could not load attendance records."
    );
    return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: statusCode });
  }
}

export async function POST(request: NextRequest) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;
  const ctx = auth.context!;
  if (!ctx.businessId) {
    return noStoreJson({ error: "Business scope is required." }, { status: 403 });
  }

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 16_384);
  if (!parsed.ok) {
    return noStoreJson({ error: parsed.error }, { status: parsed.status });
  }
  const body = parsed.data;

  // Strictly block any attempt to specify a different business_id
  const suppliedBusinessId =
    typeof body.businessId === "string"
      ? body.businessId
      : typeof body.business_id === "string"
        ? body.business_id
        : undefined;
  if (suppliedBusinessId && suppliedBusinessId !== ctx.businessId) {
    return noStoreJson(
      { error: "Cross-business attendance check-in is forbidden." },
      { status: 403 }
    );
  }

  const memberId =
    typeof body.memberId === "string"
      ? body.memberId.trim()
      : typeof body.member_id === "string"
        ? body.member_id.trim()
        : "";

  if (!memberId) {
    return noStoreJson({ error: "Member ID is required." }, { status: 400 });
  }

  const rawStatus = body.status ?? "present";
  if (!isValidAttendanceStatus(rawStatus)) {
    return noStoreJson(
      { error: "Invalid attendance status. Must be present, late, absent, or leave." },
      { status: 400 }
    );
  }

  const config = await getBusinessAttendanceConfig(ctx.businessId, ctx.business?.timezone);
  if (!config.attendanceEnabled || !config.manualAttendanceEnabled) {
    return noStoreJson(
      {
        error:
          "Manual attendance is not enabled for this business. Contact your platform administrator.",
      },
      { status: 403 }
    );
  }
  // Always enforce the server-configured business timezone (never trust client-submitted timezone)
  const effectiveTimezone = config.timezone;

  const result = await createBusinessAttendance({
    businessId: ctx.businessId,
    userId: ctx.userId,
    userName: ctx.fullName || ctx.email || "Business Admin",
    timezone: effectiveTimezone,
    memberId,
    memberName: typeof body.memberName === "string" ? body.memberName : undefined,
    memberCode: typeof body.memberCode === "string" ? body.memberCode : undefined,
    membershipBusinessId:
      typeof body.membershipBusinessId === "string" ? body.membershipBusinessId : undefined,
    status: rawStatus,
    attendanceDate: typeof body.attendanceDate === "string" ? body.attendanceDate : undefined,
    notes: typeof body.notes === "string" ? body.notes : undefined,
  });

  if (!result.ok) {
    return noStoreJson(
      {
        error: result.error,
        duplicate: Boolean(result.duplicate),
        existingRecord: result.existingRecord ?? null,
      },
      { status: result.statusCode }
    );
  }

  return noStoreJson(
    {
      record: result.record,
      auditLog: result.auditLog,
    },
    { status: 201 }
  );
}
