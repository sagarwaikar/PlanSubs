import { NextRequest, NextResponse } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import {
  logAndBuildSafeError,
  noStoreJson,
  readJsonBodyWithLimit,
  verifySameOriginRequest,
} from "@/lib/security";
import {
  generateBusinessExport,
  type BusinessLocalExportSnapshot,
} from "@/lib/export-server";
import type { BusinessExportModule, ExportFormat } from "@/types";

const VALID_MODULES: BusinessExportModule[] = [
  "members",
  "leads",
  "memberships",
  "renewals",
  "member_payments",
  "pending_balances",
  "attendance",
  "business_reports",
];

export async function POST(request: NextRequest) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;
  const businessId = auth.context?.businessId;
  if (!businessId) {
    return noStoreJson({ error: "Business workspace not found." }, { status: 403 });
  }

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 8_388_608);
  if (!parsed.ok) {
    return noStoreJson({ error: parsed.error }, { status: parsed.status });
  }
  const body = parsed.data;

  const mod =
    typeof body.module === "string" &&
    VALID_MODULES.includes(body.module as BusinessExportModule)
      ? (body.module as BusinessExportModule)
      : null;
  if (!mod) {
    return noStoreJson({ error: "Invalid export module." }, { status: 400 });
  }
  const reportKey = typeof body.reportKey === "string" ? body.reportKey : undefined;
  if (
    (mod === "leads" || (mod === "business_reports" && reportKey === "leads_combined")) &&
    auth.context?.business?.leads_management_enabled === false
  ) {
    return noStoreJson({ error: "Leads Management is disabled for this business." }, { status: 403 });
  }
  if (
    (mod === "attendance" || (mod === "business_reports" && reportKey === "attendance_combined")) &&
    auth.context?.business?.attendance_enabled === false
  ) {
    return noStoreJson({ error: "Attendance tracking is disabled for this business." }, { status: 403 });
  }

  const format: ExportFormat = body.format === "csv" ? "csv" : "xlsx";

  try {
    const result = await generateBusinessExport({
      businessId,
      actorUserId: auth.context?.userId || null,
      actorName: auth.context?.fullName || auth.context?.email || "Business Admin",
      module: mod,
      format,
      preset: typeof body.preset === "string" ? body.preset : undefined,
      reportKey,
      dateFrom: typeof body.dateFrom === "string" && body.dateFrom ? body.dateFrom : undefined,
      dateTo: typeof body.dateTo === "string" && body.dateTo ? body.dateTo : undefined,
      statusFilter: typeof body.statusFilter === "string" ? body.statusFilter : undefined,
      modeFilter: typeof body.modeFilter === "string" ? body.modeFilter : undefined,
      sourceFilter: typeof body.sourceFilter === "string" ? body.sourceFilter : undefined,
      search: typeof body.search === "string" ? body.search : undefined,
      sortBy: typeof body.sortBy === "string" ? body.sortBy : undefined,
      sortDir: body.sortDir === "desc" ? "desc" : "asc",
      planFilter: typeof body.planFilter === "string" ? body.planFilter : undefined,
      transactionTypeFilter: typeof body.transactionTypeFilter === "string" ? body.transactionTypeFilter : undefined,
      attendanceStatusFilter: typeof body.attendanceStatusFilter === "string" ? body.attendanceStatusFilter : undefined,
      attendanceSourceFilter: typeof body.attendanceSourceFilter === "string" ? body.attendanceSourceFilter : undefined,
      leadSourceFilter: typeof body.leadSourceFilter === "string" ? body.leadSourceFilter : undefined,
      recordView: typeof body.recordView === "string" ? body.recordView : undefined,
      memberId: typeof body.memberId === "string" && body.memberId ? body.memberId : undefined,
      selectedIds: Array.isArray(body.selectedIds)
        ? body.selectedIds.filter((x): x is string => typeof x === "string")
        : undefined,
      localData:
        body.localData && typeof body.localData === "object"
          ? (body.localData as BusinessLocalExportSnapshot)
          : undefined,
    });

    return new NextResponse(new Uint8Array(result.buffer), {
      status: 200,
      headers: {
        "Content-Type": result.contentType,
        "Content-Disposition": `attachment; filename="${result.fileName}"`,
        "X-Export-File-Name": result.fileName,
        "X-Export-Record-Count": String(result.recordCount),
        "X-Export-Log-Id": result.log.id,
        "Cache-Control": "private, no-store, max-age=0",
        Vary: "Cookie",
      },
    });
  } catch (err: unknown) {
    const safe = logAndBuildSafeError("business_export_generate", err, "Failed to generate export.");
    return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 400 });
  }
}
