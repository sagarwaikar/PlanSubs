import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import { MAX_IMPORT_ROWS } from "@/lib/import-engine";
import { noStoreJson, readJsonBodyWithLimit, verifySameOriginRequest } from "@/lib/security";
import {
  commitBusinessImport,
  type LocalClientImportContext,
} from "@/lib/import-server";
import type { ImportDuplicateMode, ImportType } from "@/types";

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
    return noStoreJson({ error: "No rows provided to import." }, { status: 400 });
  }
  if (rows.length > MAX_IMPORT_ROWS) {
    return noStoreJson(
      { error: `Maximum ${MAX_IMPORT_ROWS} rows allowed per import batch.` },
      { status: 400 }
    );
  }

  const fileName =
    typeof body.fileName === "string" && body.fileName.trim()
      ? body.fileName.trim().slice(0, 180)
      : `${importType}_import.xlsx`;
  const fileSizeBytes =
    typeof body.fileSizeBytes === "number" && Number.isFinite(body.fileSizeBytes)
      ? Math.max(0, Math.floor(body.fileSizeBytes))
      : 0;
  const idempotencyKey =
    typeof body.idempotencyKey === "string" && body.idempotencyKey.trim()
      ? body.idempotencyKey.trim().slice(0, 120)
      : crypto.randomUUID();
  const columnMapping =
    body.columnMapping && typeof body.columnMapping === "object"
      ? (body.columnMapping as Record<string, string>)
      : {};
  const planResolution =
    body.planResolution && typeof body.planResolution === "object"
      ? (body.planResolution as Record<string, string>)
      : {};
  const duplicateMode: ImportDuplicateMode =
    body.duplicateMode === "update_confirmed" ? "update_confirmed" : "skip";
  const confirmUpdateExisting = Boolean(body.confirmUpdateExisting);
  const appendUnmappedToNotes = Boolean(body.appendUnmappedToNotes);
  const saveMappingPreset = body.saveMappingPreset !== false;
  const localContext =
    body.localContext && typeof body.localContext === "object"
      ? (body.localContext as LocalClientImportContext)
      : undefined;

  const result = await commitBusinessImport({
    businessId,
    actorUserId: auth.context?.userId || null,
    actorName: auth.context?.fullName || auth.context?.email || "Business Admin",
    importType,
    fileName,
    fileSizeBytes,
    idempotencyKey,
    rows,
    columnMapping,
    planResolution,
    appendUnmappedToNotes,
    saveMappingPreset,
    duplicateMode,
    confirmUpdateExisting,
    localContext,
  });

  if (!result.ok) {
    return noStoreJson({ error: result.error }, { status: result.statusCode });
  }

  return noStoreJson(result, { status: result.alreadyCommitted ? 200 : 201 });
}
