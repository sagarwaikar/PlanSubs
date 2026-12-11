import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import { noStoreJson } from "@/lib/security";
import { listBusinessImportJobs } from "@/lib/import-server";
import type { ImportType } from "@/types";

export async function GET(request: NextRequest) {
  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;
  const businessId = auth.context?.businessId;
  if (!businessId) {
    return noStoreJson({ error: "Business workspace not found." }, { status: 403 });
  }

  const rawType = request.nextUrl.searchParams.get("type");
  const importType: ImportType | undefined =
    rawType === "members" || rawType === "leads" || rawType === "member_payments"
      ? rawType
      : undefined;
  if (importType === "leads" && auth.context?.business?.leads_management_enabled === false) {
    return noStoreJson({ error: "Leads Management is disabled for this business." }, { status: 403 });
  }

  const jobs = await listBusinessImportJobs(businessId, importType);
  return noStoreJson({ jobs });
}
