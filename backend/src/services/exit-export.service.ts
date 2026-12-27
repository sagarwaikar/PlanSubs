import crypto from "crypto";
import type {
  BusinessClosureRequestRecord,
  ClosureRequestStatus,
} from "@shared/types/closure";
import { env } from "../config/env";
import { getPrismaClient } from "../config/prisma";
import { listAdminBusinesses } from "./admin.service";
import {
  listBusinessLeads,
  listBusinessMembers,
  listBusinessPlans,
} from "./business.service";
import { listBusinessPayments } from "./payments-receipts.service";

const devClosureRequests: BusinessClosureRequestRecord[] = [];

function csvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  // Prevent CSV formula injection (=, +, -, @)
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function toCsv(headers: string[], rows: Array<Array<unknown>>): string {
  const lines = [headers.map(csvCell).join(",")];
  for (const row of rows) {
    lines.push(row.map(csvCell).join(","));
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export async function generateTenantExport(
  businessId: string,
  moduleName: "members" | "leads" | "plans" | "payments" | "full_bundle"
): Promise<{ contentType: string; fileName: string; body: string }> {
  const stamp = new Date().toISOString().slice(0, 10);

  if (moduleName === "members") {
    const members = await listBusinessMembers(businessId);
    const body = toCsv(
      ["Member Code", "Full Name", "Phone", "Email", "DOB", "Join Date", "Status", "Plan", "Expiry Date", "Final Fee", "Paid", "Balance"],
      members.map((m) => [
        m.memberCode,
        m.fullName,
        m.phone,
        m.email || "",
        m.dateOfBirth || "",
        m.joinDate,
        m.status,
        m.planName || "",
        m.endDate || "",
        m.finalAmount,
        m.paidAmount,
        m.balanceAmount,
      ])
    );
    return {
      contentType: "text/csv; charset=utf-8",
      fileName: `memsubs-members-${stamp}.csv`,
      body,
    };
  }

  if (moduleName === "leads") {
    const leads = await listBusinessLeads(businessId);
    const body = toCsv(
      ["Full Name", "Phone", "Email", "Source", "Status", "Next Follow-up", "Converted Member ID", "Notes", "Created At"],
      leads.map((l) => [
        l.fullName,
        l.phone,
        l.email || "",
        l.source,
        l.status,
        l.nextFollowupDate || "",
        l.convertedMemberId || "",
        l.notes || "",
        l.createdAt.slice(0, 10),
      ])
    );
    return {
      contentType: "text/csv; charset=utf-8",
      fileName: `memsubs-leads-${stamp}.csv`,
      body,
    };
  }

  if (moduleName === "plans") {
    const plans = await listBusinessPlans(businessId);
    const body = toCsv(
      ["Plan Name", "Duration Days", "Price (INR)", "Grace Days", "Active Members", "Description"],
      plans.map((p) => [
        p.name,
        p.durationDays,
        p.price,
        p.gracePeriodDays,
        p.activeMemberCount,
        p.description || "",
      ])
    );
    return {
      contentType: "text/csv; charset=utf-8",
      fileName: `memsubs-plans-${stamp}.csv`,
      body,
    };
  }

  if (moduleName === "payments") {
    const payments = await listBusinessPayments(businessId);
    const body = toCsv(
      ["Payment Date", "Member", "Plan", "Amount (INR)", "Mode", "Reference", "Status", "Receipt Number", "Notes"],
      payments.map((p) => [
        p.paidAt.slice(0, 10),
        p.memberName,
        p.planName,
        p.amount,
        p.paymentMode,
        p.transactionRef || "",
        p.status,
        p.receiptNumber || "",
        p.notes || "",
      ])
    );
    return {
      contentType: "text/csv; charset=utf-8",
      fileName: `memsubs-payments-${stamp}.csv`,
      body,
    };
  }

  // Full relational JSON export bundle scoped strictly to `businessId`
  const [members, plans, leads, payments] = await Promise.all([
    listBusinessMembers(businessId),
    listBusinessPlans(businessId),
    listBusinessLeads(businessId),
    listBusinessPayments(businessId),
  ]);

  const bundle = {
    exportedAt: new Date().toISOString(),
    businessId,
    counts: {
      members: members.length,
      plans: plans.length,
      leads: leads.length,
      payments: payments.length,
    },
    plans,
    members,
    leads,
    payments,
  };

  return {
    contentType: "application/json; charset=utf-8",
    fileName: `memsubs-full-export-${stamp}.json`,
    body: JSON.stringify(bundle, null, 2),
  };
}

// ============================================================================
// BUSINESS ACCOUNT CLOSURE WORKFLOW (NON-DESTRUCTIVE BY DEFAULT)
// ============================================================================

export async function listBusinessClosureRequests(
  businessId: string
): Promise<BusinessClosureRequestRecord[]> {
  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const rows = await prisma.businessClosureRequest.findMany({
      where: { businessId },
      orderBy: { createdAt: "desc" },
      include: { business: { select: { name: true } } },
    });
    return rows.map((r) => ({
      id: r.id,
      businessId: r.businessId,
      businessName: r.business.name,
      status: r.status as ClosureRequestStatus,
      reason: r.reason,
      requestedByName: r.requestedByName,
      exportWindowEndsAt: r.exportWindowEndsAt ? r.exportWindowEndsAt.toISOString() : null,
      scheduledDeletionAt: r.scheduledDeletionAt ? r.scheduledDeletionAt.toISOString() : null,
      reviewedByName: r.reviewedByName,
      reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
      reviewNotes: r.reviewNotes,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  return devClosureRequests.filter((r) => r.businessId === businessId);
}

export async function createBusinessClosureRequest(params: {
  businessId: string;
  businessName: string;
  reason: string;
  actorUserId: string;
  actorName: string;
}): Promise<BusinessClosureRequestRecord> {
  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const created = await prisma.businessClosureRequest.create({
      data: {
        businessId: params.businessId,
        status: "requested",
        reason: params.reason,
        requestedByUserId: params.actorUserId,
        requestedByName: params.actorName,
      },
    });
    return {
      id: created.id,
      businessId: created.businessId,
      businessName: params.businessName,
      status: created.status as ClosureRequestStatus,
      reason: created.reason,
      requestedByName: created.requestedByName,
      exportWindowEndsAt: null,
      scheduledDeletionAt: null,
      reviewedByName: null,
      reviewedAt: null,
      reviewNotes: null,
      createdAt: created.createdAt.toISOString(),
    };
  }

  const rec: BusinessClosureRequestRecord = {
    id: `cls-${crypto.randomBytes(4).toString("hex")}`,
    businessId: params.businessId,
    businessName: params.businessName,
    status: "requested",
    reason: params.reason,
    requestedByName: params.actorName,
    exportWindowEndsAt: null,
    scheduledDeletionAt: null,
    reviewedByName: null,
    reviewedAt: null,
    reviewNotes: null,
    createdAt: new Date().toISOString(),
  };
  devClosureRequests.unshift(rec);
  return rec;
}

export async function listAllAdminClosureRequests(): Promise<BusinessClosureRequestRecord[]> {
  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const rows = await prisma.businessClosureRequest.findMany({
      orderBy: { createdAt: "desc" },
      include: { business: { select: { name: true } } },
    });
    return rows.map((r) => ({
      id: r.id,
      businessId: r.businessId,
      businessName: r.business.name,
      status: r.status as ClosureRequestStatus,
      reason: r.reason,
      requestedByName: r.requestedByName,
      exportWindowEndsAt: r.exportWindowEndsAt ? r.exportWindowEndsAt.toISOString() : null,
      scheduledDeletionAt: r.scheduledDeletionAt ? r.scheduledDeletionAt.toISOString() : null,
      reviewedByName: r.reviewedByName,
      reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
      reviewNotes: r.reviewNotes,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  const businesses = await listAdminBusinesses({});
  return devClosureRequests.map((r) => ({
    ...r,
    businessName: businesses.find((b) => b.id === r.businessId)?.name || r.businessName,
  }));
}

export async function decideClosureRequest(params: {
  requestId: string;
  decision: "approve" | "reject" | "cancel";
  exportWindowDays?: number;
  scheduledDeletionDays?: number;
  reviewNotes?: string;
  actorUserId: string;
  actorName: string;
}): Promise<BusinessClosureRequestRecord | null> {
  const now = new Date();
  const exportDays = Math.max(1, params.exportWindowDays ?? 14);
  const deleteDays = Math.max(exportDays + 1, params.scheduledDeletionDays ?? 30);

  const nextStatus: ClosureRequestStatus =
    params.decision === "approve"
      ? "export_window"
      : params.decision === "reject"
        ? "rejected"
        : "cancelled";

  const exportWindowEndsAt =
    params.decision === "approve"
      ? new Date(now.getTime() + exportDays * 86_400_000)
      : null;
  const scheduledDeletionAt =
    params.decision === "approve"
      ? new Date(now.getTime() + deleteDays * 86_400_000)
      : null;

  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const existing = await prisma.businessClosureRequest.findUnique({
      where: { id: params.requestId },
      include: { business: { select: { name: true } } },
    });
    if (!existing) return null;

    const updated = await prisma.businessClosureRequest.update({
      where: { id: params.requestId },
      data: {
        status: nextStatus,
        exportWindowEndsAt,
        scheduledDeletionAt,
        reviewedByUserId: params.actorUserId,
        reviewedByName: params.actorName,
        reviewedAt: now,
        reviewNotes: params.reviewNotes || null,
      },
    });
    return {
      id: updated.id,
      businessId: updated.businessId,
      businessName: existing.business.name,
      status: updated.status as ClosureRequestStatus,
      reason: updated.reason,
      requestedByName: updated.requestedByName,
      exportWindowEndsAt: updated.exportWindowEndsAt
        ? updated.exportWindowEndsAt.toISOString()
        : null,
      scheduledDeletionAt: updated.scheduledDeletionAt
        ? updated.scheduledDeletionAt.toISOString()
        : null,
      reviewedByName: updated.reviewedByName,
      reviewedAt: updated.reviewedAt ? updated.reviewedAt.toISOString() : null,
      reviewNotes: updated.reviewNotes,
      createdAt: updated.createdAt.toISOString(),
    };
  }

  const idx = devClosureRequests.findIndex((r) => r.id === params.requestId);
  if (idx === -1) return null;
  devClosureRequests[idx] = {
    ...devClosureRequests[idx],
    status: nextStatus,
    exportWindowEndsAt: exportWindowEndsAt ? exportWindowEndsAt.toISOString() : null,
    scheduledDeletionAt: scheduledDeletionAt ? scheduledDeletionAt.toISOString() : null,
    reviewedByName: params.actorName,
    reviewedAt: now.toISOString(),
    reviewNotes: params.reviewNotes || null,
  };
  return devClosureRequests[idx];
}
