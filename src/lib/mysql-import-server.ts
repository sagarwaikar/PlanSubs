import "server-only";

import crypto from "node:crypto";
import type { Prisma } from "@prisma/client";
import { getPrismaClient } from "@/lib/db";
import { DEFAULT_BUSINESS_TIMEZONE } from "@/lib/attendance-utils";
import type {
  ExistingLeadSummary,
  ExistingMemberSummary,
  ExistingPaymentSummary,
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

function parseDateOnly(dateStr: string): Date {
  return new Date(`${dateStr}T00:00:00.000Z`);
}

function digitsOnly(phone: string): string {
  return phone.replace(/\D/g, "").slice(0, 24);
}

function serializeMysqlImportJob(row: {
  id: string;
  businessId: string;
  importType: string;
  fileName: string;
  fileSizeBytes: number;
  status: string;
  duplicateMode: string;
  idempotencyKey: string;
  totalRows: number;
  validRows: number;
  importedRows: number;
  updatedRows: number;
  skippedRows: number;
  failedRows: number;
  columnMapping: unknown;
  errorReport: unknown;
  importedByUserId: string | null;
  importedByName: string;
  createdAt: Date;
  completedAt: Date | null;
}): ImportJobRecord {
  return {
    id: row.id,
    business_id: row.businessId,
    import_type: row.importType as ImportType,
    file_name: row.fileName,
    file_size_bytes: row.fileSizeBytes,
    status: row.status as ImportJobRecord["status"],
    duplicate_mode: row.duplicateMode as ImportDuplicateMode,
    idempotency_key: row.idempotencyKey,
    total_rows: row.totalRows,
    valid_rows: row.validRows,
    imported_rows: row.importedRows,
    updated_rows: row.updatedRows,
    skipped_rows: row.skippedRows,
    failed_rows: row.failedRows,
    column_mapping:
      row.columnMapping && typeof row.columnMapping === "object" && !Array.isArray(row.columnMapping)
        ? (row.columnMapping as Record<string, string>)
        : {},
    error_report: Array.isArray(row.errorReport) ? (row.errorReport as ImportErrorEntry[]) : [],
    imported_by_user_id: row.importedByUserId,
    imported_by_name: row.importedByName,
    created_at: row.createdAt.toISOString(),
    completed_at: row.completedAt ? row.completedAt.toISOString() : undefined,
  };
}

export async function mysqlGetLatestSavedMapping(
  businessId: string,
  importType: ImportType
): Promise<Record<string, string> | null> {
  const prisma = getPrismaClient();
  if (!prisma) return null;
  const row = await prisma.importJob.findFirst({
    where: { businessId, importType },
    orderBy: { createdAt: "desc" },
    select: { columnMapping: true },
  });
  if (row?.columnMapping && typeof row.columnMapping === "object" && !Array.isArray(row.columnMapping)) {
    return row.columnMapping as Record<string, string>;
  }
  return null;
}

export async function mysqlListBusinessImportJobs(
  businessId: string,
  importType?: ImportType
): Promise<ImportJobRecord[]> {
  const prisma = getPrismaClient();
  if (!prisma) return [];
  const rows = await prisma.importJob.findMany({
    where: { businessId, ...(importType ? { importType } : {}) },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return rows.map(serializeMysqlImportJob);
}

export async function mysqlGetBusinessImportJob(
  businessId: string,
  jobId: string
): Promise<ImportJobRecord | null> {
  const prisma = getPrismaClient();
  if (!prisma) return null;
  const row = await prisma.importJob.findFirst({
    where: { id: jobId, businessId },
  });
  return row ? serializeMysqlImportJob(row) : null;
}

export async function mysqlFindImportJobByIdempotency(
  businessId: string,
  idempotencyKey: string
): Promise<ImportJobRecord | null> {
  const prisma = getPrismaClient();
  if (!prisma) return null;
  const row = await prisma.importJob.findFirst({
    where: { businessId, idempotencyKey },
  });
  return row ? serializeMysqlImportJob(row) : null;
}

export async function mysqlLoadImportValidationContext(businessId: string): Promise<{
  usingSupabase: boolean;
  timezone: string;
  plans: MembershipPlan[];
  existingMembers: ExistingMemberSummary[];
  existingLeads: ExistingLeadSummary[];
  existingPayments: ExistingPaymentSummary[];
  existingMemberCodes: Set<string>;
}> {
  const prisma = getPrismaClient();
  if (!prisma) {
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

  const [biz, planRows, memberRows, membershipRows, leadRows, paymentRows] = await Promise.all([
    prisma.business.findUnique({ where: { id: businessId }, select: { timezone: true } }),
    prisma.membershipPlan.findMany({ where: { businessId, isActive: true } }),
    prisma.member.findMany({
      where: { businessId },
      select: { id: true, memberCode: true, fullName: true, phone: true },
      take: 10000,
    }),
    prisma.membership.findMany({
      where: { businessId },
      select: { id: true, memberId: true, planId: true },
      orderBy: { createdAt: "desc" },
      take: 20000,
    }),
    prisma.lead.findMany({
      where: { businessId },
      select: { id: true, fullName: true, phone: true, status: true },
      take: 10000,
    }),
    prisma.memberPayment.findMany({
      where: { businessId },
      select: { id: true, memberId: true, amount: true, paidAt: true, transactionRef: true },
      take: 20000,
    }),
  ]);

  const plans: MembershipPlan[] = planRows.map((p) => ({
    id: p.id,
    business_id: businessId,
    name: p.name,
    duration_days: Number(p.durationDays || 0),
    price: Number(p.price || 0),
    grace_period_days: Number(p.gracePeriodDays || 0),
    description: p.description || undefined,
    is_active: p.isActive,
    created_at: p.createdAt.toISOString(),
  }));
  const planNameMap = new Map(plans.map((p) => [p.id, p.name]));

  const mshipCounts = new Map<string, number>();
  const latestMsByMember = new Map<string, { id: string; planName: string }>();
  for (const ms of membershipRows) {
    mshipCounts.set(ms.memberId, (mshipCounts.get(ms.memberId) || 0) + 1);
    if (!latestMsByMember.has(ms.memberId)) {
      latestMsByMember.set(ms.memberId, {
        id: ms.id,
        planName: planNameMap.get(ms.planId) || "Membership",
      });
    }
  }

  const existingMembers: ExistingMemberSummary[] = memberRows.map((m) => ({
    id: m.id,
    member_code: m.memberCode,
    full_name: m.fullName,
    phone: m.phone,
    membership_count: mshipCounts.get(m.id) || 0,
    current_membership_id: latestMsByMember.get(m.id)?.id,
    current_plan_name: latestMsByMember.get(m.id)?.planName,
  }));

  const existingLeads: ExistingLeadSummary[] = leadRows.map((l) => ({
    id: l.id,
    full_name: l.fullName,
    phone: l.phone,
    status: (l.status as ExistingLeadSummary["status"]) || "new",
  }));

  const existingPayments: ExistingPaymentSummary[] = paymentRows.map((p) => ({
    id: p.id,
    member_id: p.memberId,
    amount: Number(p.amount || 0),
    paid_date: p.paidAt.toISOString().slice(0, 10),
    transaction_ref: p.transactionRef || undefined,
  }));

  return {
    usingSupabase: true,
    timezone: biz?.timezone || DEFAULT_BUSINESS_TIMEZONE,
    plans,
    existingMembers,
    existingLeads,
    existingPayments,
    existingMemberCodes: new Set(existingMembers.map((m) => m.member_code.toLowerCase())),
  };
}

export async function mysqlCreateProcessingImportJob(params: {
  id: string;
  businessId: string;
  importType: ImportType;
  fileName: string;
  fileSizeBytes: number;
  duplicateMode: ImportDuplicateMode;
  idempotencyKey: string;
  totalRows: number;
  validRows: number;
  columnMapping: Record<string, string>;
  actorUserId?: string | null;
  actorName: string;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return;
  await prisma.importJob.create({
    data: {
      id: params.id,
      businessId: params.businessId,
      importType: params.importType,
      fileName: params.fileName,
      fileSizeBytes: params.fileSizeBytes,
      status: "processing",
      duplicateMode: params.duplicateMode,
      idempotencyKey: params.idempotencyKey,
      totalRows: params.totalRows,
      validRows: params.validRows,
      columnMapping: params.columnMapping as Prisma.InputJsonValue,
      importedByUserId: params.actorUserId || null,
      importedByName: params.actorName,
    },
  });
}

export async function mysqlInsertImportedMemberChunk(params: {
  businessId: string;
  members: Member[];
  memberships: Membership[];
}): Promise<{ memberOk: boolean; membershipOk: boolean }> {
  const prisma = getPrismaClient();
  if (!prisma) return { memberOk: false, membershipOk: false };

  try {
    await prisma.member.createMany({
      data: params.members.map((m) => ({
        id: m.id,
        businessId: params.businessId,
        memberCode: m.member_code,
        fullName: m.full_name,
        phone: m.phone,
        phoneDigits: digitsOnly(m.phone),
        email: m.email || null,
        gender: m.gender || null,
        dateOfBirth: m.date_of_birth ? parseDateOnly(m.date_of_birth) : null,
        bloodGroup: m.blood_group || null,
        address: m.address || null,
        city: m.city || null,
        emergencyContactName: m.emergency_contact_name || null,
        emergencyContactPhone: m.emergency_contact_phone || null,
        joinDate: parseDateOnly(m.join_date),
        status: m.status === "upcoming" ? "active" : m.status,
        lifecycleStatus: "active",
        notes: m.notes || null,
        importJobId: m.import_job_id || null,
      })),
    });
  } catch (err) {
    console.error("MySQL import member batch insert error:", err);
    return { memberOk: false, membershipOk: false };
  }

  if (params.memberships.length > 0) {
    try {
      await prisma.membership.createMany({
        data: params.memberships.map((ms) => ({
          id: ms.id,
          businessId: params.businessId,
          memberId: ms.member_id,
          planId: ms.plan_id,
          startDate: parseDateOnly(ms.start_date),
          endDate: parseDateOnly(ms.end_date),
          graceUntilDate: parseDateOnly(ms.grace_until_date),
          planFee: ms.plan_fee,
          discount: ms.discount,
          finalAmount: ms.final_amount,
          paidAmount: ms.paid_amount,
          balanceAmount: ms.balance_amount,
          status: ms.status,
          actionType: "initial",
          dataSource: "import",
          importJobId: ms.import_job_id || null,
          notes: ms.notes || null,
        })),
      });
    } catch (err) {
      console.error("MySQL import membership batch insert error:", err);
      return { memberOk: true, membershipOk: false };
    }
  }

  return { memberOk: true, membershipOk: true };
}

export async function mysqlUpdateImportedMemberProfile(params: {
  businessId: string;
  memberId: string;
  dateStamp: string;
  candidate: {
    email?: string;
    date_of_birth?: string;
    gender?: Member["gender"];
    blood_group?: Member["blood_group"];
    address?: string;
    city?: string;
    emergency_contact_name?: string;
    emergency_contact_phone?: string;
    notes?: string;
  };
}): Promise<Partial<Member>> {
  const prisma = getPrismaClient();
  if (!prisma) return {};

  const current = await prisma.member.findFirst({
    where: { id: params.memberId, businessId: params.businessId },
    select: {
      email: true,
      dateOfBirth: true,
      gender: true,
      bloodGroup: true,
      address: true,
      city: true,
      emergencyContactName: true,
      emergencyContactPhone: true,
      notes: true,
    },
  });
  if (!current) return {};

  const p = params.candidate;
  const profileUpdates: Partial<Member> = {};
  const data: Prisma.MemberUpdateInput = {};

  if (!current.email && p.email) {
    profileUpdates.email = p.email;
    data.email = p.email;
  }
  if (!current.dateOfBirth && p.date_of_birth) {
    profileUpdates.date_of_birth = p.date_of_birth;
    data.dateOfBirth = parseDateOnly(p.date_of_birth);
  }
  if (!current.gender && p.gender) {
    profileUpdates.gender = p.gender;
    data.gender = p.gender;
  }
  if (!current.bloodGroup && p.blood_group) {
    profileUpdates.blood_group = p.blood_group;
    data.bloodGroup = p.blood_group;
  }
  if (!current.address && p.address) {
    profileUpdates.address = p.address;
    data.address = p.address;
  }
  if (!current.city && p.city) {
    profileUpdates.city = p.city;
    data.city = p.city;
  }
  if (!current.emergencyContactName && p.emergency_contact_name) {
    profileUpdates.emergency_contact_name = p.emergency_contact_name;
    data.emergencyContactName = p.emergency_contact_name;
  }
  if (!current.emergencyContactPhone && p.emergency_contact_phone) {
    profileUpdates.emergency_contact_phone = p.emergency_contact_phone;
    data.emergencyContactPhone = p.emergency_contact_phone;
  }
  if (p.notes) {
    const appended = `[Imported ${params.dateStamp}] ${p.notes}`;
    const merged = current.notes ? `${current.notes}\n${appended}` : appended;
    profileUpdates.notes = merged;
    data.notes = merged;
  }

  if (Object.keys(data).length > 0) {
    await prisma.member.update({ where: { id: params.memberId }, data });
  }
  return profileUpdates;
}

export async function mysqlInsertImportedPaymentChunk(params: {
  businessId: string;
  payments: MemberPayment[];
}): Promise<boolean> {
  const prisma = getPrismaClient();
  if (!prisma) return false;
  try {
    await prisma.memberPayment.createMany({
      data: params.payments.map((p) => ({
        id: p.id,
        businessId: params.businessId,
        membershipId: p.membership_id,
        memberId: p.member_id,
        amount: p.amount,
        paymentMode: p.payment_mode,
        transactionRef: p.transaction_ref || null,
        status: p.status,
        dataSource: "import",
        importJobId: p.import_job_id || null,
        notes: p.notes || null,
        paidAt: new Date(p.paid_at),
      })),
    });
    return true;
  } catch (err) {
    console.error("MySQL import payment batch insert error:", err);
    return false;
  }
}

export async function mysqlInsertImportedLeadChunk(params: {
  businessId: string;
  leads: Lead[];
}): Promise<boolean> {
  const prisma = getPrismaClient();
  if (!prisma) return false;
  try {
    await prisma.lead.createMany({
      data: params.leads.map((l) => ({
        id: l.id,
        businessId: params.businessId,
        fullName: l.full_name,
        phone: l.phone,
        phoneDigits: digitsOnly(l.phone),
        email: l.email || null,
        source: l.source,
        status: l.status,
        interestedPlanId: l.interested_plan_id || null,
        interestedService: l.interested_service || null,
        latestEnquiryAt: l.latest_enquiry_at ? new Date(l.latest_enquiry_at) : null,
        nextFollowupDate: l.next_followup_date ? parseDateOnly(l.next_followup_date) : null,
        notes: l.notes || null,
        importJobId: l.import_job_id || null,
        createdAt: new Date(l.created_at),
      })),
    });
    return true;
  } catch (err) {
    console.error("MySQL import lead batch insert error:", err);
    return false;
  }
}

export async function mysqlUpdateImportedLeadProfile(params: {
  businessId: string;
  leadId: string;
  dateStamp: string;
  candidate: {
    email?: string;
    interested_service?: string;
    interested_plan_id?: string;
    next_followup_date?: string;
    notes?: string;
  };
}): Promise<Partial<Lead>> {
  const prisma = getPrismaClient();
  if (!prisma) return {};

  const current = await prisma.lead.findFirst({
    where: { id: params.leadId, businessId: params.businessId },
    select: {
      email: true,
      interestedService: true,
      interestedPlanId: true,
      nextFollowupDate: true,
      notes: true,
    },
  });
  if (!current) return {};

  const p = params.candidate;
  const leadUpdates: Partial<Lead> = {};
  const data: Prisma.LeadUpdateInput = {};

  if (!current.email && p.email) {
    leadUpdates.email = p.email;
    data.email = p.email;
  }
  if (!current.interestedService && p.interested_service) {
    leadUpdates.interested_service = p.interested_service;
    data.interestedService = p.interested_service;
  }
  if (!current.interestedPlanId && p.interested_plan_id) {
    leadUpdates.interested_plan_id = p.interested_plan_id;
    data.interestedPlan = { connect: { id: p.interested_plan_id } };
  }
  if (!current.nextFollowupDate && p.next_followup_date) {
    leadUpdates.next_followup_date = p.next_followup_date;
    data.nextFollowupDate = parseDateOnly(p.next_followup_date);
  }
  if (p.notes) {
    const appended = `[Imported ${params.dateStamp}] ${p.notes}`;
    const merged = current.notes ? `${current.notes}\n${appended}` : appended;
    leadUpdates.notes = merged;
    data.notes = merged;
  }

  if (Object.keys(data).length > 0) {
    await prisma.lead.update({ where: { id: params.leadId }, data });
  }
  return leadUpdates;
}

export async function mysqlFinalizeImportJob(params: {
  job: ImportJobRecord;
  actorName: string;
}) {
  const prisma = getPrismaClient();
  if (!prisma) return;

  const { job } = params;
  await prisma.$transaction([
    prisma.importJob.update({
      where: { id: job.id },
      data: {
        status: job.status,
        importedRows: job.imported_rows,
        updatedRows: job.updated_rows,
        skippedRows: job.skipped_rows,
        failedRows: job.failed_rows,
        errorReport: job.error_report as unknown as Prisma.InputJsonValue,
        completedAt: job.completed_at ? new Date(job.completed_at) : new Date(),
      },
    }),
    prisma.activityLog.create({
      data: {
        id: crypto.randomUUID(),
        businessId: job.business_id,
        userName: params.actorName,
        entityType: "import",
        entityId: job.id,
        action:
          job.import_type === "members"
            ? "Members Imported"
            : job.import_type === "member_payments"
              ? "Historical Payments Imported"
              : "Leads Imported",
        description: `File "${job.file_name}": ${job.imported_rows} imported, ${job.updated_rows} updated, ${job.skipped_rows} skipped, ${job.failed_rows} failed.`,
      },
    }),
  ]);
}
