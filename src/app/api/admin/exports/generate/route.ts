import { NextRequest, NextResponse } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import { generatePlatformExport } from "@/lib/export-server";
import { noStoreJson, readJsonBodyWithLimit, verifySameOriginRequest } from "@/lib/security";
import type { ExportFormat, PlatformExportModule } from "@/types";

const VALID_MODULES: PlatformExportModule[] = [
  "businesses",
  "saas_payments",
  "saas_subscriptions",
  "platform_reports",
];

export async function POST(request: NextRequest) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const auth = await requireApiRole("super_admin");
  if (auth.response) return auth.response;

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 65_536);
  if (!parsed.ok) {
    return noStoreJson({ error: parsed.error }, { status: parsed.status });
  }
  const body = parsed.data;

  const mod =
    typeof body.module === "string" &&
    VALID_MODULES.includes(body.module as PlatformExportModule)
      ? (body.module as PlatformExportModule)
      : null;
  if (!mod) {
    return noStoreJson({ error: "Invalid platform export module." }, { status: 400 });
  }

  const format: ExportFormat = body.format === "csv" ? "csv" : "xlsx";

  const result = await generatePlatformExport({
    actorUserId: auth.context?.userId || null,
    actorName: auth.context?.fullName || auth.context?.email || "Platform Super Admin",
    module: mod,
    format,
    reportKey: typeof body.reportKey === "string" ? body.reportKey : undefined,
    dateFrom: typeof body.dateFrom === "string" && body.dateFrom ? body.dateFrom : undefined,
    dateTo: typeof body.dateTo === "string" && body.dateTo ? body.dateTo : undefined,
    statusFilter: typeof body.statusFilter === "string" ? body.statusFilter : undefined,
    methodFilter: typeof body.methodFilter === "string" ? body.methodFilter : undefined,
    planFilter: typeof body.planFilter === "string" ? body.planFilter : undefined,
    attendanceFilter:
      typeof body.attendanceFilter === "string" ? body.attendanceFilter : undefined,
    businessIdFilter:
      typeof body.businessIdFilter === "string" ? body.businessIdFilter : undefined,
    selectedIds: Array.isArray(body.selectedIds)
      ? body.selectedIds.filter((x): x is string => typeof x === "string")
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
      "Cache-Control": "no-store",
    },
  });
}
