import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import { MAX_IMPORT_FILE_BYTES } from "@/lib/import-engine";
import {
  autoDetectColumnMapping,
  getLatestSavedMapping,
  parseSpreadsheetFileBuffer,
} from "@/lib/import-server";
import { noStoreJson, verifySameOriginRequest } from "@/lib/security";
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

  const contentLength = Number(request.headers.get("content-length") || "0");
  // Allow multipart boundary overhead (~256 KB) above MAX_IMPORT_FILE_BYTES
  if (Number.isFinite(contentLength) && contentLength > MAX_IMPORT_FILE_BYTES + 262_144) {
    return noStoreJson(
      {
        error: `File exceeds the maximum allowed size of ${Math.round(MAX_IMPORT_FILE_BYTES / (1024 * 1024))} MB.`,
      },
      { status: 413 }
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return noStoreJson({ error: "Invalid multipart upload request." }, { status: 400 });
  }

  const file = formData.get("file");
  const rawType = formData.get("type");
  const importType: ImportType =
    rawType === "leads"
      ? "leads"
      : rawType === "member_payments"
        ? "member_payments"
        : "members";
  if (importType === "leads" && auth.context?.business?.leads_management_enabled === false) {
    return noStoreJson({ error: "Leads Management is disabled for this business." }, { status: 403 });
  }

  if (!(file instanceof File)) {
    return noStoreJson({ error: "Please select an Excel (.xlsx) or CSV (.csv) file." }, { status: 400 });
  }

  // Enforce size limit BEFORE reading full file into RAM
  if (file.size === 0) {
    return noStoreJson({ error: "Uploaded file is empty." }, { status: 400 });
  }
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    return noStoreJson(
      {
        error: `File exceeds the maximum allowed size of ${Math.round(MAX_IMPORT_FILE_BYTES / (1024 * 1024))} MB.`,
      },
      { status: 413 }
    );
  }

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  const parsed = await parseSpreadsheetFileBuffer({
    fileName: file.name,
    buffer,
  });

  if (!parsed.ok) {
    return noStoreJson({ error: parsed.error }, { status: parsed.statusCode });
  }

  const savedPreset = await getLatestSavedMapping(businessId, importType);
  const autoMapping = autoDetectColumnMapping(parsed.headers, importType, savedPreset);

  // Build sample values per column (first 3 non-empty cells) for easy manual mapping
  const sampleValues: Record<string, string[]> = {};
  for (const header of parsed.headers) {
    const samples: string[] = [];
    for (const row of parsed.rows) {
      const val = (row[header] || "").trim();
      if (val && !samples.includes(val)) {
        samples.push(val);
        if (samples.length >= 3) break;
      }
    }
    sampleValues[header] = samples;
  }

  return noStoreJson({
    fileName: file.name,
    fileSizeBytes: buffer.length,
    fileFormat: parsed.fileFormat,
    importType,
    totalRows: parsed.totalRows,
    headers: parsed.headers,
    sampleValues,
    autoMapping,
    usedSavedPreset: Boolean(savedPreset),
    rows: parsed.rows,
  });
}
