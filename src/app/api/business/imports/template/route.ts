import { NextRequest, NextResponse } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import { getPrismaClient, isMysqlConfigured } from "@/lib/db";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { generateImportTemplateBuffer } from "@/lib/import-server";
import { logAndBuildSafeError, noStoreJson } from "@/lib/security";
import type { ImportType } from "@/types";

export async function GET(request: NextRequest) {
  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;
  const businessId = auth.context?.businessId;
  if (!businessId) {
    return noStoreJson({ error: "Business workspace not found." }, { status: 403 });
  }

  const rawType = request.nextUrl.searchParams.get("type");
  const type: ImportType =
    rawType === "leads"
      ? "leads"
      : rawType === "member_payments"
        ? "member_payments"
        : "members";
  if (type === "leads" && auth.context?.business?.leads_management_enabled === false) {
    return noStoreJson({ error: "Leads Management is disabled for this business." }, { status: 403 });
  }
  const rawFormat = request.nextUrl.searchParams.get("format");
  const format: "xlsx" | "csv" = rawFormat === "csv" ? "csv" : "xlsx";

  // Pull real configured plan names for this business so sample template matches their workspace
  let samplePlanNames: string[] = [];
  if (isMysqlConfigured()) {
    const prisma = getPrismaClient();
    if (prisma) {
      const plans = await prisma.membershipPlan.findMany({
        where: { businessId, isActive: true },
        select: { name: true },
        take: 2,
      });
      samplePlanNames = plans.map((p) => p.name);
    }
  } else {
    const admin = createSupabaseAdminClient();
    if (admin) {
      const { data: plans } = await admin
        .from("membership_plans")
        .select("name")
        .eq("business_id", businessId)
        .eq("is_active", true)
        .limit(2);
      samplePlanNames = (plans ?? []).map((p: { name: string }) => p.name);
    }
  }
  const plansParam = request.nextUrl.searchParams.get("plans");
  if (samplePlanNames.length === 0 && plansParam) {
    samplePlanNames = plansParam
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 2);
  }

  try {
    const { buffer, fileName, contentType } = await generateImportTemplateBuffer({
      type,
      format,
      samplePlanNames,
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
    return noStoreJson(
      { error: logAndBuildSafeError("business_import_template", err, "Failed to generate template.") },
      { status: 500 }
    );
  }
}
