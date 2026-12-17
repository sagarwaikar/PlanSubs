import "server-only";

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import Papa from "papaparse";
import type { Prisma } from "@prisma/client";
import { getPrismaClient, isMysqlConfigured } from "@/lib/db";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { allowLocalFallback } from "@/lib/security";
import { sanitizePublicEmail } from "@/lib/auth-username";
import { sanitizeSpreadsheetCell } from "@/lib/import-engine";
import { listBusinessAttendance } from "@/lib/attendance-server";
import {
  DEFAULT_BUSINESS_TIMEZONE,
  formatAttendanceTime,
  getBusinessLocalDateString,
  getAttendanceStatusLabel,
} from "@/lib/attendance-utils";
import { resolveCurrentMembershipStatus } from "@/lib/membership-grace-period";
import {
  listAdminBusinesses,
  listAdminPayments,
  listAdminSaasPlans,
  listAdminSubscriptions,
  getAdminPlatformSettings,
} from "@/lib/admin-server";
import type {
  BusinessExportModule,
  ExportFormat,
  ExportLogRecord,
  ExportScope,
  Lead,
  Member,
  MemberAttendance,
  MemberPayment,
  Membership,
  PlatformExportModule,
} from "@/types";

export const MAX_EXPORT_ROWS = 10000;

const LOCAL_DIR = path.join(process.cwd(), ".memsubs-local-data");
const LOCAL_EXPORT_LOGS_FILE = path.join(LOCAL_DIR, "export-logs.json");
const FORBIDDEN_COLUMN_REGEX = /(password|secret|token|pin\b|hash|service_role)/i;

function readLocalExportLogs(): ExportLogRecord[] {
  try {
    if (fs.existsSync(LOCAL_EXPORT_LOGS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LOCAL_EXPORT_LOGS_FILE, "utf-8"));
      return Array.isArray(parsed) ? (parsed as ExportLogRecord[]) : [];
    }
  } catch {
    // Ignore
  }
  return [];
}

function writeLocalExportLogs(logs: ExportLogRecord[]) {
  try {
    if (!fs.existsSync(LOCAL_DIR)) fs.mkdirSync(LOCAL_DIR, { recursive: true });
    fs.writeFileSync(LOCAL_EXPORT_LOGS_FILE, JSON.stringify(logs.slice(0, 500), null, 2), "utf-8");
  } catch (err) {
    console.error("Failed to persist local export logs:", err);
  }
}

export async function recordExportLog(
  entry: Omit<ExportLogRecord, "id" | "created_at">
): Promise<ExportLogRecord> {
  const id = crypto.randomUUID();
  const created_at = new Date().toISOString();
  const fullRecord: ExportLogRecord = { ...entry, id, created_at };

  if (isMysqlConfigured()) {
    const prisma = getPrismaClient();
    if (prisma) {
      await prisma.exportLog.create({
        data: {
          id,
          scope: entry.scope,
          businessId: entry.scope === "business" ? entry.business_id : null,
          module: entry.module,
          reportName: entry.report_name,
          fileName: entry.file_name,
          fileFormat: entry.file_format,
          recordCount: entry.record_count,
          filtersApplied: (entry.filters_applied ?? {}) as Prisma.InputJsonValue,
          exportedByUserId: entry.exported_by_user_id || null,
          exportedByName: entry.exported_by_name,
        },
      });
    }
    return fullRecord;
  }

  const admin = createSupabaseAdminClient();
  if (admin) {
    await admin.from("export_logs").insert({
      id,
      scope: entry.scope,
      business_id: entry.scope === "business" ? entry.business_id : null,
      module: entry.module,
      report_name: entry.report_name,
      file_name: entry.file_name,
      file_format: entry.file_format,
      record_count: entry.record_count,
      filters_applied: entry.filters_applied,
      exported_by_user_id: entry.exported_by_user_id || null,
      exported_by_name: entry.exported_by_name,
    });
    return fullRecord;
  }

  if (!allowLocalFallback()) return fullRecord;

  const logs = readLocalExportLogs();
  logs.unshift(fullRecord);
  writeLocalExportLogs(logs);
  return fullRecord;
}

export async function listExportLogs(params: {
  scope: ExportScope;
  businessId?: string | null;
  limit?: number;
}): Promise<ExportLogRecord[]> {
  const limit = Math.min(Math.max(params.limit || 50, 1), 200);

  if (isMysqlConfigured()) {
    const prisma = getPrismaClient();
    if (!prisma) return [];
    const rows = await prisma.exportLog.findMany({
      where: {
        scope: params.scope,
        ...(params.scope === "business" && params.businessId
          ? { businessId: params.businessId }
          : {}),
      },
      orderBy: { createdAt: "desc" },
      take: limit,
    });
    return rows.map((r) => ({
      id: r.id,
      scope: r.scope as ExportScope,
      business_id: r.businessId,
      module: r.module as ExportLogRecord["module"],
      report_name: r.reportName,
      file_name: r.fileName,
      file_format: r.fileFormat as ExportFormat,
      record_count: r.recordCount,
      filters_applied:
        r.filtersApplied && typeof r.filtersApplied === "object" && !Array.isArray(r.filtersApplied)
          ? (r.filtersApplied as ExportLogRecord["filters_applied"])
          : {},
      exported_by_user_id: r.exportedByUserId,
      exported_by_name: r.exportedByName,
      created_at: r.createdAt.toISOString(),
    }));
  }

  const admin = createSupabaseAdminClient();
  if (admin) {
    let query = admin
      .from("export_logs")
      .select("*")
      .eq("scope", params.scope)
      .order("created_at", { ascending: false })
      .limit(limit);

    if (params.scope === "business" && params.businessId) {
      query = query.eq("business_id", params.businessId);
    }

    const { data, error } = await query;
    if (error || !Array.isArray(data)) {
      return [];
    }
    return data as ExportLogRecord[];
  }

  if (!allowLocalFallback()) return [];

  const logs = readLocalExportLogs();
  return logs
    .filter((l) => {
      if (l.scope !== params.scope) return false;
      if (params.scope === "business") return l.business_id === params.businessId;
      return true;
    })
    .slice(0, limit);
}

// ---------------------------------------------------------------------------
// SHARED SPREADSHEET BUILDER (.xlsx via ExcelJS, .csv via PapaParse)
// ---------------------------------------------------------------------------

export interface ExportSheetDef {
  name: string;
  headers: string[];
  rows: Array<Record<string, string | number | null | undefined>>;
}

function sanitizeSafeCell(val: unknown): string | number {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  const raw = val === null || val === undefined ? "" : String(val);
  // Extra defense-in-depth: never emit internal auth mapping domain
  if (raw.toLowerCase().includes("@auth.memsubs.local")) return "";
  return sanitizeSpreadsheetCell(raw);
}

function assertNoForbiddenColumns(headers: string[]) {
  for (const h of headers) {
    if (FORBIDDEN_COLUMN_REGEX.test(h)) {
      throw new Error(`Blocked attempt to export sensitive column "${h}".`);
    }
  }
}

export async function buildSpreadsheetBuffer(params: {
  sheets: ExportSheetDef[];
  format: ExportFormat;
  fileNameBase: string;
}): Promise<{ buffer: Buffer; fileName: string; contentType: string }> {
  const safeBase =
    params.fileNameBase.replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 80) ||
    "MEMSUBS_Export";
  const dateTag = new Date().toISOString().slice(0, 10);

  for (const sheet of params.sheets) {
    assertNoForbiddenColumns(sheet.headers);
  }

  if (params.format === "csv") {
    const primary = params.sheets[0];
    if (!primary) {
      throw new Error("No exportable dataset matched the selected report.");
    }
    const safeRows = primary.rows.slice(0, MAX_EXPORT_ROWS).map((row) => {
      const out: Record<string, string | number> = {};
      for (const h of primary.headers) {
        out[h] = sanitizeSafeCell(row[h]);
      }
      return out;
    });
    const csv = Papa.unparse(safeRows, { columns: primary.headers });
    return {
      buffer: Buffer.from(`\uFEFF${csv}`, "utf-8"),
      fileName: `${safeBase}_${dateTag}.csv`,
      contentType: "text/csv; charset=utf-8",
    };
  }

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "MemSubs";
  workbook.created = new Date();

  for (const sheetDef of params.sheets) {
    const safeSheetName = sheetDef.name.replace(/[\\/*?:[\]]/g, " ").trim().slice(0, 31) || "Data";
    const ws = workbook.addWorksheet(safeSheetName);
    ws.addRow(sheetDef.headers);

    const headerRow = ws.getRow(1);
    headerRow.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
    headerRow.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF581C87" },
    };
    headerRow.height = 24;

    for (const row of sheetDef.rows.slice(0, MAX_EXPORT_ROWS)) {
      ws.addRow(sheetDef.headers.map((h) => sanitizeSafeCell(row[h])));
    }

    ws.views = [{ state: "frozen", ySplit: 1 }];
    ws.columns.forEach((col, idx) => {
      const headerLen = sheetDef.headers[idx]?.length || 12;
      col.width = Math.min(38, Math.max(14, headerLen + 5));
    });
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return {
    buffer: Buffer.from(arrayBuffer),
    fileName: `${safeBase}_${dateTag}.xlsx`,
    contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  };
}

function inDateRange(isoOrDate: string | null | undefined, dateFrom?: string, dateTo?: string): boolean {
  if (!dateFrom && !dateTo) return true;
  if (!isoOrDate) return false;
  const d = isoOrDate.slice(0, 10);
  if (dateFrom && d < dateFrom) return false;
  if (dateTo && d > dateTo) return false;
  return true;
}

// ---------------------------------------------------------------------------
// BUSINESS ADMIN EXPORTS & 7 BUSINESS REPORTS
// ---------------------------------------------------------------------------

export interface BusinessLocalExportSnapshot {
  businessName?: string;
  timezone?: string;
  members?: Member[];
  memberships?: Membership[];
  payments?: MemberPayment[];
  leads?: Lead[];
}

export interface BusinessExportRequest {
  businessId: string;
  actorUserId?: string | null;
  actorName: string;
  module: BusinessExportModule;
  format: ExportFormat;
  preset?: string;
  reportKey?: string;
  dateFrom?: string;
  dateTo?: string;
  statusFilter?: string;
  modeFilter?: string;
  sourceFilter?: string;
  search?: string;
  sortBy?: string;
  sortDir?: "asc" | "desc";
  planFilter?: string;
  transactionTypeFilter?: string;
  attendanceStatusFilter?: string;
  attendanceSourceFilter?: string;
  leadSourceFilter?: string;
  recordView?: string;
  memberId?: string;
  selectedIds?: string[];
  localData?: BusinessLocalExportSnapshot;
}

export type ConsolidatedBusinessReportKey =
  | "members_combined"
  | "renewals_combined"
  | "payments_combined"
  | "attendance_combined"
  | "leads_combined";

type BusinessReportData = {
  businessName: string;
  timezone: string;
  members: Member[];
  memberships: Membership[];
  payments: MemberPayment[];
  leads: Lead[];
};

type BusinessReportRow = Record<string, string | number | null | undefined>;

export interface ConsolidatedBusinessReportResult {
  columns: string[];
  rows: BusinessReportRow[];
  total: number;
  page: number;
  pageSize: number;
  summary?: { amount: number; count: number; liveAmount: number; importedAmount: number };
  attendanceSummary?: BusinessReportRow[];
  possibleTruncation: boolean;
}

export async function loadBusinessDataForExport(
  businessId: string,
  localData?: BusinessLocalExportSnapshot
): Promise<BusinessReportData> {
  if (isMysqlConfigured()) {
    const prisma = getPrismaClient();
    if (prisma) {
      const [biz, plans, memberRows, membershipRows, paymentRows, leadRows] = await Promise.all([
        prisma.business.findUnique({
          where: { id: businessId },
          select: { name: true, timezone: true, gracePeriodEnabled: true, gracePeriodEnabledAt: true },
        }),
        prisma.membershipPlan.findMany({
          where: { businessId },
          select: { id: true, name: true },
        }),
        prisma.member.findMany({
          where: { businessId },
          orderBy: { createdAt: "desc" },
          take: MAX_EXPORT_ROWS,
        }),
        prisma.membership.findMany({
          where: { businessId },
          orderBy: { createdAt: "desc" },
          take: MAX_EXPORT_ROWS,
        }),
        prisma.memberPayment.findMany({
          where: { businessId },
          orderBy: { paidAt: "desc" },
          take: MAX_EXPORT_ROWS,
        }),
        prisma.lead.findMany({
          where: { businessId },
          orderBy: { createdAt: "desc" },
          take: MAX_EXPORT_ROWS,
        }),
      ]);

      const planNameById = new Map<string, string>(plans.map((p) => [p.id, p.name]));
      const toDateStr = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "");

      const memberships: Membership[] = membershipRows.map((ms) => ({
        id: ms.id,
        business_id: businessId,
        member_id: ms.memberId,
        plan_id: ms.planId,
        plan_name: planNameById.get(ms.planId) || "Membership Plan",
        start_date: toDateStr(ms.startDate),
        end_date: toDateStr(ms.endDate),
        grace_until_date: toDateStr(ms.graceUntilDate),
        plan_fee: Number(ms.planFee || 0),
        discount: Number(ms.discount || 0),
        final_amount: Number(ms.finalAmount || 0),
        paid_amount: Number(ms.paidAmount || 0),
        balance_amount: Number(ms.balanceAmount || 0),
        status: (ms.status === "cancelled" ? "expired" : ms.status) as Membership["status"],
        action_type: (ms.actionType as Membership["action_type"]) || undefined,
        data_source: ms.dataSource === "import" ? "import" : "manual",
        notes: ms.notes || undefined,
        created_at: ms.createdAt.toISOString(),
      }));

      const latestMsByMember = new Map<string, Membership>();
      for (const ms of memberships) {
        if (!latestMsByMember.has(ms.member_id)) latestMsByMember.set(ms.member_id, ms);
      }

      const timezone = biz?.timezone || DEFAULT_BUSINESS_TIMEZONE;
      const today = getBusinessLocalDateString(new Date(), timezone);
      const members: Member[] = memberRows.map((m) => {
        const currentMembership = latestMsByMember.get(m.id);
        return {
          id: m.id,
          business_id: businessId,
          member_code: m.memberCode,
          full_name: m.fullName,
          phone: m.phone,
          email: m.email ? sanitizePublicEmail(m.email) : undefined,
          gender: (m.gender as Member["gender"]) || undefined,
          date_of_birth: m.dateOfBirth ? toDateStr(m.dateOfBirth) : undefined,
          blood_group: (m.bloodGroup as Member["blood_group"]) || undefined,
          address: m.address || undefined,
          city: m.city || undefined,
          emergency_contact_name: m.emergencyContactName || undefined,
          emergency_contact_phone: m.emergencyContactPhone || undefined,
          join_date: toDateStr(m.joinDate),
          status: resolveCurrentMembershipStatus({
            memberStatus: m.status as Member["status"],
            membership: currentMembership,
            today,
            gracePeriodEnabled: biz?.gracePeriodEnabled === true,
            gracePeriodEnabledAt: biz?.gracePeriodEnabledAt
              ? biz.gracePeriodEnabledAt.toISOString()
              : null,
          }),
          lifecycle_status: (m.lifecycleStatus as Member["lifecycle_status"]) || "active",
          notes: m.notes || undefined,
          created_at: m.createdAt.toISOString(),
          current_membership: currentMembership,
        };
      });

      const memberNameById = new Map(members.map((m) => [m.id, m.full_name]));
      const msById = new Map(memberships.map((ms) => [ms.id, ms]));

      const payments: MemberPayment[] = paymentRows.map((p) => ({
        id: p.id,
        business_id: businessId,
        membership_id: p.membershipId,
        member_id: p.memberId,
        member_name: memberNameById.get(p.memberId) || "",
        plan_name: msById.get(p.membershipId)?.plan_name || "",
        amount: Number(p.amount || 0),
        payment_mode: (p.paymentMode as MemberPayment["payment_mode"]) || "cash",
        transaction_ref: p.transactionRef || undefined,
        status: (p.status as MemberPayment["status"]) || "paid",
        data_source: p.dataSource === "import" ? "import" : "manual",
        notes: p.notes || undefined,
        paid_at: p.paidAt.toISOString(),
      }));

      const leads: Lead[] = leadRows.map((l) => ({
        id: l.id,
        business_id: businessId,
        full_name: l.fullName,
        phone: l.phone,
        email: l.email ? sanitizePublicEmail(l.email) : undefined,
        source: (l.source as Lead["source"]) || "walk_in",
        status: (l.status as Lead["status"]) || "new",
        interested_plan_id: l.interestedPlanId || undefined,
        interested_service: l.interestedService || undefined,
        latest_enquiry_at: l.latestEnquiryAt ? l.latestEnquiryAt.toISOString() : undefined,
        next_followup_date: l.nextFollowupDate ? toDateStr(l.nextFollowupDate) : undefined,
        notes: l.notes || undefined,
        created_at: l.createdAt.toISOString(),
      }));

      return {
        businessName: biz?.name || "Business",
        timezone,
        members,
        memberships,
        payments,
        leads,
      };
    }
  }

  const admin = createSupabaseAdminClient();
  if (admin) {
    const [
      { data: biz },
      { data: plans },
      { data: memberRows },
      { data: membershipRows },
      { data: paymentRows },
      { data: leadRows },
    ] = await Promise.all([
      admin
        .from("businesses")
        .select("name,timezone,grace_period_enabled,grace_period_enabled_at")
        .eq("id", businessId)
        .maybeSingle(),
      admin.from("membership_plans").select("id,name").eq("business_id", businessId),
      admin.from("members").select("*").eq("business_id", businessId).order("created_at", { ascending: false }).limit(MAX_EXPORT_ROWS),
      admin.from("memberships").select("*").eq("business_id", businessId).order("created_at", { ascending: false }).limit(MAX_EXPORT_ROWS),
      admin.from("member_payments").select("*").eq("business_id", businessId).order("paid_at", { ascending: false }).limit(MAX_EXPORT_ROWS),
      admin.from("leads").select("*").eq("business_id", businessId).order("created_at", { ascending: false }).limit(MAX_EXPORT_ROWS),
    ]);

    const planNameById = new Map<string, string>(
      ((plans ?? []) as Array<{ id: string; name: string }>).map((p) => [p.id, p.name])
    );

    const memberships: Membership[] = ((membershipRows ?? []) as Array<Record<string, unknown>>).map(
      (ms) => ({
        id: String(ms.id),
        business_id: businessId,
        member_id: String(ms.member_id),
        plan_id: String(ms.plan_id),
        plan_name: planNameById.get(String(ms.plan_id)) || "Membership Plan",
        start_date: String(ms.start_date || ""),
        end_date: String(ms.end_date || ""),
        grace_until_date: String(ms.grace_until_date || ""),
        plan_fee: Number(ms.plan_fee || 0),
        discount: Number(ms.discount || 0),
        final_amount: Number(ms.final_amount || 0),
        paid_amount: Number(ms.paid_amount || 0),
        balance_amount: Number(ms.balance_amount || 0),
        status: (ms.status as Membership["status"]) || "active",
        action_type: (ms.action_type as Membership["action_type"]) || undefined,
        data_source: ms.data_source === "import" ? "import" : "manual",
        notes: ms.notes ? String(ms.notes) : undefined,
        created_at: String(ms.created_at || ""),
      })
    );

    const latestMsByMember = new Map<string, Membership>();
    for (const ms of memberships) {
      if (!latestMsByMember.has(ms.member_id)) {
        latestMsByMember.set(ms.member_id, ms);
      }
    }

    const timezone = String(biz?.timezone || DEFAULT_BUSINESS_TIMEZONE);
    const today = getBusinessLocalDateString(new Date(), timezone);
    const members: Member[] = ((memberRows ?? []) as Array<Record<string, unknown>>).map((m) => {
      const currentMembership = latestMsByMember.get(String(m.id));
      const storedStatus = (m.status as Member["status"]) || "active";
      return {
        id: String(m.id),
        business_id: businessId,
        member_code: String(m.member_code || ""),
        full_name: String(m.full_name || ""),
        phone: String(m.phone || ""),
        email: m.email ? sanitizePublicEmail(String(m.email)) : undefined,
        gender: (m.gender as Member["gender"]) || undefined,
        date_of_birth: m.date_of_birth ? String(m.date_of_birth) : undefined,
        blood_group: (m.blood_group as Member["blood_group"]) || undefined,
        address: m.address ? String(m.address) : undefined,
        city: m.city ? String(m.city) : undefined,
        emergency_contact_name: m.emergency_contact_name ? String(m.emergency_contact_name) : undefined,
        emergency_contact_phone: m.emergency_contact_phone ? String(m.emergency_contact_phone) : undefined,
        join_date: String(m.join_date || ""),
        status: resolveCurrentMembershipStatus({
          memberStatus: storedStatus,
          membership: currentMembership,
          today,
          gracePeriodEnabled: biz?.grace_period_enabled === true,
          gracePeriodEnabledAt:
            typeof biz?.grace_period_enabled_at === "string"
              ? biz.grace_period_enabled_at
              : null,
        }),
        notes: m.notes ? String(m.notes) : undefined,
        created_at: String(m.created_at || ""),
        current_membership: currentMembership,
      };
    });

    const memberNameById = new Map(members.map((m) => [m.id, m.full_name]));
    const msById = new Map(memberships.map((ms) => [ms.id, ms]));

    const payments: MemberPayment[] = ((paymentRows ?? []) as Array<Record<string, unknown>>).map(
      (p) => ({
        id: String(p.id),
        business_id: businessId,
        membership_id: String(p.membership_id),
        member_id: String(p.member_id),
        member_name: memberNameById.get(String(p.member_id)) || "",
        plan_name: msById.get(String(p.membership_id))?.plan_name || "",
        amount: Number(p.amount || 0),
        payment_mode: (p.payment_mode as MemberPayment["payment_mode"]) || "cash",
        transaction_ref: p.transaction_ref ? String(p.transaction_ref) : undefined,
        status: (p.status as MemberPayment["status"]) || "paid",
        data_source: p.data_source === "import" ? "import" : "manual",
        notes: p.notes ? String(p.notes) : undefined,
        paid_at: String(p.paid_at || ""),
      })
    );

    const leads: Lead[] = ((leadRows ?? []) as Array<Record<string, unknown>>).map((l) => ({
      id: String(l.id),
      business_id: businessId,
      full_name: String(l.full_name || ""),
      phone: String(l.phone || ""),
      email: l.email ? sanitizePublicEmail(String(l.email)) : undefined,
      source: (l.source as Lead["source"]) || "walk_in",
      status: (l.status as Lead["status"]) || "new",
      interested_plan_id: l.interested_plan_id ? String(l.interested_plan_id) : undefined,
      interested_service: l.interested_service ? String(l.interested_service) : undefined,
      latest_enquiry_at: l.latest_enquiry_at ? String(l.latest_enquiry_at) : undefined,
      next_followup_date: l.next_followup_date ? String(l.next_followup_date) : undefined,
      notes: l.notes ? String(l.notes) : undefined,
      created_at: String(l.created_at || ""),
    }));

    return {
      businessName: String(biz?.name || "Business"),
      timezone,
      members,
      memberships,
      payments,
      leads,
    };
  }

  // Local/demo mode: strictly enforce business_id filter on every record!
  return {
    businessName: localData?.businessName || "Business",
    timezone: localData?.timezone || DEFAULT_BUSINESS_TIMEZONE,
    members: (localData?.members ?? []).filter((m) => m.business_id === businessId),
    memberships: (localData?.memberships ?? []).filter((ms) => ms.business_id === businessId),
    payments: (localData?.payments ?? []).filter((p) => p.business_id === businessId),
    leads: (localData?.leads ?? []).filter((l) => l.business_id === businessId),
  };
}

export async function queryConsolidatedBusinessReport(
  req: Pick<
    BusinessExportRequest,
    | "businessId"
    | "reportKey"
    | "dateFrom"
    | "dateTo"
    | "statusFilter"
    | "modeFilter"
    | "sourceFilter"
    | "search"
    | "sortBy"
    | "sortDir"
    | "planFilter"
    | "transactionTypeFilter"
    | "attendanceStatusFilter"
    | "attendanceSourceFilter"
    | "leadSourceFilter"
    | "memberId"
    | "recordView"
    | "localData"
  >,
  data: BusinessReportData,
  pagination?: { page?: number; pageSize?: number }
): Promise<ConsolidatedBusinessReportResult> {
  const reportKey = req.reportKey as ConsolidatedBusinessReportKey;
  const recordView = req.recordView || "current";
  const memberById = new Map(data.members.map((member) => [member.id, member]));
  const membershipsById = new Map(data.memberships.map((membership) => [membership.id, membership]));
  const memberMatches = (memberId: string) => !req.memberId || req.memberId === memberId;
  const planMatches = (planId: string, planName: string) =>
    !req.planFilter || req.planFilter === "all" || req.planFilter === planId || req.planFilter === planName;
  const statusMatches = (status: string) =>
    !req.statusFilter || req.statusFilter === "all" || req.statusFilter === status;
  const dateMatches = (value: string | null | undefined) =>
    inDateRange(value, req.dateFrom, req.dateTo);
  const transactionTypeFor = (payment: MemberPayment) => {
    const membership = membershipsById.get(payment.membership_id);
    if (membership && payment.paid_at.slice(0, 10) < membership.start_date) return "advance";
    return membership?.action_type || "initial";
  };

  let columns: string[] = [];
  let rows: BusinessReportRow[] = [];
  let summary: ConsolidatedBusinessReportResult["summary"];
  let attendanceSummary: ConsolidatedBusinessReportResult["attendanceSummary"];
  let attendanceRecordCount = 0;

  if (reportKey === "members_combined") {
    if (recordView === "history") {
      columns = [
        "Member ID", "Member", "Phone", "Plan", "Action", "Start Date", "Expiry Date",
        "Plan Fee", "Discount", "Final Amount", "Paid Amount", "Balance", "Status", "Source", "Notes",
      ];
      rows = data.memberships
        .filter((membership) => memberMatches(membership.member_id))
        .filter((membership) => planMatches(membership.plan_id, membership.plan_name))
        .filter((membership) => statusMatches(membership.status))
        .filter((membership) => dateMatches(membership.start_date))
        .map((membership) => {
          const member = memberById.get(membership.member_id);
          return {
            "Member ID": member?.member_code || "",
            Member: member?.full_name || "",
            Phone: member?.phone || "",
            Plan: membership.plan_name,
            Action: membership.action_type || "initial",
            "Start Date": membership.start_date,
            "Expiry Date": membership.end_date,
            "Plan Fee": membership.plan_fee,
            Discount: membership.discount,
            "Final Amount": membership.final_amount,
            "Paid Amount": membership.paid_amount,
            Balance: membership.balance_amount,
            Status: membership.status,
            Source: membership.data_source === "import" ? "Imported Historical" : "MemSubs",
            Notes: membership.notes || "",
          };
        });
    } else {
      columns = [
        "Member ID", "Name", "Phone", "Email", "Gender", "Date of Birth", "Blood Group",
        "Address", "City", "Emergency Contact", "Emergency Phone", "Joining Date", "Status", "Plan", "Membership Start",
        "Expiry Date", "Plan Fee", "Discount", "Final Amount", "Paid Amount",
        "Pending Balance", "Membership Source", "Notes",
      ];
      rows = data.members
        .filter((member) => memberMatches(member.id))
        .filter((member) => statusMatches(member.status))
        .filter((member) => planMatches(member.current_membership?.plan_id || "", member.current_membership?.plan_name || ""))
        .filter((member) => dateMatches(member.join_date))
        .map((member) => ({
          "Member ID": member.member_code,
          Name: member.full_name,
          Phone: member.phone,
          Email: member.email || "",
          Gender: member.gender || "",
          "Date of Birth": member.date_of_birth || "",
          "Blood Group": member.blood_group || "",
          Address: member.address || "",
          City: member.city || "",
          "Emergency Contact": member.emergency_contact_name || "",
          "Emergency Phone": member.emergency_contact_phone || "",
          "Joining Date": member.join_date,
          Status: member.status,
          Plan: member.current_membership?.plan_name || "",
          "Membership Start": member.current_membership?.start_date || "",
          "Expiry Date": member.current_membership?.end_date || "",
          "Plan Fee": member.current_membership?.plan_fee ?? 0,
          Discount: member.current_membership?.discount ?? 0,
          "Final Amount": member.current_membership?.final_amount ?? 0,
          "Paid Amount": member.current_membership?.paid_amount ?? 0,
          "Pending Balance": member.current_membership?.balance_amount ?? 0,
          "Membership Source": member.current_membership?.data_source === "import" ? "Imported Historical" : "MemSubs",
          Notes: member.notes || "",
        }));
    }
  } else if (reportKey === "renewals_combined") {
    if (recordView === "history") {
      columns = [
        "Member ID", "Member", "Phone", "Plan", "Action", "Start Date", "Expiry Date",
        "Final Amount", "Paid Amount", "Balance", "Status", "Source",
      ];
      rows = data.memberships
        .filter((membership) => memberMatches(membership.member_id))
        .filter((membership) => planMatches(membership.plan_id, membership.plan_name))
        .filter((membership) => statusMatches(membership.status))
        .filter((membership) => dateMatches(membership.end_date))
        .map((membership) => {
          const member = memberById.get(membership.member_id);
          return {
            "Member ID": member?.member_code || "",
            Member: member?.full_name || "",
            Phone: member?.phone || "",
            Plan: membership.plan_name,
            Action: membership.action_type || "initial",
            "Start Date": membership.start_date,
            "Expiry Date": membership.end_date,
            "Final Amount": membership.final_amount,
            "Paid Amount": membership.paid_amount,
            Balance: membership.balance_amount,
            Status: membership.status,
            Source: membership.data_source === "import" ? "Imported Historical" : "MemSubs",
          };
        });
    } else {
      columns = ["Member ID", "Member", "Phone", "Plan", "Expiry Date", "Status", "Plan Fee", "Paid Amount", "Pending Balance"];
      rows = data.members
        .filter((member) => ["upcoming", "expiring_soon", "grace_period", "expired"].includes(member.status))
        .filter((member) => memberMatches(member.id))
        .filter((member) => statusMatches(member.status))
        .filter((member) => planMatches(member.current_membership?.plan_id || "", member.current_membership?.plan_name || ""))
        .filter((member) => dateMatches(member.current_membership?.end_date))
        .map((member) => ({
          "Member ID": member.member_code,
          Member: member.full_name,
          Phone: member.phone,
          Plan: member.current_membership?.plan_name || "",
          "Expiry Date": member.current_membership?.end_date || "",
          Status: member.status,
          "Plan Fee": member.current_membership?.plan_fee ?? 0,
          "Paid Amount": member.current_membership?.paid_amount ?? 0,
          "Pending Balance": member.current_membership?.balance_amount ?? 0,
        }));
    }
  } else if (reportKey === "payments_combined") {
    if (recordView === "balances") {
      columns = ["Member ID", "Member", "Phone", "Plan", "Final Fee", "Paid Amount", "Pending Balance", "Expiry Date", "Status"];
      rows = data.members
        .filter((member) => Number(member.current_membership?.balance_amount || 0) > 0)
        .filter((member) => memberMatches(member.id))
        .filter((member) => statusMatches(member.status))
        .filter((member) => planMatches(member.current_membership?.plan_id || "", member.current_membership?.plan_name || ""))
        .filter((member) => dateMatches(member.current_membership?.end_date))
        .map((member) => ({
          "Member ID": member.member_code,
          Member: member.full_name,
          Phone: member.phone,
          Plan: member.current_membership?.plan_name || "",
          "Final Fee": member.current_membership?.final_amount ?? 0,
          "Paid Amount": member.current_membership?.paid_amount ?? 0,
          "Pending Balance": member.current_membership?.balance_amount ?? 0,
          "Expiry Date": member.current_membership?.end_date || "",
          Status: member.status,
        }));
    } else {
      columns = [
        "Payment ID", "Date", "Member", "Plan", "Transaction Type", "Amount",
        "Payment Method", "Reference", "Status", "Origin", "Notes",
      ];
      rows = data.payments
        .filter((payment) => dateMatches(payment.paid_at))
        .filter((payment) => statusMatches(payment.status))
        .filter((payment) => !req.modeFilter || req.modeFilter === "all" || payment.payment_mode === req.modeFilter)
        .filter((payment) => memberMatches(payment.member_id))
        .filter((payment) => {
          const membership = membershipsById.get(payment.membership_id);
          return !req.planFilter || req.planFilter === "all" ||
            req.planFilter === membership?.plan_id || req.planFilter === membership?.plan_name;
        })
        .filter((payment) => !req.transactionTypeFilter || req.transactionTypeFilter === "all" ||
          transactionTypeFor(payment) === req.transactionTypeFilter)
        .map((payment) => ({
          "Payment ID": payment.id,
          Date: payment.paid_at.slice(0, 10),
          Member: payment.member_name || "",
          Plan: payment.plan_name || "",
          "Transaction Type": transactionTypeFor(payment).replace(/_/g, " "),
          Amount: payment.amount,
          "Payment Method": payment.payment_mode,
          Reference: payment.transaction_ref || "",
          Status: payment.status,
          Origin: payment.data_source === "import" ? "Imported Historical" : "MemSubs Live",
          Notes: payment.notes || "",
        }));
      summary = {
        count: rows.length,
        amount: rows.reduce((total, row) => total + Number(row.Amount || 0), 0),
        liveAmount: rows.filter((row) => row.Origin === "MemSubs Live")
          .reduce((total, row) => total + Number(row.Amount || 0), 0),
        importedAmount: rows.filter((row) => row.Origin === "Imported Historical")
          .reduce((total, row) => total + Number(row.Amount || 0), 0),
      };
    }
  } else if (reportKey === "attendance_combined") {
    const attendance = await listBusinessAttendance({
      businessId: req.businessId,
      timezone: data.timezone,
      from: req.dateFrom || null,
      to: req.dateTo || null,
      memberId: req.memberId || null,
      status: req.attendanceStatusFilter && req.attendanceStatusFilter !== "all"
        ? req.attendanceStatusFilter
        : null,
    });
    attendanceRecordCount = attendance.records.length;
    const filteredRecords = attendance.records
      .filter((record) => !req.attendanceStatusFilter || req.attendanceStatusFilter === "all" || record.status === req.attendanceStatusFilter)
      .filter((record) => !req.attendanceSourceFilter || req.attendanceSourceFilter === "all" || record.source === req.attendanceSourceFilter);
    columns = ["Date", "Member ID", "Member", "Status", "Source", "Check-In Time", "Check-Out Time", "Recorded By", "Notes"];
    rows = filteredRecords.map((record) => ({
      Date: record.attendance_date,
      "Member ID": record.member_code || "",
      Member: record.member_name || "",
      Status: getAttendanceStatusLabel(record.status),
      Source: record.source === "qr" ? "QR" : "Manual",
      "Check-In Time": formatAttendanceTime(record.check_in_time, data.timezone),
      "Check-Out Time": formatAttendanceTime(record.check_out_time, data.timezone),
      "Recorded By": record.recorded_by_name,
      Notes: record.notes || "",
    }));
  } else if (reportKey === "leads_combined") {
    columns = ["Lead ID", "Name", "Phone", "Email", "Source", "Status", "Follow-up Date", "Created Date", "Interested In", "Notes"];
    rows = data.leads
      .filter((lead) => dateMatches(lead.next_followup_date))
      .filter((lead) => statusMatches(lead.status))
      .filter((lead) => !req.leadSourceFilter || req.leadSourceFilter === "all" || lead.source === req.leadSourceFilter)
      .map((lead) => ({
        "Lead ID": lead.id,
        Name: lead.full_name,
        Phone: lead.phone,
        Email: lead.email || "",
        Source: lead.source.replace(/_/g, " "),
        Status: lead.status.replace(/_/g, " "),
        "Follow-up Date": lead.next_followup_date?.slice(0, 10) || "",
        "Created Date": lead.created_at.slice(0, 10),
        "Interested In": lead.interested_service || "",
        Notes: lead.notes || "",
      }));
  }

  const normalizedSearch = req.search?.trim().toLowerCase();
  if (normalizedSearch) {
    rows = rows.filter((row) =>
      Object.values(row).some((value) => String(value ?? "").toLowerCase().includes(normalizedSearch))
    );
    if (summary) {
      summary = {
        count: rows.length,
        amount: rows.reduce((total, row) => total + Number(row.Amount || 0), 0),
        liveAmount: rows.filter((row) => row.Origin === "MemSubs Live")
          .reduce((total, row) => total + Number(row.Amount || 0), 0),
        importedAmount: rows.filter((row) => row.Origin === "Imported Historical")
          .reduce((total, row) => total + Number(row.Amount || 0), 0),
      };
    }
  }

  if (reportKey === "attendance_combined") {
    const attendanceByMember = new Map<string, {
      code: string;
      name: string;
      present: number;
      late: number;
      absent: number;
      leave: number;
      qr: number;
      manual: number;
    }>();
    for (const row of rows) {
      const code = String(row["Member ID"] || "");
      const name = String(row.Member || "");
      const key = `${code}\u0000${name}`;
      const current = attendanceByMember.get(key) || {
        code,
        name: name || "Member",
        present: 0,
        late: 0,
        absent: 0,
        leave: 0,
        qr: 0,
        manual: 0,
      };
      const status = String(row.Status || "").toLowerCase();
      if (status === "present") current.present += 1;
      else if (status === "late") current.late += 1;
      else if (status === "absent") current.absent += 1;
      else if (status === "leave") current.leave += 1;
      if (row.Source === "QR") current.qr += 1;
      else current.manual += 1;
      attendanceByMember.set(key, current);
    }
    attendanceSummary = Array.from(attendanceByMember.values()).map((member) => {
      const total = member.present + member.late + member.absent + member.leave;
      return {
        "Member ID": member.code,
        "Member Name": member.name,
        Present: member.present,
        Late: member.late,
        Absent: member.absent,
        Leave: member.leave,
        "Manual Check-Ins": member.manual,
        "QR Check-Ins": member.qr,
        "Attendance %": total > 0 ? `${Math.round(((member.present + member.late) / total) * 100)}%` : "0%",
      };
    });
  }

  const sortBy = req.sortBy && columns.includes(req.sortBy) ? req.sortBy : columns[0];
  const sortDir = req.sortDir === "desc" ? -1 : 1;
  rows.sort((a, b) => {
    const left = a[sortBy];
    const right = b[sortBy];
    if (typeof left === "number" && typeof right === "number") return (left - right) * sortDir;
    return String(left ?? "").localeCompare(String(right ?? ""), undefined, { numeric: true }) * sortDir;
  });

  const total = rows.length;
  const pageSize = Math.min(100, Math.max(10, pagination?.pageSize || 25));
  const page = Math.max(1, pagination?.page || 1);
  if (pagination) rows = rows.slice((page - 1) * pageSize, page * pageSize);

  const sourceSize = reportKey === "members_combined"
    ? (recordView === "history" ? data.memberships.length : data.members.length)
    : reportKey === "renewals_combined"
      ? (recordView === "history" ? data.memberships.length : data.members.length)
    : reportKey === "payments_combined"
      ? data.payments.length
      : reportKey === "leads_combined"
        ? data.leads.length
        : reportKey === "attendance_combined" ? attendanceRecordCount : 0;
  return {
    columns,
    rows,
    total,
    page,
    pageSize,
    summary,
    attendanceSummary,
    possibleTruncation: reportKey === "attendance_combined"
      ? attendanceRecordCount >= 1000
      : sourceSize >= MAX_EXPORT_ROWS,
  };
}

export async function generateBusinessExport(req: BusinessExportRequest) {
  const data = await loadBusinessDataForExport(req.businessId, req.localData);
  if (
    req.module === "business_reports" &&
    ["members_combined", "renewals_combined", "payments_combined", "attendance_combined", "leads_combined"].includes(req.reportKey || "")
  ) {
    const report = await queryConsolidatedBusinessReport(req, data);
    const reportKey = req.reportKey as ConsolidatedBusinessReportKey;
    const reportName = {
      members_combined: "Members Report",
      renewals_combined: "Renewals Report",
      payments_combined: "Payments Report",
      attendance_combined: "Attendance Report",
      leads_combined: "Leads Report",
    }[req.reportKey as ConsolidatedBusinessReportKey];
    const sheets: ExportSheetDef[] = [
      { name: reportName, headers: report.columns, rows: report.rows },
    ];
    if (reportKey === "members_combined" && req.recordView !== "history") {
      const byPlanAndStatus = new Map<string, { plan: string; status: string; members: number }>();
      for (const row of report.rows) {
        const plan = String(row.Plan || "No plan");
        const status = String(row.Status || "Unknown");
        const key = `${plan}\u0000${status}`;
        const value = byPlanAndStatus.get(key) || { plan, status, members: 0 };
        value.members += 1;
        byPlanAndStatus.set(key, value);
      }
      sheets.push({
        name: "Membership Status by Plan",
        headers: ["Plan", "Status", "Members"],
        rows: Array.from(byPlanAndStatus.values()).map((value) => ({
          Plan: value.plan,
          Status: value.status,
          Members: value.members,
        })),
      });
    }
    if (reportKey === "payments_combined" && req.recordView !== "balances" && report.summary) {
      const paymentRows = report.rows;
      const byMethod = new Map<string, { count: number; amount: number }>();
      const byOrigin = new Map<string, { count: number; amount: number }>();
      for (const row of paymentRows) {
        const method = String(row["Payment Method"] || "Unknown");
        const origin = String(row.Origin || "Unknown");
        const methodTotals = byMethod.get(method) || { count: 0, amount: 0 };
        methodTotals.count += 1;
        methodTotals.amount += Number(row.Amount || 0);
        byMethod.set(method, methodTotals);
        const originTotals = byOrigin.get(origin) || { count: 0, amount: 0 };
        originTotals.count += 1;
        originTotals.amount += Number(row.Amount || 0);
        byOrigin.set(origin, originTotals);
      }
      sheets.push({
        name: "Collection Summary",
        headers: ["Group", "Transactions", "Total Amount"],
        rows: [
          ...Array.from(byMethod.entries()).map(([method, totals]) => ({
            Group: `Payment method: ${method}`,
            Transactions: totals.count,
            "Total Amount": totals.amount,
          })),
          ...Array.from(byOrigin.entries()).map(([origin, totals]) => ({
            Group: `Record origin: ${origin}`,
            Transactions: totals.count,
            "Total Amount": totals.amount,
          })),
          {
            Group: "All matching transactions",
            Transactions: report.summary.count,
            "Total Amount": report.summary.amount,
          },
        ],
      });
    }
    if (reportKey === "attendance_combined" && report.attendanceSummary) {
      sheets.push({
        name: "Member Attendance Summary",
        headers: ["Member ID", "Member Name", "Present", "Late", "Absent", "Leave", "Manual Check-Ins", "QR Check-Ins", "Attendance %"],
        rows: report.attendanceSummary,
      });
    }
    const built = await buildSpreadsheetBuffer({
      sheets,
      format: req.format,
      fileNameBase: `${data.businessName.replace(/[^a-zA-Z0-9]+/g, "_").slice(0, 32) || "Business"}_${reportName.replace(/ /g, "_")}`,
    });
    const log = await recordExportLog({
      scope: "business",
      business_id: req.businessId,
      module: req.module,
      report_name: reportName,
      file_name: built.fileName,
      file_format: req.format,
      record_count: report.total,
      filters_applied: {
        reportKey: req.reportKey || null,
        dateFrom: req.dateFrom || null,
        dateTo: req.dateTo || null,
        statusFilter: req.statusFilter || null,
        modeFilter: req.modeFilter || null,
        sourceFilter: req.sourceFilter || null,
        planFilter: req.planFilter || null,
        memberId: req.memberId || null,
        transactionTypeFilter: req.transactionTypeFilter || null,
        attendanceStatusFilter: req.attendanceStatusFilter || null,
        attendanceSourceFilter: req.attendanceSourceFilter || null,
        leadSourceFilter: req.leadSourceFilter || null,
        search: req.search || null,
        recordView: req.recordView || null,
        sortBy: req.sortBy || null,
        sortDir: req.sortDir || null,
      },
      exported_by_user_id: req.actorUserId || null,
      exported_by_name: req.actorName,
    });
    return { ...built, recordCount: report.total, log };
  }
  const selectedSet =
    Array.isArray(req.selectedIds) && req.selectedIds.length > 0
      ? new Set(req.selectedIds)
      : null;
  const bizSlug = data.businessName.replace(/[^a-zA-Z0-9]+/g, "_").slice(0, 32) || "Business";
  const todayIso = new Date().toISOString().slice(0, 10);

  let reportName = "";
  let fileNameBase = "";
  let sheets: ExportSheetDef[] = [];
  let recordCount = 0;

  // 1. MEMBERS EXPORT
  if (req.module === "members") {
    let list = data.members;
    if (selectedSet) list = list.filter((m) => selectedSet.has(m.id));
    if (req.statusFilter && req.statusFilter !== "all") {
      list = list.filter((m) => m.status === req.statusFilter);
    }

    const isContactList = req.preset === "contact_list";
    reportName = isContactList ? "Member Contact List" : "Members Export";
    fileNameBase = `${bizSlug}_${isContactList ? "Member_Contacts" : "Members"}`;
    recordCount = list.length;

    const headers = isContactList
      ? ["Member ID", "Full Name", "Mobile Number", "Email", "Status", "Plan", "Expiry Date"]
      : [
          "Member ID",
          "Full Name",
          "Mobile Number",
          "Email",
          "Gender",
          "Date of Birth",
          "Blood Group",
          "Address",
          "City",
          "Joining Date",
          "Status",
          "Current Plan",
          "Start Date",
          "Expiry Date",
          "Plan Fee",
          "Discount",
          "Paid Amount",
          "Pending Balance",
          "Membership Source",
          "Notes",
        ];

    const rows = list.map((m) =>
      isContactList
        ? {
            "Member ID": m.member_code,
            "Full Name": m.full_name,
            "Mobile Number": m.phone,
            Email: m.email || "",
            Status: m.status,
            Plan: m.current_membership?.plan_name || "",
            "Expiry Date": m.current_membership?.end_date || "",
          }
        : {
            "Member ID": m.member_code,
            "Full Name": m.full_name,
            "Mobile Number": m.phone,
            Email: m.email || "",
            Gender: m.gender || "",
            "Date of Birth": m.date_of_birth || "",
            "Blood Group": m.blood_group || "",
            Address: m.address || "",
            City: m.city || "",
            "Joining Date": m.join_date,
            Status: m.status,
            "Current Plan": m.current_membership?.plan_name || "",
            "Start Date": m.current_membership?.start_date || "",
            "Expiry Date": m.current_membership?.end_date || "",
            "Plan Fee": m.current_membership?.plan_fee ?? 0,
            Discount: m.current_membership?.discount ?? 0,
            "Paid Amount": m.current_membership?.paid_amount ?? 0,
            "Pending Balance": m.current_membership?.balance_amount ?? 0,
            "Membership Source":
              m.current_membership?.data_source === "import" ? "Imported Historical" : "MemSubs",
            Notes: m.notes || "",
          }
    );

    sheets = [{ name: reportName, headers, rows }];
  }

  // 2. LEADS EXPORT
  else if (req.module === "leads") {
    let list = data.leads;
    if (selectedSet) list = list.filter((l) => selectedSet.has(l.id));
    if (req.statusFilter && req.statusFilter !== "all") {
      if (req.statusFilter === "followup_due") {
        list = list.filter(
          (l) =>
            l.status !== "converted" &&
            l.status !== "dropped" &&
            Boolean(l.next_followup_date && l.next_followup_date.slice(0, 10) <= todayIso)
        );
      } else {
        list = list.filter((l) => l.status === req.statusFilter);
      }
    }
    if (req.sourceFilter && req.sourceFilter !== "all") {
      list = list.filter((l) => l.source === req.sourceFilter);
    }
    list = list.filter((l) => inDateRange(l.latest_enquiry_at || l.created_at, req.dateFrom, req.dateTo));

    reportName = "Leads Export";
    fileNameBase = `${bizSlug}_Leads`;
    recordCount = list.length;

    const headers = [
      "Lead Name",
      "Mobile Number",
      "Email",
      "Interested Service",
      "Lead Source",
      "Stage",
      "Enquiry Date",
      "Follow-up Date",
      "Notes",
    ];
    const rows = list.map((l) => ({
      "Lead Name": l.full_name,
      "Mobile Number": l.phone,
      Email: l.email || "",
      "Interested Service": l.interested_service || "",
      "Lead Source": l.source.replace(/_/g, " "),
      Stage: l.status.replace(/_/g, " "),
      "Enquiry Date": (l.latest_enquiry_at || l.created_at || "").slice(0, 10),
      "Follow-up Date": l.next_followup_date ? l.next_followup_date.slice(0, 10) : "",
      Notes: l.notes || "",
    }));
    sheets = [{ name: "Leads", headers, rows }];
  }

  // 3. MEMBERSHIP HISTORY EXPORT
  else if (req.module === "memberships") {
    const memberById = new Map(data.members.map((m) => [m.id, m]));
    let list = data.memberships;
    if (req.statusFilter && req.statusFilter !== "all") {
      list = list.filter((ms) => ms.status === req.statusFilter);
    }
    list = list.filter((ms) => inDateRange(ms.start_date, req.dateFrom, req.dateTo));

    reportName = "Membership History Export";
    fileNameBase = `${bizSlug}_Membership_History`;
    recordCount = list.length;

    const headers = [
      "Member ID",
      "Member Name",
      "Mobile Number",
      "Plan Name",
      "Action Type",
      "Start Date",
      "Expiry Date",
      "Plan Fee",
      "Discount",
      "Final Amount",
      "Paid Amount",
      "Pending Balance",
      "Status",
      "Data Source",
      "Notes",
    ];
    const rows = list.map((ms) => {
      const m = memberById.get(ms.member_id);
      return {
        "Member ID": m?.member_code || "",
        "Member Name": m?.full_name || "",
        "Mobile Number": m?.phone || "",
        "Plan Name": ms.plan_name,
        "Action Type": ms.action_type || "initial",
        "Start Date": ms.start_date,
        "Expiry Date": ms.end_date,
        "Plan Fee": ms.plan_fee,
        Discount: ms.discount,
        "Final Amount": ms.final_amount,
        "Paid Amount": ms.paid_amount,
        "Pending Balance": ms.balance_amount,
        Status: ms.status,
        "Data Source": ms.data_source === "import" ? "Imported Historical" : "MemSubs",
        Notes: ms.notes || "",
      };
    });
    sheets = [{ name: "Membership History", headers, rows }];
  }

  // 4. RENEWALS PIPELINE EXPORT
  else if (req.module === "renewals") {
    let list = data.members.filter((m) => {
      if (req.statusFilter === "expiring_soon") return m.status === "expiring_soon";
      if (req.statusFilter === "grace_period") return m.status === "grace_period";
      if (req.statusFilter === "expired") return m.status === "expired";
      return m.status === "expiring_soon" || m.status === "grace_period" || m.status === "expired";
    });
    list = list.filter((m) => inDateRange(m.current_membership?.end_date, req.dateFrom, req.dateTo));

    reportName = "Renewals Pipeline Export";
    fileNameBase = `${bizSlug}_Renewals`;
    recordCount = list.length;

    const headers = [
      "Member ID",
      "Member Name",
      "Mobile Number",
      "Plan",
      "Expiry Date",
      "Status",
      "Plan Fee",
      "Pending Balance",
    ];
    const rows = list.map((m) => ({
      "Member ID": m.member_code,
      "Member Name": m.full_name,
      "Mobile Number": m.phone,
      Plan: m.current_membership?.plan_name || "",
      "Expiry Date": m.current_membership?.end_date || "",
      Status: m.status,
      "Plan Fee": m.current_membership?.plan_fee ?? 0,
      "Pending Balance": m.current_membership?.balance_amount ?? 0,
    }));
    sheets = [{ name: "Renewals", headers, rows }];
  }

  // 5. MEMBER PAYMENTS EXPORT
  else if (req.module === "member_payments") {
    let list = data.payments;
    if (req.modeFilter && req.modeFilter !== "all") {
      list = list.filter((p) => p.payment_mode === req.modeFilter);
    }
    if (req.statusFilter && req.statusFilter !== "all") {
      list = list.filter((p) => p.status === req.statusFilter);
    }
    if (req.sourceFilter && req.sourceFilter !== "all") {
      list = list.filter((p) => (p.data_source || "manual") === req.sourceFilter);
    }
    list = list.filter((p) => inDateRange(p.paid_at, req.dateFrom, req.dateTo));

    reportName = "Member Payments Export";
    fileNameBase = `${bizSlug}_Member_Payments`;
    recordCount = list.length;

    const headers = [
      "Payment Date",
      "Member Name",
      "Plan",
      "Amount",
      "Payment Method",
      "Transaction Ref",
      "Status",
      "Record Origin",
      "Notes",
    ];
    const rows = list.map((p) => ({
      "Payment Date": (p.paid_at || "").slice(0, 10),
      "Member Name": p.member_name || "",
      Plan: p.plan_name || "",
      Amount: p.amount,
      "Payment Method": p.payment_mode.toUpperCase(),
      "Transaction Ref": p.transaction_ref || "",
      Status: p.status,
      "Record Origin": p.data_source === "import" ? "Imported Historical" : "MemSubs Live",
      Notes: p.notes || "",
    }));
    sheets = [{ name: "Member Payments", headers, rows }];
  }

  // 6. PENDING BALANCES EXPORT
  else if (req.module === "pending_balances") {
    const list = data.members.filter((m) => (m.current_membership?.balance_amount || 0) > 0);
    reportName = "Pending Balances Export";
    fileNameBase = `${bizSlug}_Pending_Balances`;
    recordCount = list.length;

    const headers = [
      "Member ID",
      "Member Name",
      "Mobile Number",
      "Plan",
      "Expiry Date",
      "Final Fee",
      "Paid Amount",
      "Pending Balance",
      "Status",
    ];
    const rows = list.map((m) => ({
      "Member ID": m.member_code,
      "Member Name": m.full_name,
      "Mobile Number": m.phone,
      Plan: m.current_membership?.plan_name || "",
      "Expiry Date": m.current_membership?.end_date || "",
      "Final Fee": m.current_membership?.final_amount ?? 0,
      "Paid Amount": m.current_membership?.paid_amount ?? 0,
      "Pending Balance": m.current_membership?.balance_amount ?? 0,
      Status: m.status,
    }));
    sheets = [{ name: "Pending Balances", headers, rows }];
  }

  // 7. ATTENDANCE EXPORT (BUSINESS-WIDE OR SINGLE MEMBER, TRUE .XLSX + .CSV)
  else if (req.module === "attendance") {
    const attResult = await listBusinessAttendance({
      businessId: req.businessId,
      timezone: data.timezone,
      from: req.dateFrom || null,
      to: req.dateTo || null,
      memberId: req.memberId || null,
    });
    let records: MemberAttendance[] = attResult.records;
    if (req.sourceFilter && req.sourceFilter !== "all") {
      records = records.filter((r) => r.source === req.sourceFilter);
    }

    reportName = req.memberId ? "Member Attendance Export" : "Business Attendance Export";
    fileNameBase = `${bizSlug}_Attendance`;
    recordCount = records.length;

    const detailHeaders = [
      "Date",
      "Member ID",
      "Member Name",
      "Status",
      "Source",
      "Check-In Time",
      "Check-Out Time",
      "Recorded By",
      "Notes",
    ];
    const detailRows = records.map((r) => ({
      Date: r.attendance_date,
      "Member ID": r.member_code || "",
      "Member Name": r.member_name || "",
      Status: getAttendanceStatusLabel(r.status),
      Source: r.source === "qr" ? "QR Check-In" : "Manual",
      "Check-In Time": formatAttendanceTime(r.check_in_time, data.timezone),
      "Check-Out Time": formatAttendanceTime(r.check_out_time, data.timezone),
      "Recorded By": r.recorded_by_name,
      Notes: r.notes || "",
    }));

    // Build per-member Attendance Summary sheet
    const summaryMap = new Map<
      string,
      { code: string; name: string; present: number; late: number; absent: number; leave: number; qr: number; manual: number }
    >();
    for (const r of records) {
      const prev = summaryMap.get(r.member_id) || {
        code: r.member_code || "",
        name: r.member_name || "Member",
        present: 0,
        late: 0,
        absent: 0,
        leave: 0,
        qr: 0,
        manual: 0,
      };
      if (r.status === "present") prev.present += 1;
      else if (r.status === "late") prev.late += 1;
      else if (r.status === "absent") prev.absent += 1;
      else if (r.status === "leave") prev.leave += 1;
      if (r.source === "qr") prev.qr += 1;
      else prev.manual += 1;
      summaryMap.set(r.member_id, prev);
    }

    const summaryHeaders = [
      "Member ID",
      "Member Name",
      "Present",
      "Late",
      "Absent",
      "Leave",
      "Manual Check-Ins",
      "QR Check-Ins",
      "Attendance %",
    ];
    const summaryRows = Array.from(summaryMap.values()).map((s) => {
      const total = s.present + s.late + s.absent + s.leave;
      const pct = total > 0 ? `${Math.round(((s.present + s.late) / total) * 100)}%` : "0%";
      return {
        "Member ID": s.code,
        "Member Name": s.name,
        Present: s.present,
        Late: s.late,
        Absent: s.absent,
        Leave: s.leave,
        "Manual Check-Ins": s.manual,
        "QR Check-Ins": s.qr,
        "Attendance %": pct,
      };
    });

    sheets = [
      { name: "Attendance Records", headers: detailHeaders, rows: detailRows },
      { name: "Attendance Summary", headers: summaryHeaders, rows: summaryRows },
    ];
  }

  // 8. BUSINESS REPORTS (7 STRUCTURED REPORTS)
  else if (req.module === "business_reports") {
    const key = req.reportKey || "member_summary";
    if (key === "member_details") return generateBusinessExport({ ...req, module: "members", preset: "full" });
    if (["expired_members", "grace_period_members"].includes(key)) {
      return generateBusinessExport({
        ...req,
        module: "renewals",
        statusFilter: key === "expired_members" ? "expired" : "grace_period",
      });
    }
    if (["daily_attendance", "member_attendance", "attendance_sources"].includes(key)) {
      return generateBusinessExport({ ...req, module: "attendance" });
    }
    if (["lead_status", "followup_history", "conversion_details"].includes(key)) {
      return generateBusinessExport({ ...req, reportKey: "lead_report" });
    }
    if (key === "member_summary") {
      reportName = "Member Summary Report";
      fileNameBase = `${bizSlug}_Member_Summary_Report`;
      const counts = {
        Total: data.members.length,
        Active: data.members.filter((m) => m.status === "active").length,
        "Expiring Soon": data.members.filter((m) => m.status === "expiring_soon").length,
        "Grace Period": data.members.filter((m) => m.status === "grace_period").length,
        Expired: data.members.filter((m) => m.status === "expired").length,
        Inactive: data.members.filter((m) => m.status === "inactive").length,
      };
      recordCount = data.members.length;
      sheets = [
        {
          name: "Summary",
          headers: ["Metric", "Count"],
          rows: Object.entries(counts).map(([Metric, Count]) => ({ Metric, Count })),
        },
        {
          name: "Member Roster",
          headers: ["Member ID", "Full Name", "Mobile", "Status", "Plan", "Expiry Date", "Balance Due"],
          rows: data.members.map((m) => ({
            "Member ID": m.member_code,
            "Full Name": m.full_name,
            Mobile: m.phone,
            Status: m.status,
            Plan: m.current_membership?.plan_name || "",
            "Expiry Date": m.current_membership?.end_date || "",
            "Balance Due": m.current_membership?.balance_amount ?? 0,
          })),
        },
      ];
    } else if (key === "membership_status") {
      reportName = "Membership Status Report";
      fileNameBase = `${bizSlug}_Membership_Status_Report`;
      const byPlan = new Map<string, { total: number; active: number; expired: number; due: number }>();
      for (const m of data.members) {
        const pname = m.current_membership?.plan_name || "No Plan";
        const cur = byPlan.get(pname) || { total: 0, active: 0, expired: 0, due: 0 };
        cur.total += 1;
        if (m.status === "active" || m.status === "expiring_soon") cur.active += 1;
        if (m.status === "expired" || m.status === "grace_period") cur.expired += 1;
        cur.due += m.current_membership?.balance_amount ?? 0;
        byPlan.set(pname, cur);
      }
      recordCount = data.members.length;
      sheets = [
        {
          name: "Plan Breakdown",
          headers: ["Plan Name", "Total Members", "Active", "Expired/Grace", "Pending Balance"],
          rows: Array.from(byPlan.entries()).map(([plan, v]) => ({
            "Plan Name": plan,
            "Total Members": v.total,
            Active: v.active,
            "Expired/Grace": v.expired,
            "Pending Balance": v.due,
          })),
        },
      ];
    } else if (key === "renewal_report") {
      return generateBusinessExport({ ...req, module: "renewals" });
    } else if (key === "collection_report") {
      reportName = "Collection Report";
      fileNameBase = `${bizSlug}_Collection_Report`;
      const scopedPayments = data.payments.filter((p) =>
        inDateRange(p.paid_at, req.dateFrom, req.dateTo)
      );
      const livePayments = scopedPayments.filter((p) => p.data_source !== "import");
      const importedPayments = scopedPayments.filter((p) => p.data_source === "import");
      const byMode = new Map<string, { count: number; total: number }>();
      for (const p of livePayments) {
        const mode = p.payment_mode.toUpperCase();
        const cur = byMode.get(mode) || { count: 0, total: 0 };
        cur.count += 1;
        cur.total += p.amount;
        byMode.set(mode, cur);
      }
      recordCount = scopedPayments.length;
      sheets = [
        {
          name: "Collection Summary",
          headers: ["Category", "Transactions", "Total Amount"],
          rows: [
            ...Array.from(byMode.entries()).map(([mode, v]) => ({
              Category: `MemSubs Live — ${mode}`,
              Transactions: v.count,
              "Total Amount": v.total,
            })),
            {
              Category: "TOTAL MemSubs LIVE COLLECTIONS",
              Transactions: livePayments.length,
              "Total Amount": livePayments.reduce((s, p) => s + p.amount, 0),
            },
            ...(importedPayments.length > 0
              ? [
                  {
                    Category: "Imported Historical Payments (Excluded from Live Total)",
                    Transactions: importedPayments.length,
                    "Total Amount": importedPayments.reduce((s, p) => s + p.amount, 0),
                  },
                ]
              : []),
          ],
        },
        {
          name: "Transactions",
          headers: ["Date", "Member", "Plan", "Amount", "Method", "Reference", "Status", "Origin"],
          rows: scopedPayments.map((p) => ({
            Date: (p.paid_at || "").slice(0, 10),
            Member: p.member_name || "",
            Plan: p.plan_name || "",
            Amount: p.amount,
            Method: p.payment_mode.toUpperCase(),
            Reference: p.transaction_ref || "",
            Status: p.status,
            Origin: p.data_source === "import" ? "Imported Historical" : "MemSubs Live",
          })),
        },
      ];
    } else if (key === "pending_payment_report") {
      return generateBusinessExport({ ...req, module: "pending_balances" });
    } else if (key === "lead_report") {
      reportName = "Lead Funnel Report";
      fileNameBase = `${bizSlug}_Lead_Report`;
      const scopedLeads = data.leads.filter((l) =>
        inDateRange(l.latest_enquiry_at || l.created_at, req.dateFrom, req.dateTo)
      );
      const stages = ["new", "follow_up", "trial", "converted", "dropped"] as const;
      recordCount = scopedLeads.length;
      sheets = [
        {
          name: "Funnel Summary",
          headers: ["Stage", "Count"],
          rows: [
            ...stages.map((s) => ({
              Stage: s.replace(/_/g, " ").toUpperCase(),
              Count: scopedLeads.filter((l) => l.status === s).length,
            })),
            { Stage: "TOTAL LEADS", Count: scopedLeads.length },
          ],
        },
        {
          name: "Leads Detail",
          headers: ["Name", "Mobile", "Source", "Stage", "Interested In", "Follow-up Date", "Notes"],
          rows: scopedLeads.map((l) => ({
            Name: l.full_name,
            Mobile: l.phone,
            Source: l.source.replace(/_/g, " "),
            Stage: l.status.replace(/_/g, " "),
            "Interested In": l.interested_service || "",
            "Follow-up Date": l.next_followup_date ? l.next_followup_date.slice(0, 10) : "",
            Notes: l.notes || "",
          })),
        },
      ];
    } else if (key === "business_performance") {
      reportName = "Business Performance Summary";
      fileNameBase = `${bizSlug}_Business_Performance_Summary`;
      const activeMembers = data.members.filter((m) => m.status === "active").length;
      const renewalCandidates = data.members.filter((m) =>
        ["expiring_soon", "grace_period", "expired"].includes(m.status)
      ).length;
      const outstandingBalance = data.members.reduce(
        (sum, member) => sum + (member.current_membership?.balance_amount || 0),
        0
      );
      const collections = data.payments.reduce((sum, payment) => sum + payment.amount, 0);
      const convertedLeads = data.leads.filter((lead) => lead.status === "converted").length;
      recordCount = data.members.length + data.payments.length + data.leads.length;
      sheets = [
        {
          name: "Performance Summary",
          headers: ["Metric", "Value"],
          rows: [
            { Metric: "Total Members", Value: data.members.length },
            { Metric: "Active Members", Value: activeMembers },
            { Metric: "Renewal Candidates", Value: renewalCandidates },
            { Metric: "Outstanding Balance", Value: outstandingBalance },
            { Metric: "Total Collections", Value: collections },
            { Metric: "Total Leads", Value: data.leads.length },
            { Metric: "Converted Leads", Value: convertedLeads },
          ],
        },
      ];
    } else if (key === "attendance_report") {
      return generateBusinessExport({ ...req, module: "attendance" });
    }
  }

  const built = await buildSpreadsheetBuffer({
    sheets,
    format: req.format,
    fileNameBase,
  });

  const log = await recordExportLog({
    scope: "business",
    business_id: req.businessId,
    module: req.module,
    report_name: reportName || req.module,
    file_name: built.fileName,
    file_format: req.format,
    record_count: recordCount,
    filters_applied: {
      preset: req.preset || null,
      reportKey: req.reportKey || null,
      dateFrom: req.dateFrom || null,
      dateTo: req.dateTo || null,
      statusFilter: req.statusFilter || null,
      modeFilter: req.modeFilter || null,
      sourceFilter: req.sourceFilter || null,
      selectedCount: selectedSet ? selectedSet.size : null,
    },
    exported_by_user_id: req.actorUserId || null,
    exported_by_name: req.actorName,
  });

  return { ...built, recordCount, log };
}

// ---------------------------------------------------------------------------
// SUPER ADMIN EXPORTS & 5 PLATFORM REPORTS (100% SERVER-AUTHORITATIVE)
// ---------------------------------------------------------------------------

export interface PlatformExportRequest {
  actorUserId?: string | null;
  actorName: string;
  module: PlatformExportModule;
  format: ExportFormat;
  reportKey?: string;
  dateFrom?: string;
  dateTo?: string;
  statusFilter?: string;
  methodFilter?: string;
  planFilter?: string;
  attendanceFilter?: string;
  businessIdFilter?: string;
  selectedIds?: string[];
}

export async function generatePlatformExport(req: PlatformExportRequest) {
  const [businesses, payments, subscriptions, plans, settings] = await Promise.all([
    listAdminBusinesses(),
    listAdminPayments(),
    listAdminSubscriptions(),
    listAdminSaasPlans(),
    getAdminPlatformSettings(),
  ]);

  const selectedSet =
    Array.isArray(req.selectedIds) && req.selectedIds.length > 0
      ? new Set(req.selectedIds)
      : null;
  const todayIso = new Date().toISOString().slice(0, 10);

  let reportName = "";
  let fileNameBase = "";
  let sheets: ExportSheetDef[] = [];
  let recordCount = 0;

  // 1. BUSINESSES DIRECTORY EXPORT
  if (req.module === "businesses") {
    let list = businesses;
    if (selectedSet) list = list.filter((b) => selectedSet.has(b.id));
    if (req.statusFilter && req.statusFilter !== "all") {
      list = list.filter((b) => {
        const isSuspended = b.account_status === "suspended";
        const isTrial = !isSuspended && b.status === "trial";
        const isExpired =
          !isSuspended && Boolean(b.subscription_end_date && b.subscription_end_date < todayIso);
        if (req.statusFilter === "suspended") return isSuspended;
        if (req.statusFilter === "trial") return isTrial;
        if (req.statusFilter === "expired") return isExpired;
        if (req.statusFilter === "active") return !isSuspended && !isExpired;
        return true;
      });
    }
    if (req.planFilter && req.planFilter !== "all") {
      list = list.filter(
        (b) => b.subscription_plan.toLowerCase() === req.planFilter!.toLowerCase()
      );
    }
    if (req.attendanceFilter && req.attendanceFilter !== "all") {
      if (req.attendanceFilter === "enabled") list = list.filter((b) => b.attendance_enabled);
      else if (req.attendanceFilter === "disabled") list = list.filter((b) => !b.attendance_enabled);
      else if (req.attendanceFilter === "qr") {
        list = list.filter((b) => b.attendance_enabled && b.qr_attendance_enabled);
      }
    }

    reportName = "Businesses Export";
    fileNameBase = "MEMSUBS_Platform_Businesses";
    recordCount = list.length;

    const headers = [
      "Business Code",
      "Business Name",
      "Owner Name",
      "Category",
      "Registered Mobile",
      "Contact Email",
      "Admin Username",
      "SaaS Plan",
      "Subscription Start",
      "Subscription Expiry",
      "Account Status",
      "Lifecycle Status",
      "Attendance Enabled",
      "Manual Attendance",
      "QR Attendance",
      "Onboarded On",
    ];
    const rows = list.map((b) => ({
      "Business Code": b.business_code,
      "Business Name": b.name,
      "Owner Name": b.owner_name,
      Category: b.category,
      "Registered Mobile": b.phone,
      "Contact Email": sanitizePublicEmail(b.email),
      "Admin Username": b.business_admin.username || "",
      "SaaS Plan": b.subscription_plan,
      "Subscription Start": b.subscription_start_date,
      "Subscription Expiry": b.subscription_end_date,
      "Account Status": b.account_status,
      "Lifecycle Status": b.status,
      "Attendance Enabled": b.attendance_enabled ? "Yes" : "No",
      "Manual Attendance": b.manual_attendance_enabled ? "Yes" : "No",
      "QR Attendance": b.qr_attendance_enabled ? "Yes" : "No",
      "Onboarded On": (b.created_at || "").slice(0, 10),
    }));
    sheets = [{ name: "Businesses", headers, rows }];
  }

  // 2. SAAS PAYMENTS EXPORT
  else if (req.module === "saas_payments") {
    let list = payments;
    if (req.statusFilter && req.statusFilter !== "all") {
      list = list.filter((p) => p.status === req.statusFilter);
    }
    if (req.methodFilter && req.methodFilter !== "all") {
      list = list.filter((p) => p.payment_method === req.methodFilter);
    }
    if (req.businessIdFilter && req.businessIdFilter !== "all") {
      list = list.filter((p) => p.business_id === req.businessIdFilter);
    }
    list = list.filter((p) => inDateRange(p.paid_at, req.dateFrom, req.dateTo));

    reportName = "SaaS Payments Export";
    fileNameBase = "MEMSUBS_SaaS_Payments";
    recordCount = list.length;

    const headers = [
      "Invoice Number",
      "Business Name",
      "Plan",
      "Amount",
      "Payment Method",
      "Status",
      "Reference No",
      "Paid Date",
      "Notes",
    ];
    const rows = list.map((p) => ({
      "Invoice Number": p.invoice_number,
      "Business Name": p.business_name,
      Plan: p.plan_name || "",
      Amount: p.amount,
      "Payment Method": p.payment_method.replace(/_/g, " ").toUpperCase(),
      Status: p.status,
      "Reference No": p.reference_no || "",
      "Paid Date": (p.paid_at || "").slice(0, 10),
      Notes: p.notes || "",
    }));
    sheets = [{ name: "SaaS Payments", headers, rows }];
  }

  // 3. SUBSCRIPTIONS & RENEWALS EXPORT
  else if (req.module === "saas_subscriptions") {
    const mode = req.statusFilter || "history";
    const reminderDays = settings.renewal_reminder_days || 15;
    const nowMs = Date.now();

    if (mode === "upcoming" || mode === "expired" || mode === "current") {
      let bizList = businesses;
      if (mode === "upcoming") {
        bizList = businesses.filter((b) => {
          if (!b.subscription_end_date) return false;
          const days = Math.ceil(
            (new Date(`${b.subscription_end_date}T23:59:59Z`).getTime() - nowMs) / 86400000
          );
          return days >= 0 && days <= reminderDays;
        });
      } else if (mode === "expired") {
        bizList = businesses.filter(
          (b) => Boolean(b.subscription_end_date && b.subscription_end_date < todayIso)
        );
      }

      reportName =
        mode === "upcoming"
          ? "Upcoming SaaS Renewals"
          : mode === "expired"
            ? "Expired SaaS Subscriptions"
            : "Current SaaS Subscriptions";
      fileNameBase = `MEMSUBS_${reportName.replace(/\s+/g, "_")}`;
      recordCount = bizList.length;

      const headers = [
        "Business Code",
        "Business Name",
        "Owner",
        "Phone",
        "Plan",
        "Start Date",
        "Expiry Date",
        "Account Status",
      ];
      const rows = bizList.map((b) => ({
        "Business Code": b.business_code,
        "Business Name": b.name,
        Owner: b.owner_name,
        Phone: b.phone,
        Plan: b.subscription_plan,
        "Start Date": b.subscription_start_date,
        "Expiry Date": b.subscription_end_date,
        "Account Status": b.account_status,
      }));
      sheets = [{ name: reportName.slice(0, 31), headers, rows }];
    } else {
      const scopedSubs = subscriptions.filter((s) =>
        inDateRange(s.start_date, req.dateFrom, req.dateTo)
      );
      reportName = "SaaS Subscription History";
      fileNameBase = "MEMSUBS_Subscription_History";
      recordCount = scopedSubs.length;

      const headers = [
        "Business Name",
        "Plan Name",
        "Action",
        "Start Date",
        "Expiry Date",
        "Billing Amount",
        "Status",
        "Notes",
      ];
      const rows = scopedSubs.map((s) => ({
        "Business Name": s.business_name,
        "Plan Name": s.plan_name,
        Action: (s.action_type || "initial").replace(/_/g, " "),
        "Start Date": s.start_date,
        "Expiry Date": s.current_period_end,
        "Billing Amount": s.billing_amount,
        Status: s.status,
        Notes: s.notes || "",
      }));
      sheets = [{ name: "Subscription History", headers, rows }];
    }
  }

  // 4. PLATFORM REPORTS (5 STRUCTURED REPORTS)
  else if (req.module === "platform_reports") {
    const key = req.reportKey || "business_growth";
    if (key === "business_growth") {
      reportName = "Platform Business Growth Report";
      fileNameBase = "MEMSUBS_Business_Growth_Report";
      const byMonth = new Map<string, number>();
      for (const b of businesses) {
        const ym = (b.created_at || todayIso).slice(0, 7);
        byMonth.set(ym, (byMonth.get(ym) || 0) + 1);
      }
      recordCount = businesses.length;
      sheets = [
        {
          name: "Monthly Onboarding",
          headers: ["Month", "New Businesses Onboarded"],
          rows: Array.from(byMonth.entries())
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([Month, count]) => ({ Month, "New Businesses Onboarded": count })),
        },
        {
          name: "All Businesses",
          headers: ["Business Code", "Business Name", "Category", "Plan", "Status", "Onboarded On"],
          rows: businesses.map((b) => ({
            "Business Code": b.business_code,
            "Business Name": b.name,
            Category: b.category,
            Plan: b.subscription_plan,
            Status: b.account_status,
            "Onboarded On": (b.created_at || "").slice(0, 10),
          })),
        },
      ];
    } else if (key === "subscription_status") {
      reportName = "Business Subscription Status Report";
      fileNameBase = "MEMSUBS_Subscription_Status_Report";
      const active = businesses.filter(
        (b) => b.account_status === "active" && (!b.subscription_end_date || b.subscription_end_date >= todayIso)
      ).length;
      const trial = businesses.filter((b) => b.account_status === "active" && b.status === "trial").length;
      const expired = businesses.filter(
        (b) => b.account_status !== "suspended" && b.subscription_end_date && b.subscription_end_date < todayIso
      ).length;
      const suspended = businesses.filter((b) => b.account_status === "suspended").length;
      recordCount = businesses.length;
      sheets = [
        {
          name: "Status Summary",
          headers: ["Status", "Businesses"],
          rows: [
            { Status: "Active", Businesses: active },
            { Status: "Trial", Businesses: trial },
            { Status: "Expired", Businesses: expired },
            { Status: "Suspended", Businesses: suspended },
            { Status: "TOTAL", Businesses: businesses.length },
          ],
        },
      ];
    } else if (key === "saas_collections") {
      reportName = "SaaS Collections Report";
      fileNameBase = "MEMSUBS_SaaS_Collections_Report";
      const scoped = payments.filter((p) => inDateRange(p.paid_at, req.dateFrom, req.dateTo));
      const completed = scoped.filter((p) => p.status === "completed");
      const pending = scoped.filter((p) => p.status === "pending");
      const failed = scoped.filter((p) => p.status === "failed");
      recordCount = scoped.length;
      sheets = [
        {
          name: "Collections Summary",
          headers: ["Status", "Invoices", "Total Amount"],
          rows: [
            { Status: "Completed", Invoices: completed.length, "Total Amount": completed.reduce((s, p) => s + p.amount, 0) },
            { Status: "Pending", Invoices: pending.length, "Total Amount": pending.reduce((s, p) => s + p.amount, 0) },
            { Status: "Failed", Invoices: failed.length, "Total Amount": failed.reduce((s, p) => s + p.amount, 0) },
          ],
        },
        {
          name: "Invoices",
          headers: ["Invoice", "Business", "Plan", "Amount", "Method", "Status", "Date"],
          rows: scoped.map((p) => ({
            Invoice: p.invoice_number,
            Business: p.business_name,
            Plan: p.plan_name || "",
            Amount: p.amount,
            Method: p.payment_method,
            Status: p.status,
            Date: (p.paid_at || "").slice(0, 10),
          })),
        },
      ];
    } else if (key === "mrr_breakdown") {
      reportName = "Monthly Recurring Revenue (MRR) Report";
      fileNameBase = "MEMSUBS_MRR_Report";
      const planPriceByName = new Map(plans.map((p) => [p.name.toLowerCase(), p]));
      const activeBusinesses = businesses.filter(
        (b) => b.account_status === "active" && (!b.subscription_end_date || b.subscription_end_date >= todayIso)
      );
      const rows = activeBusinesses.map((b) => {
        const plan = planPriceByName.get(b.subscription_plan.toLowerCase());
        const days = plan?.duration_days || 30;
        const monthlyRate = plan ? Math.round((plan.price / days) * 30) : 0;
        return {
          "Business Code": b.business_code,
          "Business Name": b.name,
          "SaaS Plan": b.subscription_plan,
          "Plan Price": plan?.price || 0,
          "Estimated Monthly MRR": monthlyRate,
          "Expiry Date": b.subscription_end_date,
        };
      });
      const totalMrr = rows.reduce((s, r) => s + r["Estimated Monthly MRR"], 0);
      recordCount = rows.length;
      sheets = [
        {
          name: "MRR Summary",
          headers: ["Metric", "Value"],
          rows: [
            { Metric: "Active Paying Businesses", Value: rows.length },
            { Metric: "Estimated Monthly Recurring Revenue (INR)", Value: totalMrr },
          ],
        },
        {
          name: "MRR by Business",
          headers: ["Business Code", "Business Name", "SaaS Plan", "Plan Price", "Estimated Monthly MRR", "Expiry Date"],
          rows,
        },
      ];
    } else if (key === "renewal_summary") {
      return generatePlatformExport({ ...req, module: "saas_subscriptions", statusFilter: "upcoming" });
    }
  }

  const built = await buildSpreadsheetBuffer({
    sheets,
    format: req.format,
    fileNameBase,
  });

  const log = await recordExportLog({
    scope: "platform",
    business_id: null,
    module: req.module,
    report_name: reportName || req.module,
    file_name: built.fileName,
    file_format: req.format,
    record_count: recordCount,
    filters_applied: {
      reportKey: req.reportKey || null,
      dateFrom: req.dateFrom || null,
      dateTo: req.dateTo || null,
      statusFilter: req.statusFilter || null,
      methodFilter: req.methodFilter || null,
      planFilter: req.planFilter || null,
      selectedCount: selectedSet ? selectedSet.size : null,
    },
    exported_by_user_id: req.actorUserId || null,
    exported_by_name: req.actorName,
  });

  return { ...built, recordCount, log };
}
