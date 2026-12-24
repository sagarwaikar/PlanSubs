import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import { noStoreJson, readJsonBodyWithLimit, verifySameOriginRequest } from "@/lib/security";
import {
  loadBusinessDataForExport,
  queryConsolidatedBusinessReport,
  type ConsolidatedBusinessReportKey,
} from "@/lib/export-server";
import { listBusinessAttendance } from "@/lib/attendance-server";
import type { BusinessLocalExportSnapshot } from "@/lib/export-server";

const PAGE_SIZE_MAX = 100;

function inRange(value: string | null | undefined, from?: string, to?: string) {
  if (!value) return false;
  const date = value.slice(0, 10);
  return (!from || date >= from) && (!to || date <= to);
}

function csvSafe(value: unknown) {
  return String(value ?? "").toLowerCase();
}

export async function POST(request: NextRequest) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;
  const businessId = auth.context?.businessId;
  if (!businessId) return noStoreJson({ error: "Business workspace not found." }, { status: 403 });

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 8_388_608);
  if (!parsed.ok) return noStoreJson({ error: parsed.error }, { status: parsed.status });
  const body = parsed.data;
  const reportKey = typeof body.reportKey === "string" ? body.reportKey : "member_directory";

  const leadsReportKeys = new Set([
    "leads_combined",
    "leads_directory",
    "lead_report",
    "lead_status",
    "followup_history",
    "conversion_details",
  ]);
  const attendanceReportKeys = new Set([
    "attendance_combined",
    "daily_attendance",
    "member_attendance",
    "attendance_sources",
    "attendance_report",
  ]);
  if (leadsReportKeys.has(reportKey) && auth.context?.business?.leads_management_enabled === false) {
    return noStoreJson({ error: "Leads Management is disabled for this business." }, { status: 403 });
  }
  if (attendanceReportKeys.has(reportKey) && auth.context?.business?.attendance_enabled === false) {
    return noStoreJson({ error: "Attendance tracking is disabled for this business." }, { status: 403 });
  }
  const page = Math.max(1, Number(body.page) || 1);
  const pageSize = Math.min(PAGE_SIZE_MAX, Math.max(10, Number(body.pageSize) || 25));
  const search = typeof body.search === "string" ? body.search.trim().toLowerCase() : "";
  const dateFrom = typeof body.dateFrom === "string" ? body.dateFrom : undefined;
  const dateTo = typeof body.dateTo === "string" ? body.dateTo : undefined;
  const sortBy = typeof body.sortBy === "string" ? body.sortBy : "name";
  const sortDir = body.sortDir === "desc" ? -1 : 1;
  const statusFilter = typeof body.statusFilter === "string" ? body.statusFilter : "all";
  const modeFilter = typeof body.modeFilter === "string" ? body.modeFilter : "all";
  const sourceFilter = typeof body.sourceFilter === "string" ? body.sourceFilter : "all";
  const planFilter = typeof body.planFilter === "string" ? body.planFilter : "all";
  const memberId = typeof body.memberId === "string" ? body.memberId : "";
  const transactionTypeFilter = typeof body.transactionTypeFilter === "string" ? body.transactionTypeFilter : "all";
  const attendanceStatusFilter = typeof body.attendanceStatusFilter === "string" ? body.attendanceStatusFilter : "all";
  const attendanceSourceFilter = typeof body.attendanceSourceFilter === "string" ? body.attendanceSourceFilter : "all";
  const leadSourceFilter = typeof body.leadSourceFilter === "string" ? body.leadSourceFilter : "all";
  const recordView = typeof body.recordView === "string" ? body.recordView : "current";
  const localData = body.localData && typeof body.localData === "object"
    ? body.localData as BusinessLocalExportSnapshot
    : undefined;
  let data: Awaited<ReturnType<typeof loadBusinessDataForExport>>;
  try {
    data = await loadBusinessDataForExport(businessId, localData);
  } catch (error) {
    console.error("Business report data load failed", error);
    if (!localData) return noStoreJson({ error: "Could not load report data." }, { status: 500 });
    data = {
      businessName: localData.businessName || "Business",
      timezone: localData.timezone || "Asia/Kolkata",
      members: (localData.members ?? []).filter((row) => row.business_id === businessId),
      memberships: (localData.memberships ?? []).filter((row) => row.business_id === businessId),
      payments: (localData.payments ?? []).filter((row) => row.business_id === businessId),
      leads: (localData.leads ?? []).filter((row) => row.business_id === businessId),
    };
  }

  const consolidatedReportKeys: ConsolidatedBusinessReportKey[] = [
    "members_combined",
    "renewals_combined",
    "payments_combined",
    "attendance_combined",
    "leads_combined",
  ];
  if (consolidatedReportKeys.includes(reportKey as ConsolidatedBusinessReportKey)) {
    const result = await queryConsolidatedBusinessReport({
      businessId,
      reportKey,
      dateFrom,
      dateTo,
      statusFilter,
      modeFilter,
      sourceFilter,
      search,
      sortBy,
      sortDir: sortDir === -1 ? "desc" : "asc",
      planFilter,
      memberId,
      transactionTypeFilter,
      attendanceStatusFilter,
      attendanceSourceFilter,
      leadSourceFilter,
      recordView,
    }, data, { page, pageSize });
    return noStoreJson(result);
  }

  let columns: string[] = [];
  let rows: Array<Record<string, unknown>> = [];

  if (["member_directory", "member_details", "member_summary", "membership_status"].includes(reportKey)) {
    columns = ["Member ID", "Name", "Phone", "Email", "Status", "Plan", "Joining Date", "Expiry Date", "Pending Balance"];
    rows = data.members
      .filter((m) => inRange(m.join_date, dateFrom, dateTo))
      .map((m) => ({
        "Member ID": m.member_code,
        Name: m.full_name,
        Phone: m.phone,
        Email: m.email || "",
        Status: m.status,
        Plan: m.current_membership?.plan_name || "",
        "Joining Date": m.join_date,
        "Expiry Date": m.current_membership?.end_date || "",
        "Pending Balance": m.current_membership?.balance_amount || 0,
      }));
  } else if (["membership_history", "renewal_history"].includes(reportKey)) {
    columns = ["Member", "Plan", "Action", "Start Date", "Expiry Date", "Final Amount", "Paid Amount", "Balance", "Status", "Source"];
    rows = data.memberships
      .filter((m) => inRange(m.start_date, dateFrom, dateTo))
      .map((m) => ({
        Member: data.members.find((member) => member.id === m.member_id)?.full_name || "",
        Plan: m.plan_name,
        Action: m.action_type || "initial",
        "Start Date": m.start_date,
        "Expiry Date": m.end_date,
        "Final Amount": m.final_amount,
        "Paid Amount": m.paid_amount,
        Balance: m.balance_amount,
        Status: m.status,
        Source: m.data_source === "import" ? "Imported Historical" : "MemSubs",
      }));
  } else if (["renewal_report", "upcoming_renewals", "expired_members", "grace_period_members"].includes(reportKey)) {
    const wanted = reportKey === "expired_members" ? "expired" : reportKey === "grace_period_members" ? "grace_period" : "expiring_soon";
    columns = ["Member", "Phone", "Plan", "Expiry Date", "Status", "Pending Balance"];
    rows = data.members
      .filter((m) => m.status === wanted && inRange(m.current_membership?.end_date, dateFrom, dateTo))
      .map((m) => ({
        Member: m.full_name,
        Phone: m.phone,
        Plan: m.current_membership?.plan_name || "",
        "Expiry Date": m.current_membership?.end_date || "",
        Status: m.status,
        "Pending Balance": m.current_membership?.balance_amount || 0,
      }));
  } else if (["payment_history", "payment_ledger", "member_payments", "collection_details", "collection_report", "partial_advance_payments"].includes(reportKey)) {
    columns = ["Date", "Member", "Plan", "Amount", "Payment Method", "Reference", "Status", "Origin"];
    rows = data.payments
      .filter((p) => inRange(p.paid_at, dateFrom, dateTo))
      .filter((p) => modeFilter === "all" || p.payment_mode === modeFilter)
      .filter((p) => sourceFilter === "all" || (p.data_source || "manual") === sourceFilter)
      .map((p) => ({
        Date: p.paid_at?.slice(0, 10),
        Member: p.member_name || "",
        Plan: p.plan_name || "",
        Amount: p.amount,
        "Payment Method": p.payment_mode,
        Reference: p.transaction_ref || "",
        Status: p.status,
        Origin: p.data_source === "import" ? "Imported Historical" : "MemSubs Live",
      }));
    if (reportKey === "partial_advance_payments") rows = rows.filter((row) => Number(row.Amount) > 0);
  } else if (reportKey === "pending_balances") {
    columns = ["Member", "Phone", "Plan", "Final Fee", "Paid Amount", "Pending Balance", "Expiry Date", "Status"];
    rows = data.members
      .filter((m) => Number(m.current_membership?.balance_amount || 0) > 0)
      .map((m) => ({
        Member: m.full_name,
        Phone: m.phone,
        Plan: m.current_membership?.plan_name || "",
        "Final Fee": m.current_membership?.final_amount || 0,
        "Paid Amount": m.current_membership?.paid_amount || 0,
        "Pending Balance": m.current_membership?.balance_amount || 0,
        "Expiry Date": m.current_membership?.end_date || "",
        Status: m.status,
      }));
  } else if (["leads_directory", "lead_report", "lead_status", "followup_history", "conversion_details"].includes(reportKey)) {
    columns = ["Name", "Phone", "Source", "Status", "Created Date", "Follow-up Date", "Interested In"];
    rows = data.leads
      .filter((l) => inRange(l.created_at, dateFrom, dateTo))
      .filter((l) => reportKey !== "conversion_details" || l.status === "converted")
      .filter((l) => reportKey !== "followup_history" || Boolean(l.next_followup_date))
      .map((l) => ({
        Name: l.full_name,
        Phone: l.phone,
        Source: l.source,
        Status: l.status,
        "Created Date": l.created_at?.slice(0, 10),
        "Follow-up Date": l.next_followup_date?.slice(0, 10) || "",
        "Interested In": l.interested_service || "",
      }));
  } else if (["daily_attendance", "member_attendance", "attendance_sources", "attendance_report"].includes(reportKey)) {
    const attendance = await listBusinessAttendance({
      businessId,
      timezone: data.timezone,
      from: dateFrom || null,
      to: dateTo || null,
    });
    columns = ["Date", "Member", "Status", "Source", "Check-In Time", "Check-Out Time", "Recorded By"];
    rows = attendance.records
      .filter((r) => reportKey !== "attendance_sources" || Boolean(r.source))
      .map((r) => ({
        Date: r.attendance_date,
        Member: r.member_name || "",
        Status: r.status,
        Source: r.source === "qr" ? "QR" : "Manual",
        "Check-In Time": r.check_in_time || "",
        "Check-Out Time": r.check_out_time || "",
        "Recorded By": r.recorded_by_name || "",
      }));
  } else if (["monthly_member_growth", "monthly_collection_details", "renewal_trends", "business_performance"].includes(reportKey)) {
    columns = ["Month", "Metric", "Value"];
    const monthly = new Map<string, number>();
    if (reportKey === "monthly_member_growth") {
      for (const member of data.members) {
        const month = member.join_date?.slice(0, 7);
        if (month) monthly.set(month, (monthly.get(month) || 0) + 1);
      }
    } else if (reportKey === "monthly_collection_details") {
      for (const payment of data.payments) {
        const month = payment.paid_at?.slice(0, 7);
        if (month) monthly.set(month, (monthly.get(month) || 0) + payment.amount);
      }
    } else if (reportKey === "renewal_trends") {
      for (const member of data.members) {
        const month = member.current_membership?.end_date?.slice(0, 7);
        if (month) monthly.set(month, (monthly.get(month) || 0) + 1);
      }
    } else {
      for (const member of data.members) {
        const month = member.join_date?.slice(0, 7);
        if (month) monthly.set(month, (monthly.get(month) || 0) + 1);
      }
    }
    rows = [...monthly.entries()]
      .filter(([month]) => (!dateFrom || month >= dateFrom.slice(0, 7)) && (!dateTo || month <= dateTo.slice(0, 7)))
      .map(([month, value]) => ({ Month: month, Metric: reportKey.replace(/_/g, " "), Value: value }));
  }

  if (search) {
    rows = rows.filter((row) => Object.values(row).some((value) => csvSafe(value).includes(search)));
  }
  if (statusFilter !== "all" && ["renewal_report", "upcoming_renewals", "expired_members", "grace_period_members"].includes(reportKey)) {
    rows = rows.filter((row) => csvSafe(row.Status) === statusFilter);
  }
  if (sourceFilter !== "all" && ["daily_attendance", "member_attendance", "attendance_sources", "attendance_report"].includes(reportKey)) {
    rows = rows.filter((row) => csvSafe(row.Source) === (sourceFilter === "qr" ? "qr" : "manual"));
  }
  rows.sort((a, b) => csvSafe(a[sortBy] ?? a.Name ?? a.Member ?? a.Date).localeCompare(csvSafe(b[sortBy] ?? b.Name ?? b.Member ?? b.Date)) * sortDir);
  const total = rows.length;
  const paged = rows.slice((page - 1) * pageSize, page * pageSize);
  return noStoreJson({ columns, rows: paged, total, page, pageSize, reportKey });
}
