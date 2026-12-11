import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import {
  getBusinessAttendanceConfig,
  isValidAttendanceStatus,
  updateBusinessAttendance,
} from "@/lib/attendance-server";
import {
  noStoreJson,
  readJsonBodyWithLimit,
  verifySameOriginRequest,
} from "@/lib/security";

function isValidOptionalTimestamp(val: unknown): val is string | null | undefined {
  if (val === undefined || val === null) return true;
  if (typeof val !== "string") return false;
  const trimmed = val.trim();
  if (!trimmed) return true;
  const ts = Date.parse(trimmed);
  return Number.isFinite(ts);
}

export async function PATCH(
  request: NextRequest,
  context: RouteContext<"/api/business/attendance/[id]">
) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;
  const ctx = auth.context!;
  if (!ctx.businessId) {
    return noStoreJson({ error: "Business scope is required." }, { status: 403 });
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

  const { id } = await context.params;
  if (!id || !id.trim() || id.trim().length > 64) {
    return noStoreJson({ error: "Attendance ID is required." }, { status: 400 });
  }

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 16_384);
  if (!parsed.ok) {
    return noStoreJson({ error: parsed.error }, { status: parsed.status });
  }
  const body = parsed.data;

  const actionType = body.action === "check_out" ? "check_out" : "correction";

  if (body.status !== undefined && !isValidAttendanceStatus(body.status)) {
    return noStoreJson(
      { error: "Invalid attendance status. Must be present, late, absent, or leave." },
      { status: 400 }
    );
  }

  if (!isValidOptionalTimestamp(body.checkInTime) || !isValidOptionalTimestamp(body.checkOutTime)) {
    return noStoreJson({ error: "Invalid check-in or check-out timestamp format." }, { status: 400 });
  }

  const result = await updateBusinessAttendance({
    attendanceId: id.trim(),
    businessId: ctx.businessId,
    userId: ctx.userId,
    userName: ctx.fullName || ctx.email || "Business Admin",
    actionType,
    status: isValidAttendanceStatus(body.status) ? body.status : undefined,
    checkInTime:
      body.checkInTime === null || typeof body.checkInTime === "string"
        ? body.checkInTime
        : undefined,
    checkOutTime:
      body.checkOutTime === null || typeof body.checkOutTime === "string"
        ? body.checkOutTime
        : undefined,
    notes: body.notes === null || typeof body.notes === "string" ? body.notes : undefined,
    correctionReason: typeof body.correctionReason === "string" ? body.correctionReason : undefined,
  });

  if (!result.ok) {
    return noStoreJson({ error: result.error }, { status: result.statusCode });
  }

  return noStoreJson({
    record: result.record,
    auditLog: result.auditLog,
  });
}

export async function DELETE(request: NextRequest) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;

  return noStoreJson(
    {
      error:
        "Attendance records cannot be silently deleted. Use authorized manual correction instead.",
    },
    { status: 405 }
  );
}
