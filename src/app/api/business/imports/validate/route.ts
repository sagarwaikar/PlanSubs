import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import { MAX_IMPORT_ROWS } from "@/lib/import-engine";
import { noStoreJson, readJsonBodyWithLimit, verifySameOriginRequest } from "@/lib/security";
import {
  validateBusinessImport,
  type LocalClientImportContext,
} from "@/lib/import-server";
import type { ImportType } from "@/types";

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

  const importType: ImportType =
    body.importType === "leads"
      ? "leads"
      : body.importType === "member_payments"
        ? "member_payments"
        : "members";
  if (importType === "leads" && auth.context?.business?.leads_management_enabled === false) {
    return noStoreJson({ error: "Leads Management is disabled for this business." }, { status: 403 });
  }
  const rows = Array.isArray(body.rows) ? (body.rows as Record<string, string>[]) : [];
  if (rows.length === 0) {
    return noStoreJson({ error: "No rows provided for validation." }, { status: 400 });
  }
  if (rows.length > MAX_IMPORT_ROWS) {
    return noStoreJson(
      { error: `Maximum ${MAX_IMPORT_ROWS} rows allowed per import batch.` },
      { status: 400 }
    );
  }

  const columnMapping =
    body.columnMapping && typeof body.columnMapping === "object"
      ? (body.columnMapping as Record<string, string>)
      : {};
  const planResolution =
    body.planResolution && typeof body.planResolution === "object"
      ? (body.planResolution as Record<string, string>)
      : {};
  const appendUnmappedToNotes = Boolean(body.appendUnmappedToNotes);
  const localContext =
    body.localContext && typeof body.localContext === "object"
      ? (body.localContext as LocalClientImportContext)
      : undefined;

  const result = await validateBusinessImport({
    businessId,
    importType,
    rows,
    columnMapping,
    planResolution,
    appendUnmappedToNotes,
    localContext,
  });

  return noStoreJson(result);
}
