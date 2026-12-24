import { NextRequest, NextResponse } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import { generateErrorReportBuffer, getBusinessImportJob } from "@/lib/import-server";
import { logAndBuildSafeError, noStoreJson } from "@/lib/security";

export async function GET(
  request: NextRequest,
  context: RouteContext<"/api/business/imports/[id]/error-report">
) {
  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;
  const businessId = auth.context?.businessId;
  if (!businessId) {
    return noStoreJson({ error: "Business workspace not found." }, { status: 403 });
  }

  const { id } = await context.params;
  const job = await getBusinessImportJob(businessId, id);
  if (!job) {
    return noStoreJson({ error: "Import job not found." }, { status: 404 });
  }

  const rawFormat = request.nextUrl.searchParams.get("format");
  const format: "xlsx" | "csv" = rawFormat === "xlsx" ? "xlsx" : "csv";

  try {
    const { buffer, fileName, contentType } = await generateErrorReportBuffer({
      entries: job.error_report || [],
      fileNameBase: job.file_name.replace(/\.[^.]+$/, ""),
      format,
    });

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Cache-Control": "private, no-store, max-age=0",
        Vary: "Cookie",
      },
    });
  } catch (err: unknown) {
    const safe = logAndBuildSafeError(
      "business_import_error_report",
      err,
      "Failed to generate error report."
    );
    return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 500 });
  }
}
