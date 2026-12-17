import "server-only";

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import Papa from "papaparse";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { allowLocalFallback } from "@/lib/security";
import { isMysqlConfigured } from "@/lib/db";
import {
  mysqlCreateProcessingImportJob,
  mysqlFinalizeImportJob,
  mysqlFindImportJobByIdempotency,
  mysqlGetBusinessImportJob,
  mysqlGetLatestSavedMapping,
  mysqlInsertImportedLeadChunk,
  mysqlInsertImportedMemberChunk,
  mysqlInsertImportedPaymentChunk,
  mysqlListBusinessImportJobs,
  mysqlLoadImportValidationContext,
  mysqlUpdateImportedLeadProfile,
  mysqlUpdateImportedMemberProfile,
} from "@/lib/mysql-import-server";
import { checkCanAddMembers } from "@/lib/member-capacity";
import {
  getSingleBusinessCapacitySummary,
  registerLocalMember,
  withBusinessCapacityLock,
} from "@/lib/member-capacity-server";
import {
  DEFAULT_BUSINESS_TIMEZONE,
  getBusinessLocalDateString,
} from "@/lib/attendance-utils";
import {
  IMPORT_BATCH_CHUNK_SIZE,
  MAX_IMPORT_FILE_BYTES,
  MAX_IMPORT_ROWS,
  autoDetectColumnMapping,
  normalizeExistingPhoneKey,
  sanitizeSpreadsheetCell,
  validateLeadRows,
  validateMemberRows,
  validatePaymentRows,
  type ExistingLeadSummary,
  type ExistingMemberSummary,
  type ExistingPaymentSummary,
  type ValidatedLeadRow,
  type ValidatedMemberRow,
  type ValidatedPaymentRow,
} from "@/lib/import-engine";
import type {
  ImportDuplicateMode,
  ImportErrorEntry,
  ImportJobRecord,
  ImportType,
  Lead,
  Member,
  MemberPayment,
  Membership,
  MembershipPlan,
} from "@/types";

const LOCAL_DIR = path.join(process.cwd(), ".memsubs-local-data");
const LOCAL_IMPORTS_FILE = path.join(LOCAL_DIR, "imports.json");

interface LocalImportStore {
  jobs: ImportJobRecord[];
  members: Member[];
  memberships: Membership[];
  leads: Lead[];
  payments: MemberPayment[];
  savedMappings: Record<string, Record<string, string>>; // key = `${businessId}:${importType}`
}

function readLocalImportStore(): LocalImportStore {
  try {
    if (fs.existsSync(LOCAL_IMPORTS_FILE)) {
      const raw = fs.readFileSync(LOCAL_IMPORTS_FILE, "utf-8");
      const parsed = JSON.parse(raw) as Partial<LocalImportStore>;
      return {
        jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [],
        members: Array.isArray(parsed.members) ? parsed.members : [],
        memberships: Array.isArray(parsed.memberships) ? parsed.memberships : [],
        leads: Array.isArray(parsed.leads) ? parsed.leads : [],
        payments: Array.isArray(parsed.payments) ? parsed.payments : [],
        savedMappings:
          parsed.savedMappings && typeof parsed.savedMappings === "object"
            ? parsed.savedMappings
            : {},
      };
    }
  } catch {
    // Fall back to empty store
  }
  return {
    jobs: [],
    members: [],
    memberships: [],
    leads: [],
    payments: [],
    savedMappings: {},
  };
}

function writeLocalImportStore(data: LocalImportStore) {
  try {
    if (!fs.existsSync(LOCAL_DIR)) fs.mkdirSync(LOCAL_DIR, { recursive: true });
    fs.writeFileSync(LOCAL_IMPORTS_FILE, JSON.stringify(data, null, 2), "utf-8");
  } catch (err) {
    console.error("Failed to persist local import store:", err);
  }
}

// ---------------------------------------------------------------------------
// 1. SECURE SPREADSHEET FILE PARSER (.xlsx + .csv)
// ---------------------------------------------------------------------------

function extractExcelCellText(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return "";
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return "";
    return val.toISOString().slice(0, 10);
  }
  if (typeof val === "number") {
    if (!Number.isFinite(val)) return "";
    return Number.isInteger(val) ? String(val) : String(val);
  }
  if (typeof val === "boolean") return val ? "true" : "false";
  if (typeof val === "string") return val.trim();
  if (typeof val === "object") {
    if ("text" in val && typeof val.text === "string") return val.text.trim();
    if ("richText" in val && Array.isArray(val.richText)) {
      return val.richText
        .map((r) => r.text || "")
        .join("")
        .trim();
    }
    if ("result" in val && val.result !== undefined && val.result !== null) {
      return extractExcelCellText(val.result as ExcelJS.CellValue);
    }
  }
  return String(val).trim();
}

export async function parseSpreadsheetFileBuffer(params: {
  fileName: string;
  buffer: Buffer;
}): Promise<
  | {
      ok: true;
      headers: string[];
      rows: Record<string, string>[];
      totalRows: number;
      fileFormat: "xlsx" | "csv";
    }
  | { ok: false; statusCode: number; error: string }
> {
  const { fileName, buffer } = params;
  const cleanName = (fileName || "").trim();
  const ext = path.extname(cleanName).toLowerCase();

  if (buffer.length === 0) {
    return { ok: false, statusCode: 400, error: "Uploaded file is empty." };
  }
  if (buffer.length > MAX_IMPORT_FILE_BYTES) {
    return {
      ok: false,
      statusCode: 413,
      error: `File exceeds the maximum allowed size of ${Math.round(MAX_IMPORT_FILE_BYTES / (1024 * 1024))} MB.`,
    };
  }
  if (ext === ".xlsm" || ext === ".xlsb") {
    return {
      ok: false,
      statusCode: 400,
      error:
        "Macro-enabled Excel files (.xlsm/.xlsb) are blocked for security. Please save as a standard .xlsx or .csv file.",
    };
  }
  if (ext === ".xls") {
    return {
      ok: false,
      statusCode: 400,
      error:
        "Legacy .xls format is not supported. Please open the file in Excel/Google Sheets and Save As .xlsx or .csv.",
    };
  }
  if (ext !== ".xlsx" && ext !== ".csv") {
    return {
      ok: false,
      statusCode: 400,
      error: "Unsupported file format. Please upload an Excel (.xlsx) or CSV (.csv) file.",
    };
  }

  if (ext === ".xlsx") {
    // Verify ZIP PK header magic bytes (50 4B 03 04)
    if (
      buffer.length < 4 ||
      buffer[0] !== 0x50 ||
      buffer[1] !== 0x4b ||
      buffer[2] !== 0x03 ||
      buffer[3] !== 0x04
    ) {
      return {
        ok: false,
        statusCode: 400,
        error: "Invalid .xlsx file signature. Please upload a genuine Excel (.xlsx) workbook.",
      };
    }

    // Inspect ZIP local file headers & central directory to guard against .xlsx zip bombs
    const MAX_XLSX_UNCOMPRESSED_BYTES = 25 * 1024 * 1024; // 25 MB max decompressed payload
    const MAX_XLSX_ZIP_ENTRIES = 250;
    let totalUncompressed = 0;
    let entryCount = 0;
    for (let i = 0; i <= buffer.length - 46; i++) {
      // Central Directory File Header signature: 0x02014b50 (PK\x01\x02)
      if (
        buffer[i] === 0x50 &&
        buffer[i + 1] === 0x4b &&
        buffer[i + 2] === 0x01 &&
        buffer[i + 3] === 0x02
      ) {
        entryCount += 1;
        const uncompressedSize = buffer.readUInt32LE(i + 24);
        totalUncompressed += uncompressedSize;
        if (entryCount > MAX_XLSX_ZIP_ENTRIES || totalUncompressed > MAX_XLSX_UNCOMPRESSED_BYTES) {
          return {
            ok: false,
            statusCode: 413,
            error: "Spreadsheet exceeds safe uncompressed size limits. Please upload a smaller .xlsx file.",
          };
        }
      }
    }

    try {
      const workbook = new ExcelJS.Workbook();
      const loadArg = buffer as unknown as Parameters<typeof workbook.xlsx.load>[0];
      await workbook.xlsx.load(loadArg);
      const sheet = workbook.worksheets[0];
      if (!sheet) {
        return { ok: false, statusCode: 400, error: "Excel workbook contains no worksheets." };
      }

      const rawHeaders: string[] = [];
      const seenHeaderCounts = new Map<string, number>();
      const headerRow = sheet.getRow(1);
      const colCount = Math.min(sheet.columnCount || headerRow.cellCount, 100);

      for (let c = 1; c <= colCount; c++) {
        let label = extractExcelCellText(headerRow.getCell(c).value);
        if (!label) continue;
        const count = seenHeaderCounts.get(label.toLowerCase()) || 0;
        seenHeaderCounts.set(label.toLowerCase(), count + 1);
        if (count > 0) label = `${label} (${count + 1})`;
        rawHeaders[c] = label;
      }

      const headers = rawHeaders.filter(Boolean);
      if (headers.length === 0) {
        return {
          ok: false,
          statusCode: 400,
          error: "Row 1 of the Excel sheet must contain column headings.",
        };
      }

      const rows: Record<string, string>[] = [];
      for (let r = 2; r <= sheet.rowCount; r++) {
        const row = sheet.getRow(r);
        const obj: Record<string, string> = {};
        let hasAnyValue = false;
        for (let c = 1; c <= colCount; c++) {
          const h = rawHeaders[c];
          if (!h) continue;
          const cellVal = extractExcelCellText(row.getCell(c).value);
          obj[h] = cellVal;
          if (cellVal) hasAnyValue = true;
        }
        if (hasAnyValue) {
          rows.push(obj);
          if (rows.length > MAX_IMPORT_ROWS) {
            return {
              ok: false,
              statusCode: 400,
              error: `File exceeds the maximum limit of ${MAX_IMPORT_ROWS.toLocaleString("en-IN")} rows per import. Please split into smaller batches.`,
            };
          }
        }
      }

      if (rows.length === 0) {
        return { ok: false, statusCode: 400, error: "No data rows found beneath the header row." };
      }

      return {
        ok: true,
        headers,
        rows,
        totalRows: rows.length,
        fileFormat: "xlsx",
      };
    } catch {
      return {
        ok: false,
        statusCode: 400,
        error: "Could not read the Excel (.xlsx) workbook. Ensure it is not password-protected or corrupted.",
      };
    }
  }

  // CSV parsing
  const text = buffer.toString("utf-8").replace(/^\uFEFF/, "");
  const parsed = Papa.parse<Record<string, unknown>>(text, {
    header: true,
    skipEmptyLines: "greedy",
  });

  const headers = (parsed.meta.fields || []).map((h) => h.trim()).filter(Boolean);
  if (headers.length === 0) {
    return {
      ok: false,
      statusCode: 400,
      error: "CSV file must contain column headings in the first row.",
    };
  }

  const rows: Record<string, string>[] = [];
  for (const raw of parsed.data) {
    const obj: Record<string, string> = {};
    let hasAny = false;
    for (const h of headers) {
      const val = raw[h] === null || raw[h] === undefined ? "" : String(raw[h]).trim();
      obj[h] = val;
      if (val) hasAny = true;
    }
    if (hasAny) {
      rows.push(obj);
      if (rows.length > MAX_IMPORT_ROWS) {
        return {
          ok: false,
          statusCode: 400,
          error: `File exceeds the maximum limit of ${MAX_IMPORT_ROWS.toLocaleString("en-IN")} rows per import. Please split into smaller batches.`,
        };
      }
    }
  }

  if (rows.length === 0) {
    return { ok: false, statusCode: 400, error: "CSV file contains no data rows." };
  }

  return {
    ok: true,
    headers,
    rows,
    totalRows: rows.length,
    fileFormat: "csv",
  };
}

// ---------------------------------------------------------------------------
// 2. IMPORT HISTORY & SAVED MAPPINGS
// ---------------------------------------------------------------------------

export async function getLatestSavedMapping(
  businessId: string,
  importType: ImportType
): Promise<Record<string, string> | null> {
  if (isMysqlConfigured()) {
    return mysqlGetLatestSavedMapping(businessId, importType);
  }

  const admin = createSupabaseAdminClient();
  if (admin) {
    const { data } = await admin
      .from("import_jobs")
      .select("column_mapping")
      .eq("business_id", businessId)
      .eq("import_type", importType)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (data?.column_mapping && typeof data.column_mapping === "object") {
      return data.column_mapping as Record<string, string>;
    }
  }

  if (!admin && allowLocalFallback()) {
    const store = readLocalImportStore();
    return store.savedMappings[`${businessId}:${importType}`] || null;
  }
  return null;
}

export async function listBusinessImportJobs(
  businessId: string,
  importType?: ImportType
): Promise<ImportJobRecord[]> {
  if (isMysqlConfigured()) {
    return mysqlListBusinessImportJobs(businessId, importType);
  }

  const admin = createSupabaseAdminClient();
  if (admin) {
    let query = admin
      .from("import_jobs")
      .select("*")
      .eq("business_id", businessId)
      .order("created_at", { ascending: false })
      .limit(50);

    if (importType) {
      query = query.eq("import_type", importType);
    }

    const { data, error } = await query;
    if (!error && Array.isArray(data)) {
      return data as ImportJobRecord[];
    }
  }

  if (!admin && allowLocalFallback()) {
    const store = readLocalImportStore();
    return store.jobs
      .filter(
        (j) =>
          j.business_id === businessId && (!importType || j.import_type === importType)
      )
      .slice(0, 50);
  }
  return [];
}

export async function getBusinessImportJob(
  businessId: string,
  jobId: string
): Promise<ImportJobRecord | null> {
  if (isMysqlConfigured()) {
    return mysqlGetBusinessImportJob(businessId, jobId);
  }

  const admin = createSupabaseAdminClient();
  if (admin) {
    const { data, error } = await admin
      .from("import_jobs")
      .select("*")
      .eq("business_id", businessId)
      .eq("id", jobId)
      .maybeSingle();

    if (!error && data) {
      return data as ImportJobRecord;
    }
  }

  if (!admin && allowLocalFallback()) {
    const store = readLocalImportStore();
    return (
      store.jobs.find((j) => j.business_id === businessId && j.id === jobId) || null
    );
  }
  return null;
}

// ---------------------------------------------------------------------------
// 3. CONTEXT FETCHING (STRICTLY SCOPED TO AUTHENTICATED BUSINESS)
// ---------------------------------------------------------------------------

export interface LocalClientImportContext {
  plans?: MembershipPlan[];
  members?: ExistingMemberSummary[];
  leads?: ExistingLeadSummary[];
  payments?: ExistingPaymentSummary[];
  timezone?: string;
}

async function loadBusinessValidationContext(
  businessId: string,
  localContext?: LocalClientImportContext
): Promise<{
  usingSupabase: boolean;
  timezone: string;
  plans: MembershipPlan[];
  existingMembers: ExistingMemberSummary[];
  existingLeads: ExistingLeadSummary[];
  existingPayments: ExistingPaymentSummary[];
  existingMemberCodes: Set<string>;
}> {
  if (isMysqlConfigured()) {
    return mysqlLoadImportValidationContext(businessId);
  }

  const admin = createSupabaseAdminClient();
  if (admin) {
    const [
      { data: biz },
      { data: planRows },
      { data: memberRows },
      { data: membershipRows },
      { data: leadRows },
      { data: paymentRows },
    ] = await Promise.all([
      admin.from("businesses").select("timezone").eq("id", businessId).maybeSingle(),
      admin
        .from("membership_plans")
        .select("*")
        .eq("business_id", businessId)
        .eq("is_active", true),
      admin
        .from("members")
        .select("id,member_code,full_name,phone")
        .eq("business_id", businessId)
        .limit(10000),
      admin
        .from("memberships")
        .select("id,member_id,plan_id")
        .eq("business_id", businessId)
        .order("created_at", { ascending: false })
        .limit(20000),
      admin
        .from("leads")
        .select("id,full_name,phone,status")
        .eq("business_id", businessId)
        .limit(10000),
      admin
        .from("member_payments")
        .select("id,member_id,amount,paid_at,transaction_ref")
        .eq("business_id", businessId)
        .limit(20000),
    ]);

    const planNameMap = new Map(
      ((planRows ?? []) as Array<{ id: string; name: string }>).map((p) => [p.id, p.name])
    );
    const mshipCounts = new Map<string, number>();
    const latestMsByMember = new Map<string, { id: string; planName: string }>();
    for (const ms of (membershipRows ?? []) as Array<{ id: string; member_id: string; plan_id: string }>) {
      mshipCounts.set(ms.member_id, (mshipCounts.get(ms.member_id) || 0) + 1);
      if (!latestMsByMember.has(ms.member_id)) {
        latestMsByMember.set(ms.member_id, {
          id: ms.id,
          planName: planNameMap.get(ms.plan_id) || "Membership",
        });
      }
    }

    const existingMembers: ExistingMemberSummary[] = (memberRows ?? []).map(
      (m: Record<string, unknown>) => ({
        id: String(m.id),
        member_code: String(m.member_code || ""),
        full_name: String(m.full_name || ""),
        phone: String(m.phone || ""),
        membership_count: mshipCounts.get(String(m.id)) || 0,
        current_membership_id: latestMsByMember.get(String(m.id))?.id,
        current_plan_name: latestMsByMember.get(String(m.id))?.planName,
      })
    );

    const existingLeads: ExistingLeadSummary[] = (leadRows ?? []).map(
      (l: Record<string, unknown>) => ({
        id: String(l.id),
        full_name: String(l.full_name || ""),
        phone: String(l.phone || ""),
        status: (l.status as ExistingLeadSummary["status"]) || "new",
      })
    );

    const existingPayments: ExistingPaymentSummary[] = (paymentRows ?? []).map(
      (p: Record<string, unknown>) => ({
        id: String(p.id),
        member_id: String(p.member_id),
        amount: Number(p.amount || 0),
        paid_date: String(p.paid_at || "").slice(0, 10),
        transaction_ref: p.transaction_ref ? String(p.transaction_ref) : undefined,
      })
    );

    return {
      usingSupabase: true,
      timezone: String(biz?.timezone || DEFAULT_BUSINESS_TIMEZONE),
      plans: (planRows ?? []) as MembershipPlan[],
      existingMembers,
      existingLeads,
      existingPayments,
      existingMemberCodes: new Set(existingMembers.map((m) => m.member_code.toLowerCase())),
    };
  }

  if (!allowLocalFallback()) {
    return {
      usingSupabase: true,
      timezone: DEFAULT_BUSINESS_TIMEZONE,
      plans: [],
      existingMembers: [],
      existingLeads: [],
      existingPayments: [],
      existingMemberCodes: new Set<string>(),
    };
  }

  // Local / demo fallback: merge persisted server imports for this business + client DataStore context
  const store = readLocalImportStore();
  const persistedMembers = store.members.filter((m) => m.business_id === businessId);
  const persistedMemberships = store.memberships.filter((ms) => ms.business_id === businessId);
  const persistedLeads = store.leads.filter((l) => l.business_id === businessId);
  const persistedPayments = store.payments.filter((p) => p.business_id === businessId);

  const mshipCounts = new Map<string, number>();
  for (const ms of persistedMemberships) {
    mshipCounts.set(ms.member_id, (mshipCounts.get(ms.member_id) || 0) + 1);
  }

  const belongsToBusiness = (item: unknown) => {
    const biz = (item as { business_id?: string } | null)?.business_id;
    return !biz || biz === businessId;
  };

  const memberByPhone = new Map<string, ExistingMemberSummary>();
  for (const m of (localContext?.members ?? []).filter(belongsToBusiness)) {
    const key = normalizeExistingPhoneKey(m.phone);
    if (key) memberByPhone.set(key, m);
  }
  for (const m of persistedMembers) {
    const key = normalizeExistingPhoneKey(m.phone);
    if (key && !memberByPhone.has(key)) {
      memberByPhone.set(key, {
        id: m.id,
        member_code: m.member_code,
        full_name: m.full_name,
        phone: m.phone,
        membership_count: mshipCounts.get(m.id) || (m.current_membership ? 1 : 0),
        current_membership_id: m.current_membership?.id,
        current_plan_name: m.current_membership?.plan_name,
      });
    }
  }

  const leadByPhone = new Map<string, ExistingLeadSummary>();
  for (const l of (localContext?.leads ?? []).filter(belongsToBusiness)) {
    const key = normalizeExistingPhoneKey(l.phone);
    if (key) leadByPhone.set(key, l);
  }
  for (const l of persistedLeads) {
    const key = normalizeExistingPhoneKey(l.phone);
    if (key && !leadByPhone.has(key)) {
      leadByPhone.set(key, {
        id: l.id,
        full_name: l.full_name,
        phone: l.phone,
        status: l.status,
      });
    }
  }

  const existingPayments: ExistingPaymentSummary[] = [
    ...(localContext?.payments ?? []).filter(belongsToBusiness),
    ...persistedPayments.map((p) => ({
      id: p.id,
      member_id: p.member_id,
      amount: p.amount,
      paid_date: (p.paid_at || "").slice(0, 10),
      transaction_ref: p.transaction_ref,
    })),
  ];

  const existingMembers = Array.from(memberByPhone.values());
  const existingLeads = Array.from(leadByPhone.values());

  return {
    usingSupabase: false,
    timezone: localContext?.timezone || DEFAULT_BUSINESS_TIMEZONE,
    plans: Array.isArray(localContext?.plans) ? localContext.plans.filter(belongsToBusiness) : [],
    existingMembers,
    existingLeads,
    existingPayments,
    existingMemberCodes: new Set(existingMembers.map((m) => m.member_code.toLowerCase())),
  };
}

// ---------------------------------------------------------------------------
// 4. VALIDATION ENDPOINT HANDLER
// ---------------------------------------------------------------------------

export async function validateBusinessImport(params: {
  businessId: string;
  importType: ImportType;
  rows: Record<string, string>[];
  columnMapping: Record<string, string>;
  planResolution?: Record<string, string>;
  appendUnmappedToNotes?: boolean;
  localContext?: LocalClientImportContext;
}) {
  const ctx = await loadBusinessValidationContext(params.businessId, params.localContext);
  const todayIso = getBusinessLocalDateString(new Date(), ctx.timezone);

  if (params.importType === "members") {
    const { results, unmatchedPlanLabels } = validateMemberRows({
      rows: params.rows,
      columnMapping: params.columnMapping,
      plans: ctx.plans,
      planResolution: params.planResolution,
      existingMembers: ctx.existingMembers,
      todayIso,
      appendUnmappedToNotes: params.appendUnmappedToNotes,
    });

    const summary = buildValidationSummary(results);
    return {
      importType: "members" as const,
      summary,
      unmatchedPlanLabels,
      availablePlans: ctx.plans.map((p) => ({
        id: p.id,
        name: p.name,
        price: p.price,
        duration_days: p.duration_days,
      })),
      rows: results,
    };
  }

  if (params.importType === "member_payments") {
    const { results } = validatePaymentRows({
      rows: params.rows,
      columnMapping: params.columnMapping,
      existingMembers: ctx.existingMembers,
      existingPayments: ctx.existingPayments,
      appendUnmappedToNotes: params.appendUnmappedToNotes,
    });

    const summary = buildValidationSummary(results);
    return {
      importType: "member_payments" as const,
      summary,
      unmatchedPlanLabels: [] as string[],
      availablePlans: ctx.plans.map((p) => ({
        id: p.id,
        name: p.name,
        price: p.price,
        duration_days: p.duration_days,
      })),
      rows: results,
    };
  }

  const { results } = validateLeadRows({
    rows: params.rows,
    columnMapping: params.columnMapping,
    plans: ctx.plans,
    existingLeads: ctx.existingLeads,
    appendUnmappedToNotes: params.appendUnmappedToNotes,
  });

  const summary = buildValidationSummary(results);
  return {
    importType: "leads" as const,
    summary,
    unmatchedPlanLabels: [] as string[],
    availablePlans: ctx.plans.map((p) => ({
      id: p.id,
      name: p.name,
      price: p.price,
      duration_days: p.duration_days,
    })),
    rows: results,
  };
}

function buildValidationSummary(
  rows: Array<{ outcome: "ready" | "error" | "duplicate_in_file" | "duplicate_existing" }>
) {
  let readyRows = 0;
  let invalidRows = 0;
  let duplicateInFileRows = 0;
  let duplicateExistingRows = 0;

  for (const r of rows) {
    if (r.outcome === "ready") readyRows += 1;
    else if (r.outcome === "error") invalidRows += 1;
    else if (r.outcome === "duplicate_in_file") duplicateInFileRows += 1;
    else if (r.outcome === "duplicate_existing") duplicateExistingRows += 1;
  }

  return {
    totalRows: rows.length,
    validRows: readyRows + duplicateInFileRows + duplicateExistingRows,
    invalidRows,
    duplicateInFileRows,
    duplicateExistingRows,
    duplicateRows: duplicateInFileRows + duplicateExistingRows,
    readyRows,
  };
}

// ---------------------------------------------------------------------------
// 5. IDEMPOTENT BATCH COMMIT (NO FAKE PAYMENTS, PRESERVES EXISTING HISTORY)
// ---------------------------------------------------------------------------

function generateNextMemberCode(existingCodes: Set<string>, seqRef: { next: number }): string {
  while (true) {
    const code = `MEM-${seqRef.next}`;
    seqRef.next += 1;
    if (!existingCodes.has(code.toLowerCase())) {
      existingCodes.add(code.toLowerCase());
      return code;
    }
  }
}

export async function commitBusinessImport(params: {
  businessId: string;
  actorUserId?: string | null;
  actorName: string;
  importType: ImportType;
  fileName: string;
  fileSizeBytes: number;
  idempotencyKey: string;
  rows: Record<string, string>[];
  columnMapping: Record<string, string>;
  planResolution?: Record<string, string>;
  appendUnmappedToNotes?: boolean;
  saveMappingPreset?: boolean;
  duplicateMode: ImportDuplicateMode;
  confirmUpdateExisting: boolean;
  localContext?: LocalClientImportContext;
}): Promise<
  | {
      ok: true;
      alreadyCommitted: boolean;
      job: ImportJobRecord;
      importedMembers: Member[];
      updatedMembers: Array<{ id: string; updates: Partial<Member> }>;
      importedMemberships: Membership[];
      importedLeads: Lead[];
      updatedLeads: Array<{ id: string; updates: Partial<Lead> }>;
      importedHistoricalPayments?: MemberPayment[];
    }
  | {
      ok: false;
      statusCode: number;
      error: string;
    }
> {
  if (params.importType === "members") {
    return withBusinessCapacityLock(params.businessId, () =>
      commitBusinessImportInternal(params)
    );
  }
  return commitBusinessImportInternal(params);
}

async function commitBusinessImportInternal(params: {
  businessId: string;
  actorUserId?: string | null;
  actorName: string;
  importType: ImportType;
  fileName: string;
  fileSizeBytes: number;
  idempotencyKey: string;
  rows: Record<string, string>[];
  columnMapping: Record<string, string>;
  planResolution?: Record<string, string>;
  appendUnmappedToNotes?: boolean;
  saveMappingPreset?: boolean;
  duplicateMode: ImportDuplicateMode;
  confirmUpdateExisting: boolean;
  localContext?: LocalClientImportContext;
}): Promise<
  | {
      ok: true;
      alreadyCommitted: boolean;
      job: ImportJobRecord;
      importedMembers: Member[];
      updatedMembers: Array<{ id: string; updates: Partial<Member> }>;
      importedMemberships: Membership[];
      importedLeads: Lead[];
      updatedLeads: Array<{ id: string; updates: Partial<Lead> }>;
      importedHistoricalPayments?: MemberPayment[];
    }
  | {
      ok: false;
      statusCode: number;
      error: string;
    }
> {
  const safeDuplicateMode: ImportDuplicateMode =
    params.duplicateMode === "update_confirmed" && params.confirmUpdateExisting
      ? "update_confirmed"
      : "skip";

  const useMysql = isMysqlConfigured();
  const admin = useMysql ? null : createSupabaseAdminClient();

  // 1. Idempotency guard (prevent double-submit duplicates)
  if (useMysql) {
    const existingJob = await mysqlFindImportJobByIdempotency(
      params.businessId,
      params.idempotencyKey
    );
    if (existingJob) {
      return {
        ok: true,
        alreadyCommitted: true,
        job: existingJob,
        importedMembers: [],
        updatedMembers: [],
        importedMemberships: [],
        importedLeads: [],
        updatedLeads: [],
      };
    }
  } else if (admin) {
    const { data: existingJob } = await admin
      .from("import_jobs")
      .select("*")
      .eq("business_id", params.businessId)
      .eq("idempotency_key", params.idempotencyKey)
      .maybeSingle();

    if (existingJob) {
      return {
        ok: true,
        alreadyCommitted: true,
        job: existingJob as ImportJobRecord,
        importedMembers: [],
        updatedMembers: [],
        importedMemberships: [],
        importedLeads: [],
        updatedLeads: [],
      };
    }
  } else {
    if (!allowLocalFallback()) {
      return {
        ok: false,
        statusCode: 503,
        error: "Import service is unavailable.",
      };
    }
    const localStore = readLocalImportStore();
    const existingLocal = localStore.jobs.find(
      (j) => j.business_id === params.businessId && j.idempotency_key === params.idempotencyKey
    );
    if (existingLocal) {
      return {
        ok: true,
        alreadyCommitted: true,
        job: existingLocal,
        importedMembers: [],
        updatedMembers: [],
        importedMemberships: [],
        importedLeads: [],
        updatedLeads: [],
      };
    }
  }

  // 2. Authoritative server-side re-validation
  const ctx = await loadBusinessValidationContext(params.businessId, params.localContext);
  const todayIso = getBusinessLocalDateString(new Date(), ctx.timezone);
  const jobId = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  const errorReport: ImportErrorEntry[] = [];

  const importedMembers: Member[] = [];
  const updatedMembers: Array<{ id: string; updates: Partial<Member> }> = [];
  const importedMemberships: Membership[] = [];
  const importedLeads: Lead[] = [];
  const updatedLeads: Array<{ id: string; updates: Partial<Lead> }> = [];
  const importedHistoricalPayments: MemberPayment[] = [];

  let totalRows = 0;
  let validRows = 0;
  let importedRows = 0;
  let updatedRows = 0;
  let skippedRows = 0;
  let failedRows = 0;

  if (params.importType === "members") {
    const { results } = validateMemberRows({
      rows: params.rows,
      columnMapping: params.columnMapping,
      plans: ctx.plans,
      planResolution: params.planResolution,
      existingMembers: ctx.existingMembers,
      todayIso,
      appendUnmappedToNotes: params.appendUnmappedToNotes,
    });

    totalRows = results.length;
    const seqRef = { next: ctx.existingMembers.length + 101 };
    const toInsert: ValidatedMemberRow[] = [];
    const toUpdate: ValidatedMemberRow[] = [];

    for (const row of results) {
      if (row.outcome === "error") {
        failedRows += 1;
        errorReport.push({
          rowNumber: row.rowNumber,
          status: "error",
          reason: row.errors.join(" "),
          rawValues: row.rawValues,
        });
      } else if (row.outcome === "duplicate_in_file") {
        validRows += 1;
        skippedRows += 1;
        errorReport.push({
          rowNumber: row.rowNumber,
          status: "duplicate_in_file",
          reason: `Duplicate mobile number inside uploaded file (already seen on row ${row.duplicateInfo?.firstRowNumber}).`,
          rawValues: row.rawValues,
        });
      } else if (row.outcome === "duplicate_existing") {
        validRows += 1;
        if (safeDuplicateMode === "update_confirmed" && row.parsed && row.duplicateInfo?.existingMemberId) {
          toUpdate.push(row);
        } else {
          skippedRows += 1;
          errorReport.push({
            rowNumber: row.rowNumber,
            status: "duplicate_existing",
            reason: `Skipped: Member already exists (${row.duplicateInfo?.existingMemberName || "Existing"} / ${row.duplicateInfo?.existingMemberCode || "ID"}${
              (row.duplicateInfo?.existingMembershipCount || 0) > 0
                ? `, ${row.duplicateInfo?.existingMembershipCount} historical membership(s)`
                : ""
            }).`,
            rawValues: row.rawValues,
          });
        }
      } else if (row.outcome === "ready" && row.parsed) {
        validRows += 1;
        toInsert.push(row);
      }
    }

    if (toInsert.length > 0) {
      const capacity = await getSingleBusinessCapacitySummary(params.businessId);
      const capacityCheck = checkCanAddMembers(capacity, toInsert.length);
      if (!capacityCheck.allowed) {
        return {
          ok: false,
          statusCode: 403,
          error: capacityCheck.error,
        };
      }
    }

    // Create processing import_job row first so FK import_job_id is valid
    if (useMysql) {
      await mysqlCreateProcessingImportJob({
        id: jobId,
        businessId: params.businessId,
        importType: "members",
        fileName: params.fileName,
        fileSizeBytes: params.fileSizeBytes,
        duplicateMode: safeDuplicateMode,
        idempotencyKey: params.idempotencyKey,
        totalRows,
        validRows,
        columnMapping: params.columnMapping,
        actorUserId: params.actorUserId || null,
        actorName: params.actorName,
      });
    } else if (admin) {
      await admin.from("import_jobs").insert({
        id: jobId,
        business_id: params.businessId,
        import_type: "members",
        file_name: params.fileName,
        file_size_bytes: params.fileSizeBytes,
        status: "processing",
        duplicate_mode: safeDuplicateMode,
        idempotency_key: params.idempotencyKey,
        total_rows: totalRows,
        valid_rows: validRows,
        column_mapping: params.columnMapping,
        imported_by_user_id: params.actorUserId || null,
        imported_by_name: params.actorName,
      });
    }

    // Batch insert new members (chunks of 100) — NEVER creating fake member_payments!
    for (let i = 0; i < toInsert.length; i += IMPORT_BATCH_CHUNK_SIZE) {
      const chunk = toInsert.slice(i, i + IMPORT_BATCH_CHUNK_SIZE);
      const memberInsertPayloads: Array<Record<string, unknown>> = [];
      const membershipInsertPayloads: Array<Record<string, unknown>> = [];
      const chunkMembers: Member[] = [];
      const chunkMemberships: Membership[] = [];

      for (const row of chunk) {
        const p = row.parsed!;
        const memberId = crypto.randomUUID();
        const memberCode =
          p.member_code && !ctx.existingMemberCodes.has(p.member_code.toLowerCase())
            ? (ctx.existingMemberCodes.add(p.member_code.toLowerCase()), p.member_code)
            : generateNextMemberCode(ctx.existingMemberCodes, seqRef);

        let membershipObj: Membership | undefined;
        if (p.membershipMode === "with_membership" && p.membership) {
          const membershipId = crypto.randomUUID();
          membershipObj = {
            id: membershipId,
            business_id: params.businessId,
            member_id: memberId,
            plan_id: p.membership.plan_id,
            plan_name: p.membership.plan_name,
            start_date: p.membership.start_date,
            end_date: p.membership.end_date,
            grace_until_date: p.membership.grace_until_date,
            plan_fee: p.membership.plan_fee,
            discount: p.membership.discount,
            final_amount: p.membership.final_amount,
            paid_amount: p.membership.paid_amount,
            balance_amount: p.membership.balance_amount,
            status: p.membership.status,
            action_type: "initial",
            data_source: "import",
            import_job_id: jobId,
            notes: p.notes
              ? `[Imported] ${p.notes}`
              : "Imported historical membership record",
            created_at: nowIso,
          };
          chunkMemberships.push(membershipObj);
          membershipInsertPayloads.push({
            id: membershipId,
            business_id: params.businessId,
            member_id: memberId,
            plan_id: p.membership.plan_id,
            start_date: p.membership.start_date,
            end_date: p.membership.end_date,
            grace_until_date: p.membership.grace_until_date,
            plan_fee: p.membership.plan_fee,
            discount: p.membership.discount,
            final_amount: p.membership.final_amount,
            paid_amount: p.membership.paid_amount,
            balance_amount: p.membership.balance_amount,
            status: p.membership.status,
            data_source: "import",
            import_job_id: jobId,
            notes: membershipObj.notes,
          });
        }

        const memberObj: Member = {
          id: memberId,
          business_id: params.businessId,
          member_code: memberCode,
          full_name: p.full_name,
          phone: p.phone,
          email: p.email,
          gender: p.gender,
          date_of_birth: p.date_of_birth,
          blood_group: p.blood_group,
          address: p.address,
          city: p.city,
          emergency_contact_name: p.emergency_contact_name,
          emergency_contact_phone: p.emergency_contact_phone,
          join_date: p.join_date,
          status: p.derivedMemberStatus,
          notes: p.notes,
          import_job_id: jobId,
          created_at: nowIso,
          updated_at: nowIso,
          current_membership: membershipObj,
        };

        chunkMembers.push(memberObj);
        memberInsertPayloads.push({
          id: memberId,
          business_id: params.businessId,
          member_code: memberCode,
          full_name: p.full_name,
          phone: p.phone,
          email: p.email || null,
          gender: p.gender || null,
          date_of_birth: p.date_of_birth || null,
          blood_group: p.blood_group || null,
          address: p.address || null,
          city: p.city || null,
          emergency_contact_name: p.emergency_contact_name || null,
          emergency_contact_phone: p.emergency_contact_phone || null,
          join_date: p.join_date,
          status: p.derivedMemberStatus === "upcoming" ? "active" : p.derivedMemberStatus,
          notes: p.notes || null,
          import_job_id: jobId,
        });
      }

      if (useMysql) {
        const { memberOk, membershipOk } = await mysqlInsertImportedMemberChunk({
          businessId: params.businessId,
          members: chunkMembers,
          memberships: chunkMemberships,
        });
        if (!memberOk) {
          for (const r of chunk) {
            failedRows += 1;
            errorReport.push({
              rowNumber: r.rowNumber,
              status: "error",
              reason: "Could not save member record. Check for duplicate phone or invalid fields.",
              rawValues: r.rawValues,
            });
          }
          continue;
        }
        if (!membershipOk) {
          for (const r of chunk) {
            errorReport.push({
              rowNumber: r.rowNumber,
              status: "error",
              reason: "Member created, but membership record could not be saved.",
              rawValues: r.rawValues,
            });
          }
        }
      } else if (admin) {
        const { error: memErr } = await admin.from("members").insert(memberInsertPayloads);
        if (memErr) {
          console.error("Import member batch insert error:", memErr);
          for (const r of chunk) {
            failedRows += 1;
            errorReport.push({
              rowNumber: r.rowNumber,
              status: "error",
              reason: "Could not save member record. Check for duplicate phone or invalid fields.",
              rawValues: r.rawValues,
            });
          }
          continue;
        }
        if (membershipInsertPayloads.length > 0) {
          const { error: msErr } = await admin.from("memberships").insert(membershipInsertPayloads);
          if (msErr) {
            console.error("Import membership batch insert error:", msErr);
            for (const r of chunk) {
              errorReport.push({
                rowNumber: r.rowNumber,
                status: "error",
                reason: "Member created, but membership record could not be saved.",
                rawValues: r.rawValues,
              });
            }
          }
        }
      }

      importedMembers.push(...chunkMembers);
      importedMemberships.push(...chunkMemberships);
      importedRows += chunkMembers.length;
    }

    // Confirmed non-destructive updates for existing members (fills blank profile fields & appends notes ONLY; NEVER overwrites memberships/payments!)
    const dateStamp = new Date().toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });

    for (const row of toUpdate) {
      const p = row.parsed!;
      const existingId = row.duplicateInfo!.existingMemberId!;
      const profileUpdates: Partial<Member> = {};

      if (useMysql) {
        const updated = await mysqlUpdateImportedMemberProfile({
          businessId: params.businessId,
          memberId: existingId,
          dateStamp,
          candidate: p,
        });
        Object.assign(profileUpdates, updated);
      } else if (admin) {
        const { data: current } = await admin
          .from("members")
          .select("email,date_of_birth,gender,blood_group,address,city,emergency_contact_name,emergency_contact_phone,notes")
          .eq("id", existingId)
          .eq("business_id", params.businessId)
          .maybeSingle();

        if (current) {
          if (!current.email && p.email) profileUpdates.email = p.email;
          if (!current.date_of_birth && p.date_of_birth) profileUpdates.date_of_birth = p.date_of_birth;
          if (!current.gender && p.gender) profileUpdates.gender = p.gender;
          if (!current.blood_group && p.blood_group) profileUpdates.blood_group = p.blood_group;
          if (!current.address && p.address) profileUpdates.address = p.address;
          if (!current.city && p.city) profileUpdates.city = p.city;
          if (!current.emergency_contact_name && p.emergency_contact_name) {
            profileUpdates.emergency_contact_name = p.emergency_contact_name;
          }
          if (!current.emergency_contact_phone && p.emergency_contact_phone) {
            profileUpdates.emergency_contact_phone = p.emergency_contact_phone;
          }
          if (p.notes) {
            const appended = `[Imported ${dateStamp}] ${p.notes}`;
            profileUpdates.notes = current.notes ? `${current.notes}\n${appended}` : appended;
          }

          if (Object.keys(profileUpdates).length > 0) {
            await admin
              .from("members")
              .update(profileUpdates)
              .eq("id", existingId)
              .eq("business_id", params.businessId);
          }
        }
      } else {
        // Local mode: pass candidate profile fields so DataStore fills only blank fields & appends notes safely
        if (p.email) profileUpdates.email = p.email;
        if (p.date_of_birth) profileUpdates.date_of_birth = p.date_of_birth;
        if (p.gender) profileUpdates.gender = p.gender;
        if (p.blood_group) profileUpdates.blood_group = p.blood_group;
        if (p.address) profileUpdates.address = p.address;
        if (p.city) profileUpdates.city = p.city;
        if (p.emergency_contact_name) profileUpdates.emergency_contact_name = p.emergency_contact_name;
        if (p.emergency_contact_phone) profileUpdates.emergency_contact_phone = p.emergency_contact_phone;
        if (p.notes) profileUpdates.notes = `[Imported ${dateStamp}] ${p.notes}`;
      }

      updatedMembers.push({ id: existingId, updates: profileUpdates });
      updatedRows += 1;
    }
  } else if (params.importType === "member_payments") {
    // CONTROLLED HISTORICAL MEMBER PAYMENTS IMPORT (Append-only, data_source='import', never overwrites confirmed payments!)
    const { results } = validatePaymentRows({
      rows: params.rows,
      columnMapping: params.columnMapping,
      existingMembers: ctx.existingMembers,
      existingPayments: ctx.existingPayments,
      appendUnmappedToNotes: params.appendUnmappedToNotes,
    });

    totalRows = results.length;
    const toInsert: ValidatedPaymentRow[] = [];

    for (const row of results) {
      if (row.outcome === "error") {
        failedRows += 1;
        errorReport.push({
          rowNumber: row.rowNumber,
          status: "error",
          reason: row.errors.join(" "),
          rawValues: row.rawValues,
        });
      } else if (row.outcome === "duplicate_in_file") {
        validRows += 1;
        skippedRows += 1;
        errorReport.push({
          rowNumber: row.rowNumber,
          status: "duplicate_in_file",
          reason: `Duplicate payment entry inside file (matches row ${row.duplicateInfo?.firstRowNumber}).`,
          rawValues: row.rawValues,
        });
      } else if (row.outcome === "duplicate_existing") {
        validRows += 1;
        skippedRows += 1;
        errorReport.push({
          rowNumber: row.rowNumber,
          status: "duplicate_existing",
          reason: "Skipped: Matching payment already exists (existing payments are never overwritten).",
          rawValues: row.rawValues,
        });
      } else if (row.outcome === "ready" && row.parsed) {
        validRows += 1;
        toInsert.push(row);
      }
    }

    if (useMysql) {
      await mysqlCreateProcessingImportJob({
        id: jobId,
        businessId: params.businessId,
        importType: "member_payments",
        fileName: params.fileName,
        fileSizeBytes: params.fileSizeBytes,
        duplicateMode: "skip",
        idempotencyKey: params.idempotencyKey,
        totalRows,
        validRows,
        columnMapping: params.columnMapping,
        actorUserId: params.actorUserId || null,
        actorName: params.actorName,
      });
    } else if (admin) {
      await admin.from("import_jobs").insert({
        id: jobId,
        business_id: params.businessId,
        import_type: "member_payments",
        file_name: params.fileName,
        file_size_bytes: params.fileSizeBytes,
        status: "processing",
        duplicate_mode: "skip",
        idempotency_key: params.idempotencyKey,
        total_rows: totalRows,
        valid_rows: validRows,
        column_mapping: params.columnMapping,
        imported_by_user_id: params.actorUserId || null,
        imported_by_name: params.actorName,
      });
    }

    for (let i = 0; i < toInsert.length; i += IMPORT_BATCH_CHUNK_SIZE) {
      const chunk = toInsert.slice(i, i + IMPORT_BATCH_CHUNK_SIZE);
      const dbPayloads: Array<Record<string, unknown>> = [];
      const chunkPayments: MemberPayment[] = [];

      for (const row of chunk) {
        const p = row.parsed!;
        const payId = crypto.randomUUID();
        const paidAtIso = `${p.payment_date}T12:00:00Z`;
        const paymentObj: MemberPayment = {
          id: payId,
          business_id: params.businessId,
          membership_id: p.membership_id,
          member_id: p.member_id,
          member_name: p.member_name,
          plan_name: p.plan_name,
          amount: p.amount,
          payment_mode: p.payment_mode,
          transaction_ref: p.transaction_ref || `HIST-${payId.slice(0, 6).toUpperCase()}`,
          status: p.status,
          data_source: "import",
          import_job_id: jobId,
          notes: p.notes,
          paid_at: paidAtIso,
        };
        chunkPayments.push(paymentObj);
        dbPayloads.push({
          id: payId,
          business_id: params.businessId,
          membership_id: p.membership_id,
          member_id: p.member_id,
          amount: p.amount,
          payment_mode: p.payment_mode,
          transaction_ref: paymentObj.transaction_ref,
          status: p.status,
          data_source: "import",
          import_job_id: jobId,
          notes: p.notes || null,
          paid_at: paidAtIso,
        });
      }

      if (useMysql) {
        const payOk = await mysqlInsertImportedPaymentChunk({
          businessId: params.businessId,
          payments: chunkPayments,
        });
        if (!payOk) {
          for (const r of chunk) {
            failedRows += 1;
            errorReport.push({
              rowNumber: r.rowNumber,
              status: "error",
              reason: "Could not save payment record. Check member reference or payment values.",
              rawValues: r.rawValues,
            });
          }
          continue;
        }
      } else if (admin) {
        const { error: payErr } = await admin.from("member_payments").insert(dbPayloads);
        if (payErr) {
          console.error("Import payment batch insert error:", payErr);
          for (const r of chunk) {
            failedRows += 1;
            errorReport.push({
              rowNumber: r.rowNumber,
              status: "error",
              reason: "Could not save payment record. Check member reference or payment values.",
              rawValues: r.rawValues,
            });
          }
          continue;
        }
      }

      importedHistoricalPayments.push(...chunkPayments);
      importedRows += chunkPayments.length;
    }
  } else {
    // LEADS IMPORT
    const { results } = validateLeadRows({
      rows: params.rows,
      columnMapping: params.columnMapping,
      plans: ctx.plans,
      existingLeads: ctx.existingLeads,
      appendUnmappedToNotes: params.appendUnmappedToNotes,
    });

    totalRows = results.length;
    const toInsert: ValidatedLeadRow[] = [];
    const toUpdate: ValidatedLeadRow[] = [];

    for (const row of results) {
      if (row.outcome === "error") {
        failedRows += 1;
        errorReport.push({
          rowNumber: row.rowNumber,
          status: "error",
          reason: row.errors.join(" "),
          rawValues: row.rawValues,
        });
      } else if (row.outcome === "duplicate_in_file") {
        validRows += 1;
        skippedRows += 1;
        errorReport.push({
          rowNumber: row.rowNumber,
          status: "duplicate_in_file",
          reason: `Duplicate mobile number inside uploaded file (already seen on row ${row.duplicateInfo?.firstRowNumber}).`,
          rawValues: row.rawValues,
        });
      } else if (row.outcome === "duplicate_existing") {
        validRows += 1;
        if (safeDuplicateMode === "update_confirmed" && row.parsed && row.duplicateInfo?.existingLeadId) {
          toUpdate.push(row);
        } else {
          skippedRows += 1;
          errorReport.push({
            rowNumber: row.rowNumber,
            status: "duplicate_existing",
            reason: `Skipped: Lead already exists (${row.duplicateInfo?.existingLeadName || "Existing"}, stage: ${row.duplicateInfo?.existingLeadStatus || "new"}).`,
            rawValues: row.rawValues,
          });
        }
      } else if (row.outcome === "ready" && row.parsed) {
        validRows += 1;
        toInsert.push(row);
      }
    }

    if (useMysql) {
      await mysqlCreateProcessingImportJob({
        id: jobId,
        businessId: params.businessId,
        importType: "leads",
        fileName: params.fileName,
        fileSizeBytes: params.fileSizeBytes,
        duplicateMode: safeDuplicateMode,
        idempotencyKey: params.idempotencyKey,
        totalRows,
        validRows,
        columnMapping: params.columnMapping,
        actorUserId: params.actorUserId || null,
        actorName: params.actorName,
      });
    } else if (admin) {
      await admin.from("import_jobs").insert({
        id: jobId,
        business_id: params.businessId,
        import_type: "leads",
        file_name: params.fileName,
        file_size_bytes: params.fileSizeBytes,
        status: "processing",
        duplicate_mode: safeDuplicateMode,
        idempotency_key: params.idempotencyKey,
        total_rows: totalRows,
        valid_rows: validRows,
        column_mapping: params.columnMapping,
        imported_by_user_id: params.actorUserId || null,
        imported_by_name: params.actorName,
      });
    }

    for (let i = 0; i < toInsert.length; i += IMPORT_BATCH_CHUNK_SIZE) {
      const chunk = toInsert.slice(i, i + IMPORT_BATCH_CHUNK_SIZE);
      const leadPayloads: Array<Record<string, unknown>> = [];
      const chunkLeads: Lead[] = [];

      for (const row of chunk) {
        const p = row.parsed!;
        const leadId = crypto.randomUUID();
        const enquiryIso = p.enquiry_date ? `${p.enquiry_date}T09:00:00Z` : nowIso;

        const leadObj: Lead = {
          id: leadId,
          business_id: params.businessId,
          full_name: p.full_name,
          phone: p.phone,
          email: p.email,
          source: p.source,
          status: p.status,
          interested_plan_id: p.interested_plan_id,
          interested_service: p.interested_service,
          latest_enquiry_at: enquiryIso,
          next_followup_date: p.next_followup_date,
          notes: p.notes,
          import_job_id: jobId,
          created_at: enquiryIso,
        };
        chunkLeads.push(leadObj);
        leadPayloads.push({
          id: leadId,
          business_id: params.businessId,
          full_name: p.full_name,
          phone: p.phone,
          email: p.email || null,
          source: p.source,
          status: p.status,
          interested_plan_id: p.interested_plan_id || null,
          interested_service: p.interested_service || null,
          latest_enquiry_at: enquiryIso,
          next_followup_date: p.next_followup_date || null,
          notes: p.notes || null,
          import_job_id: jobId,
          created_at: enquiryIso,
        });
      }

      if (useMysql) {
        const leadOk = await mysqlInsertImportedLeadChunk({
          businessId: params.businessId,
          leads: chunkLeads,
        });
        if (!leadOk) {
          for (const r of chunk) {
            failedRows += 1;
            errorReport.push({
              rowNumber: r.rowNumber,
              status: "error",
              reason: "Could not save enquiry record. Check phone format or duplicate entries.",
              rawValues: r.rawValues,
            });
          }
          continue;
        }
      } else if (admin) {
        const { error: leadErr } = await admin.from("leads").insert(leadPayloads);
        if (leadErr) {
          console.error("Import lead batch insert error:", leadErr);
          for (const r of chunk) {
            failedRows += 1;
            errorReport.push({
              rowNumber: r.rowNumber,
              status: "error",
              reason: "Could not save enquiry record. Check phone format or duplicate entries.",
              rawValues: r.rawValues,
            });
          }
          continue;
        }
      }

      importedLeads.push(...chunkLeads);
      importedRows += chunkLeads.length;
    }

    // Confirmed non-destructive lead updates (preserves existing status, existing follow-up date & existing notes)
    const dateStamp = new Date().toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });

    for (const row of toUpdate) {
      const p = row.parsed!;
      const existingId = row.duplicateInfo!.existingLeadId!;
      const leadUpdates: Partial<Lead> = {};

      if (useMysql) {
        const updated = await mysqlUpdateImportedLeadProfile({
          businessId: params.businessId,
          leadId: existingId,
          dateStamp,
          candidate: p,
        });
        Object.assign(leadUpdates, updated);
      } else if (admin) {
        const { data: current } = await admin
          .from("leads")
          .select("email,interested_service,interested_plan_id,next_followup_date,notes")
          .eq("id", existingId)
          .eq("business_id", params.businessId)
          .maybeSingle();

        if (current) {
          if (!current.email && p.email) leadUpdates.email = p.email;
          if (!current.interested_service && p.interested_service) {
            leadUpdates.interested_service = p.interested_service;
          }
          if (!current.interested_plan_id && p.interested_plan_id) {
            leadUpdates.interested_plan_id = p.interested_plan_id;
          }
          if (!current.next_followup_date && p.next_followup_date) {
            leadUpdates.next_followup_date = p.next_followup_date;
          }
          if (p.notes) {
            const appended = `[Imported ${dateStamp}] ${p.notes}`;
            leadUpdates.notes = current.notes ? `${current.notes}\n${appended}` : appended;
          }
          if (Object.keys(leadUpdates).length > 0) {
            await admin
              .from("leads")
              .update(leadUpdates)
              .eq("id", existingId)
              .eq("business_id", params.businessId);
          }
        }
      } else {
        if (p.email) leadUpdates.email = p.email;
        if (p.interested_service) leadUpdates.interested_service = p.interested_service;
        if (p.interested_plan_id) leadUpdates.interested_plan_id = p.interested_plan_id;
        if (p.next_followup_date) leadUpdates.next_followup_date = p.next_followup_date;
        if (p.notes) leadUpdates.notes = `[Imported ${dateStamp}] ${p.notes}`;
      }

      updatedLeads.push({ id: existingId, updates: leadUpdates });
      updatedRows += 1;
    }
  }

  const completedIso = new Date().toISOString();
  const finalStatus: ImportJobRecord["status"] =
    failedRows > 0 && importedRows === 0 && updatedRows === 0
      ? "failed"
      : failedRows > 0 || skippedRows > 0
        ? "completed_with_errors"
        : "completed";

  const job: ImportJobRecord = {
    id: jobId,
    business_id: params.businessId,
    import_type: params.importType,
    file_name: params.fileName,
    file_size_bytes: params.fileSizeBytes,
    status: finalStatus,
    duplicate_mode: safeDuplicateMode,
    idempotency_key: params.idempotencyKey,
    total_rows: totalRows,
    valid_rows: validRows,
    imported_rows: importedRows,
    updated_rows: updatedRows,
    skipped_rows: skippedRows,
    failed_rows: failedRows,
    column_mapping: params.columnMapping,
    error_report: errorReport.slice(0, 2000),
    imported_by_user_id: params.actorUserId || null,
    imported_by_name: params.actorName,
    created_at: nowIso,
    completed_at: completedIso,
  };

  if (useMysql) {
    await mysqlFinalizeImportJob({
      job,
      actorName: params.actorName,
    });
  } else if (admin) {
    await admin
      .from("import_jobs")
      .update({
        status: finalStatus,
        imported_rows: importedRows,
        updated_rows: updatedRows,
        skipped_rows: skippedRows,
        failed_rows: failedRows,
        error_report: job.error_report,
        completed_at: completedIso,
      })
      .eq("id", jobId)
      .eq("business_id", params.businessId);

    await admin.from("activity_logs").insert({
      business_id: params.businessId,
      user_name: params.actorName,
      entity_type: "import",
      entity_id: jobId,
      action:
        params.importType === "members"
          ? "Members Imported"
          : params.importType === "member_payments"
            ? "Historical Payments Imported"
            : "Leads Imported",
      description: `File "${params.fileName}": ${importedRows} imported, ${updatedRows} updated, ${skippedRows} skipped, ${failedRows} failed.`,
    });
  } else {
    const store = readLocalImportStore();
    store.jobs.unshift(job);
    if (store.jobs.length > 200) store.jobs.length = 200;

    if (params.saveMappingPreset !== false) {
      store.savedMappings[`${params.businessId}:${params.importType}`] = params.columnMapping;
    }

    if (importedMembers.length > 0) {
      store.members.unshift(...importedMembers);
    }
    if (importedMemberships.length > 0) {
      store.memberships.unshift(...importedMemberships);
    }
    if (importedLeads.length > 0) {
      store.leads.unshift(...importedLeads);
    }
    if (importedHistoricalPayments.length > 0) {
      store.payments.unshift(...importedHistoricalPayments);
    }
    // Apply non-destructive updates to persisted local members/leads too
    for (const upd of updatedMembers) {
      const target = store.members.find(
        (m) => m.id === upd.id && m.business_id === params.businessId
      );
      if (target) {
        if (!target.email && upd.updates.email) target.email = upd.updates.email;
        if (!target.date_of_birth && upd.updates.date_of_birth) target.date_of_birth = upd.updates.date_of_birth;
        if (!target.gender && upd.updates.gender) target.gender = upd.updates.gender;
        if (!target.blood_group && upd.updates.blood_group) target.blood_group = upd.updates.blood_group;
        if (!target.address && upd.updates.address) target.address = upd.updates.address;
        if (!target.city && upd.updates.city) target.city = upd.updates.city;
        if (upd.updates.notes) {
          target.notes = target.notes ? `${target.notes}\n${upd.updates.notes}` : upd.updates.notes;
        }
      }
    }
    for (const upd of updatedLeads) {
      const target = store.leads.find(
        (l) => l.id === upd.id && l.business_id === params.businessId
      );
      if (target) {
        if (!target.email && upd.updates.email) target.email = upd.updates.email;
        if (!target.interested_service && upd.updates.interested_service) {
          target.interested_service = upd.updates.interested_service;
        }
        if (!target.interested_plan_id && upd.updates.interested_plan_id) {
          target.interested_plan_id = upd.updates.interested_plan_id;
        }
        if (!target.next_followup_date && upd.updates.next_followup_date) {
          target.next_followup_date = upd.updates.next_followup_date;
        }
        if (upd.updates.notes) {
          target.notes = target.notes ? `${target.notes}\n${upd.updates.notes}` : upd.updates.notes;
        }
      }
    }

    writeLocalImportStore(store);
    for (const m of importedMembers) {
      registerLocalMember(params.businessId, m.id);
    }
  }

  return {
    ok: true,
    alreadyCommitted: false,
    job,
    importedMembers,
    updatedMembers,
    importedMemberships,
    importedLeads,
    updatedLeads,
    ...(params.importType === "member_payments" ? { importedHistoricalPayments } : {}),
  };
}

// ---------------------------------------------------------------------------
// 6. SAMPLE TEMPLATES & DOWNLOADABLE ERROR REPORTS (.xlsx / .csv)
// ---------------------------------------------------------------------------

export async function generateImportTemplateBuffer(params: {
  type: ImportType;
  format: "xlsx" | "csv";
  samplePlanNames?: string[];
}): Promise<{ buffer: Buffer; fileName: string; contentType: string }> {
  const plan1 = params.samplePlanNames?.[0] || "Monthly Plan";
  const plan2 = params.samplePlanNames?.[1] || "Quarterly Plan";

  const headers =
    params.type === "members"
      ? [
          "Full Name",
          "Mobile Number",
          "Email",
          "Date of Birth",
          "Gender",
          "Address",
          "Joining Date",
          "Membership Plan",
          "Membership Start Date",
          "Membership Expiry Date",
          "Membership Amount",
          "Discount",
          "Amount Paid",
          "Pending Balance",
          "Membership Status",
          "Notes",
        ]
      : params.type === "member_payments"
        ? [
            "Member Mobile Number",
            "Member ID",
            "Payment Date",
            "Amount Paid",
            "Payment Method",
            "Transaction Reference",
            "Payment Status",
            "Notes",
          ]
        : [
            "Lead Name",
            "Mobile Number",
            "Email",
            "Interested Service",
            "Enquiry Date",
            "Lead Status",
            "Follow-up Date",
            "Lead Source",
            "Notes",
          ];

  const sampleRows =
    params.type === "members"
      ? [
          [
            "Rahul Deshmukh",
            "9876543210",
            "rahul.d@example.com",
            "15/06/1995",
            "Male",
            "Baner Road, Pune",
            "01/11/2026",
            plan1,
            "01/11/2026",
            "01/12/2026",
            "1800",
            "0",
            "1800",
            "0",
            "Active",
            "Morning batch",
          ],
          [
            "Sneha Kulkarni",
            "9823456789",
            "sneha.k@example.com",
            "22/08/1998",
            "Female",
            "Kothrud, Pune",
            "01/10/2026",
            plan2,
            "01/10/2026",
            "30/12/2026",
            "4500",
            "500",
            "2500",
            "1500",
            "Active",
            "Balance due next week",
          ],
        ]
      : params.type === "member_payments"
        ? [
            [
              "9876500001",
              "EF-101",
              "01/10/2026",
              "1800",
              "UPI",
              "HIST-UPI-1042",
              "Paid",
              "Historical October receipt",
            ],
            [
              "9876500002",
              "EF-102",
              "15/10/2026",
              "1500",
              "Cash",
              "HIST-CASH-1043",
              "Partial",
              "First installment from register",
            ],
          ]
        : [
            [
              "Aarav Joshi",
              "9811223344",
              "aarav.j@example.com",
              plan1,
              "25/11/2026",
              "Follow-up",
              "02/12/2026",
              "Walk-in",
              "Asked about evening timing",
            ],
            [
              "Priya Nair",
              "9822334455",
              "priya.n@example.com",
              plan2,
              "27/11/2026",
              "Trial",
              "03/12/2026",
              "Instagram",
              "Booked 1-day free trial",
            ],
          ];

  const fileLabel =
    params.type === "members"
      ? "Members"
      : params.type === "member_payments"
        ? "Historical_Payments"
        : "Leads";

  if (params.format === "csv") {
    const csvRows = sampleRows.map((vals) => {
      const obj: Record<string, string> = {};
      headers.forEach((h, i) => {
        obj[h] = sanitizeSpreadsheetCell(vals[i] ?? "");
      });
      return obj;
    });
    const csv = Papa.unparse(csvRows, { columns: headers });
    return {
      buffer: Buffer.from(`\uFEFF${csv}`, "utf-8"),
      fileName: `MEMSUBS_${fileLabel}_Template.csv`,
      contentType: "text/csv; charset=utf-8",
    };
  }

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(`${fileLabel.replace(/_/g, " ")} Template`.slice(0, 31));
  sheet.addRow(headers);
  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF581C87" },
  };
  headerRow.height = 24;

  for (const row of sampleRows) {
    sheet.addRow(row.map((cell) => sanitizeSpreadsheetCell(cell)));
  }
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  sheet.columns.forEach((col, i) => {
    col.width = Math.max(16, (headers[i]?.length || 14) + 4);
  });

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return {
    buffer: Buffer.from(arrayBuffer),
    fileName: `MEMSUBS_${fileLabel}_Template.xlsx`,
    contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  };
}

export async function generateErrorReportBuffer(params: {
  entries: ImportErrorEntry[];
  fileNameBase: string;
  format: "xlsx" | "csv";
}): Promise<{ buffer: Buffer; fileName: string; contentType: string }> {
  const dynamicKeys = new Set<string>();
  for (const entry of params.entries) {
    for (const k of Object.keys(entry.rawValues || {})) {
      dynamicKeys.add(k);
    }
  }
  const rawHeaders = Array.from(dynamicKeys);
  const safeHeaderMap = rawHeaders.map((raw) => ({
    raw,
    safe: sanitizeSpreadsheetCell(raw),
  }));
  const headers = [
    "Row_Number",
    "Import_Status",
    "Error_Or_Skip_Reason",
    ...safeHeaderMap.map((h) => h.safe),
  ];

  const rows = params.entries.map((entry) => {
    const obj: Record<string, string> = {
      Row_Number: String(entry.rowNumber),
      Import_Status: entry.status,
      Error_Or_Skip_Reason: sanitizeSpreadsheetCell(entry.reason),
    };
    for (const { raw, safe } of safeHeaderMap) {
      obj[safe] = sanitizeSpreadsheetCell(entry.rawValues?.[raw] ?? "");
    }
    return obj;
  });

  const safeBase = params.fileNameBase.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 60) || "import";

  if (params.format === "csv") {
    const csv = Papa.unparse(rows, { columns: headers });
    return {
      buffer: Buffer.from(`\uFEFF${csv}`, "utf-8"),
      fileName: `${safeBase}_error_report.csv`,
      contentType: "text/csv; charset=utf-8",
    };
  }

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Import Error Report");
  sheet.addRow(headers);
  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFBE123C" },
  };
  for (const r of rows) {
    sheet.addRow(headers.map((h) => r[h] ?? ""));
  }
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  sheet.columns.forEach((col, i) => {
    col.width = Math.max(16, (headers[i]?.length || 14) + 4);
  });

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return {
    buffer: Buffer.from(arrayBuffer),
    fileName: `${safeBase}_error_report.xlsx`,
    contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  };
}

export { autoDetectColumnMapping };
