/**
 * Non-destructive, idempotent PostgreSQL (Supabase) JSON -> MySQL (Prisma) Data Migration Tool.
 *
 * Usage:
 *   npx tsx scripts/migrate-supabase-to-mysql.ts --source ./supabase-export --dry-run
 *   npx tsx scripts/migrate-supabase-to-mysql.ts --source ./supabase-export --apply
 *   npx tsx scripts/migrate-supabase-to-mysql.ts --source ./supabase-export --verify
 *
 * Input format:
 *   Either a single JSON file `{ businesses: [...], profiles: [...], ... }`
 *   or a directory containing per-table JSON files (`businesses.json`, `members.json`, etc.).
 *
 * Safety:
 *   - Never truncates or deletes existing MySQL records.
 *   - Uses `skipDuplicates: true` / upserts so re-running is idempotent.
 *   - Preserves all UUIDs, relationships, historical renewals, and strict isolation
 *     between `saas_payments` (platform) and `member_payments` (business).
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient, type Prisma } from "@prisma/client";
import { hashPassword } from "../src/lib/password-hash";

export interface SupabaseSnapshot {
  saas_plans?: Array<Record<string, unknown>>;
  platform_settings?: Array<Record<string, unknown>>;
  businesses?: Array<Record<string, unknown>>;
  profiles?: Array<Record<string, unknown>>;
  saas_subscriptions?: Array<Record<string, unknown>>;
  saas_payments?: Array<Record<string, unknown>>;
  platform_business_lifecycle_audit?: Array<Record<string, unknown>>;
  membership_plans?: Array<Record<string, unknown>>;
  import_jobs?: Array<Record<string, unknown>>;
  members?: Array<Record<string, unknown>>;
  memberships?: Array<Record<string, unknown>>;
  member_payments?: Array<Record<string, unknown>>;
  membership_pauses?: Array<Record<string, unknown>>;
  member_followups?: Array<Record<string, unknown>>;
  leads?: Array<Record<string, unknown>>;
  public_enquiry_submissions?: Array<Record<string, unknown>>;
  message_templates?: Array<Record<string, unknown>>;
  member_attendance?: Array<Record<string, unknown>>;
  member_attendance_audit_logs?: Array<Record<string, unknown>>;
  business_location_audits?: Array<Record<string, unknown>>;
  activity_logs?: Array<Record<string, unknown>>;
  export_logs?: Array<Record<string, unknown>>;
  notifications?: Array<Record<string, unknown>>;
}

export interface MigrationSummary {
  mode: "dry-run" | "apply";
  tableCounts: Record<string, { source: number; inserted: number }>;
  financialTotals: {
    saasPaymentsAmount: number;
    memberPaymentsAmount: number;
  };
  usersRequiringPasswordReset: string[];
}

export interface VerificationReport {
  ok: boolean;
  mismatches: string[];
  counts: Record<string, { source: number; target: number }>;
  financials: {
    saasPaymentsSource: number;
    saasPaymentsTarget: number;
    memberPaymentsSource: number;
    memberPaymentsTarget: number;
  };
}

function asStr(v: unknown, fallback = ""): string {
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return fallback;
}

function asOptStr(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  return String(v);
}

function asNum(v: unknown, fallback = 0): number {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function asOptNum(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function asBool(v: unknown, fallback = false): boolean {
  if (typeof v === "boolean") return v;
  if (v === "true" || v === 1) return true;
  if (v === "false" || v === 0) return false;
  return fallback;
}

function asDate(v: unknown, fallback?: Date): Date {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v;
  if (typeof v === "string" && v.trim()) {
    const parsed = new Date(v.length === 10 ? `${v}T00:00:00.000Z` : v);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return fallback ?? new Date();
}

function asOptDate(v: unknown): Date | null {
  if (v === null || v === undefined || v === "") return null;
  const parsed = new Date(
    typeof v === "string" && v.length === 10 ? `${v}T00:00:00.000Z` : String(v)
  );
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function digitsOnly(phone: string): string {
  return phone.replace(/\D/g, "").slice(0, 24);
}

function asJson(v: unknown): Prisma.InputJsonValue | undefined {
  if (v === null || v === undefined) return undefined;
  return v as Prisma.InputJsonValue;
}

const SNAPSHOT_TABLES: Array<keyof SupabaseSnapshot> = [
  "saas_plans",
  "platform_settings",
  "businesses",
  "profiles",
  "saas_subscriptions",
  "saas_payments",
  "platform_business_lifecycle_audit",
  "membership_plans",
  "import_jobs",
  "members",
  "memberships",
  "member_payments",
  "membership_pauses",
  "member_followups",
  "leads",
  "public_enquiry_submissions",
  "message_templates",
  "member_attendance",
  "member_attendance_audit_logs",
  "business_location_audits",
  "activity_logs",
  "export_logs",
  "notifications",
];

export function loadSupabaseSnapshot(sourcePath: string): SupabaseSnapshot {
  const stat = fs.statSync(sourcePath);
  if (stat.isFile()) {
    return JSON.parse(fs.readFileSync(sourcePath, "utf-8")) as SupabaseSnapshot;
  }
  const snapshot: SupabaseSnapshot = {};
  for (const table of SNAPSHOT_TABLES) {
    const file = path.join(sourcePath, `${table}.json`);
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, "utf-8"));
      if (Array.isArray(parsed)) {
        snapshot[table] = parsed as Array<Record<string, unknown>>;
      }
    }
  }
  return snapshot;
}

export async function migrateSnapshotToMysql(params: {
  prisma: PrismaClient;
  snapshot: SupabaseSnapshot;
  apply: boolean;
  defaultPassword?: string;
}): Promise<MigrationSummary> {
  const { prisma, snapshot, apply, defaultPassword } = params;
  const tableCounts: Record<string, { source: number; inserted: number }> = {};
  const usersRequiringPasswordReset: string[] = [];

  const recordCount = (name: string, source: number, inserted: number) => {
    tableCounts[name] = { source, inserted };
  };

  const saasPlans = snapshot.saas_plans ?? [];
  if (apply && saasPlans.length > 0) {
    const res = await prisma.saasPlan.createMany({
      data: saasPlans.map((r) => ({
        id: asStr(r.id, crypto.randomUUID()),
        name: asStr(r.name),
        price: asNum(r.price ?? r.price_monthly, 0),
        billingCycle: asStr(r.billing_cycle, "monthly"),
        customCycleLabel: asOptStr(r.custom_cycle_label),
        durationDays: asNum(r.duration_days, 30),
        maxMembers: asOptNum(r.max_members),
        maxStaff: asNum(r.max_staff, 5),
        isPopular: asBool(r.is_popular, false),
        features: asJson(r.features),
        isActive: asBool(r.is_active, true),
        createdAt: asDate(r.created_at),
      })),
      skipDuplicates: true,
    });
    recordCount("saas_plans", saasPlans.length, res.count);
  } else {
    recordCount("saas_plans", saasPlans.length, 0);
  }

  const platformSettings = snapshot.platform_settings ?? [];
  let settingsInserted = 0;
  if (apply && platformSettings.length > 0) {
    for (const r of platformSettings) {
      const key = asStr(r.key, "general_settings");
      const value =
        r.value && typeof r.value === "object"
          ? r.value
          : {
              platform_name: r.platform_name ?? "MemSubs",
              support_email: r.support_email ?? "support@memsubs.plansubs.com",
              support_phone: r.support_phone ?? "",
              default_currency: r.default_currency ?? "INR",
              default_timezone: r.default_timezone ?? "Asia/Kolkata",
              default_trial_days: asNum(r.default_trial_days, 14),
              renewal_reminder_days: asNum(r.renewal_reminder_days, 15),
            };
      await prisma.platformSetting.upsert({
        where: { key },
        create: { key, value: value as Prisma.InputJsonValue },
        update: {},
      });
      settingsInserted += 1;
    }
  }
  recordCount("platform_settings", platformSettings.length, settingsInserted);

  const businesses = snapshot.businesses ?? [];
  if (apply && businesses.length > 0) {
    const res = await prisma.business.createMany({
      data: businesses.map((r) => {
        const id = asStr(r.id, crypto.randomUUID());
        return {
          id,
          businessCode: asStr(r.business_code, `WAI-${id.slice(0, 8).toUpperCase()}`),
          name: asStr(r.name),
          ownerName: asStr(r.owner_name, "Business Owner"),
          category: asStr(r.category, "gym"),
          phone: asStr(r.phone, ""),
          email: asOptStr(r.email),
          address: asOptStr(r.address),
          upiId: asStr(r.upi_id, ""),
          upiName: asStr(r.upi_name, ""),
          upiQrUrl: asOptStr(r.upi_qr_url),
          logoUrl: asOptStr(r.logo_url),
          businessDescription: asOptStr(r.business_description),
          instagramUrl: asOptStr(r.instagram_url),
          facebookUrl: asOptStr(r.facebook_url),
          googleBusinessUrl: asOptStr(r.google_business_url),
          brandTheme: asJson(r.brand_theme),
          currency: asStr(r.currency, "INR"),
          timezone: asStr(r.timezone, "Asia/Kolkata"),
          publicEnquirySlug: asOptStr(r.public_enquiry_slug ?? r.slug),
          publicEnquiryEnabled: asBool(r.public_enquiry_enabled, true),
          publicPhoneEnabled: asBool(r.public_phone_enabled, true),
          publicEnquiryOptions: asJson(r.public_enquiry_options),
          leadsManagementEnabled: asBool(r.leads_management_enabled, true),
          attendanceEnabled: asBool(r.attendance_enabled, true),
          qrAttendanceEnabled: asBool(r.qr_attendance_enabled, true),
          manualAttendanceEnabled: asBool(r.manual_attendance_enabled, true),
          attendanceQrToken: asOptStr(r.attendance_qr_token),
          attendanceLatitude: asOptNum(r.attendance_latitude),
          attendanceLongitude: asOptNum(r.attendance_longitude),
          attendanceLocationAccuracyM: asOptNum(r.attendance_location_accuracy_m),
          attendanceLocationUpdatedAt: asOptDate(r.attendance_location_updated_at),
          attendanceLocationAddress: asOptStr(r.attendance_location_address),
          membershipPauseEnabled: asBool(r.membership_pause_enabled, true),
          membershipPauseSettings: asJson(r.membership_pause_settings),
          gracePeriodEnabled: asBool(r.grace_period_enabled, false),
          gracePeriodEnabledAt: asOptDate(r.grace_period_enabled_at),
          gracePeriodDays: asNum(r.grace_period_days, 3),
          status: asStr(r.status ?? r.account_status, "active"),
          accountStatus: asStr(r.account_status ?? r.status, "active"),
          accountLifecycleStatus: asStr(r.account_lifecycle_status, "active"),
          subscriptionPlan: asStr(r.subscription_plan, "Starter"),
          subscriptionStatus: asStr(r.subscription_status, "active"),
          subscriptionStartDate: asDate(r.subscription_start_date ?? r.created_at),
          subscriptionEndDate: asOptDate(r.subscription_end_date),
          memberLimitOverride: asOptNum(r.member_limit_override),
          archivedAt: asOptDate(r.archived_at),
          createdAt: asDate(r.created_at),
        };
      }),
      skipDuplicates: true,
    });
    recordCount("businesses", businesses.length, res.count);
  } else {
    recordCount("businesses", businesses.length, 0);
  }

  const profiles = snapshot.profiles ?? [];
  if (profiles.length > 0) {
    const userPayloads = await Promise.all(
      profiles.map(async (r) => {
        const id = asStr(r.id, crypto.randomUUID());
        const email = asStr(r.email, `${id}@memsubs.local`).trim().toLowerCase();
        const username = asStr(r.username, email.split("@")[0] || id.slice(0, 12)).trim();
        const role =
          asStr(r.role, "business_admin") === "super_admin" ? "super_admin" : "business_admin";
        const businessId = role === "super_admin" ? null : asOptStr(r.business_id);
        usersRequiringPasswordReset.push(username || email);
        const rawPwd = defaultPassword || crypto.randomBytes(24).toString("base64url");
        return {
          id,
          email,
          username,
          passwordHash: await hashPassword(rawPwd),
          fullName: asStr(r.full_name, "Admin User"),
          phone: asOptStr(r.phone),
          role: role as "super_admin" | "business_admin",
          businessId,
          activeAdminBizId: role === "business_admin" ? businessId : null,
          createdAt: asDate(r.created_at),
        };
      })
    );
    if (apply) {
      const res = await prisma.user.createMany({
        data: userPayloads,
        skipDuplicates: true,
      });
      recordCount("profiles->users", profiles.length, res.count);
    } else {
      recordCount("profiles->users", profiles.length, 0);
    }
  } else {
    recordCount("profiles->users", 0, 0);
  }

  const saasSubs = snapshot.saas_subscriptions ?? [];
  if (apply && saasSubs.length > 0) {
    const res = await prisma.saasSubscription.createMany({
      data: saasSubs.map((r) => ({
        id: asStr(r.id, crypto.randomUUID()),
        businessId: asStr(r.business_id),
        saasPlanId: asStr(r.saas_plan_id),
        planName: asOptStr(r.plan_name),
        startDate: asDate(r.start_date),
        currentPeriodEnd: asDate(r.current_period_end ?? r.end_date),
        billingAmount: asNum(r.billing_amount ?? r.amount, 0),
        status: asStr(r.status, "active"),
        actionType: asStr(r.action_type, "initial"),
        renewedIntoId: asOptStr(r.renewed_into_id),
        notes: asOptStr(r.notes),
        createdAt: asDate(r.created_at),
      })),
      skipDuplicates: true,
    });
    recordCount("saas_subscriptions", saasSubs.length, res.count);
  } else {
    recordCount("saas_subscriptions", saasSubs.length, 0);
  }

  const saasPayments = snapshot.saas_payments ?? [];
  const saasPaymentsAmount = saasPayments.reduce((acc, r) => acc + asNum(r.amount, 0), 0);
  if (apply && saasPayments.length > 0) {
    const res = await prisma.saasPayment.createMany({
      data: saasPayments.map((r) => {
        const id = asStr(r.id, crypto.randomUUID());
        return {
          id,
          businessId: asStr(r.business_id),
          subscriptionId: asStr(r.subscription_id, id),
          planName: asOptStr(r.plan_name),
          amount: asNum(r.amount, 0),
          paymentMethod: asStr(r.payment_method ?? r.payment_mode, "upi"),
          referenceNo: asStr(r.reference_no ?? r.transaction_ref, ""),
          invoiceNumber: asStr(r.invoice_number, `INV-${id.slice(0, 8).toUpperCase()}`),
          status: asStr(r.status, "completed"),
          notes: asOptStr(r.notes),
          paidAt: asDate(r.paid_at ?? r.created_at),
        };
      }),
      skipDuplicates: true,
    });
    recordCount("saas_payments", saasPayments.length, res.count);
  } else {
    recordCount("saas_payments", saasPayments.length, 0);
  }

  const membershipPlans = snapshot.membership_plans ?? [];
  if (apply && membershipPlans.length > 0) {
    const res = await prisma.membershipPlan.createMany({
      data: membershipPlans.map((r) => ({
        id: asStr(r.id, crypto.randomUUID()),
        businessId: asStr(r.business_id),
        name: asStr(r.name),
        durationDays: asNum(r.duration_days, 30),
        price: asNum(r.price, 0),
        description: asOptStr(r.description),
        isActive: asBool(r.is_active, true),
        createdAt: asDate(r.created_at),
      })),
      skipDuplicates: true,
    });
    recordCount("membership_plans", membershipPlans.length, res.count);
  } else {
    recordCount("membership_plans", membershipPlans.length, 0);
  }

  const importJobs = snapshot.import_jobs ?? [];
  if (apply && importJobs.length > 0) {
    const res = await prisma.importJob.createMany({
      data: importJobs.map((r) => ({
        id: asStr(r.id, crypto.randomUUID()),
        businessId: asStr(r.business_id),
        importType: asStr(r.import_type, "members"),
        fileName: asStr(r.file_name, "import.csv"),
        fileSizeBytes: asNum(r.file_size_bytes, 0),
        status: asStr(r.status, "completed"),
        duplicateMode: asStr(r.duplicate_mode, "skip"),
        idempotencyKey: asStr(r.idempotency_key, crypto.randomUUID()),
        totalRows: asNum(r.total_rows, 0),
        validRows: asNum(r.valid_rows, 0),
        importedRows: asNum(r.imported_rows, 0),
        updatedRows: asNum(r.updated_rows, 0),
        skippedRows: asNum(r.skipped_rows, 0),
        failedRows: asNum(r.failed_rows, 0),
        columnMapping: asJson(r.column_mapping) ?? {},
        errorReport: asJson(r.error_report) ?? [],
        importedByUserId: asOptStr(r.imported_by_user_id),
        importedByName: asStr(r.imported_by_name, "Business Admin"),
        createdAt: asDate(r.created_at),
        completedAt: asOptDate(r.completed_at),
      })),
      skipDuplicates: true,
    });
    recordCount("import_jobs", importJobs.length, res.count);
  } else {
    recordCount("import_jobs", importJobs.length, 0);
  }

  const members = snapshot.members ?? [];
  if (apply && members.length > 0) {
    const res = await prisma.member.createMany({
      data: members.map((r) => {
        const phone = asStr(r.phone);
        return {
          id: asStr(r.id, crypto.randomUUID()),
          businessId: asStr(r.business_id),
          memberCode: asStr(r.member_code),
          fullName: asStr(r.full_name),
          phone,
          phoneDigits: digitsOnly(phone),
          email: asOptStr(r.email),
          gender: asOptStr(r.gender),
          dateOfBirth: asOptDate(r.date_of_birth),
          bloodGroup: asOptStr(r.blood_group),
          address: asOptStr(r.address),
          city: asOptStr(r.city),
          emergencyContactName: asOptStr(r.emergency_contact_name),
          emergencyContactPhone: asOptStr(r.emergency_contact_phone),
          photoPath: asOptStr(r.photo_path),
          joinDate: asDate(r.join_date ?? r.created_at),
          status: asStr(r.status, "active"),
          lifecycleStatus: asStr(r.lifecycle_status, "active"),
          archivedAt: asOptDate(r.archived_at),
          notes: asOptStr(r.notes),
          importJobId: asOptStr(r.import_job_id),
          createdAt: asDate(r.created_at),
        };
      }),
      skipDuplicates: true,
    });
    recordCount("members", members.length, res.count);
  } else {
    recordCount("members", members.length, 0);
  }

  const memberships = snapshot.memberships ?? [];
  if (apply && memberships.length > 0) {
    const res = await prisma.membership.createMany({
      data: memberships.map((r) => ({
        id: asStr(r.id, crypto.randomUUID()),
        businessId: asStr(r.business_id),
        memberId: asStr(r.member_id),
        planId: asStr(r.plan_id),
        startDate: asDate(r.start_date),
        endDate: asDate(r.end_date),
        graceUntilDate: asDate(r.grace_until_date ?? r.end_date),
        planFee: asNum(r.plan_fee, 0),
        discount: asNum(r.discount, 0),
        finalAmount: asNum(r.final_amount, 0),
        paidAmount: asNum(r.paid_amount, 0),
        balanceAmount: asNum(r.balance_amount, 0),
        status: asStr(r.status, "active"),
        actionType: asStr(r.action_type, "initial"),
        dataSource: asStr(r.data_source, "manual"),
        importJobId: asOptStr(r.import_job_id),
        notes: asOptStr(r.notes),
        createdAt: asDate(r.created_at),
      })),
      skipDuplicates: true,
    });
    recordCount("memberships", memberships.length, res.count);
  } else {
    recordCount("memberships", memberships.length, 0);
  }

  const memberPayments = snapshot.member_payments ?? [];
  const memberPaymentsAmount = memberPayments.reduce((acc, r) => acc + asNum(r.amount, 0), 0);
  if (apply && memberPayments.length > 0) {
    const res = await prisma.memberPayment.createMany({
      data: memberPayments.map((r) => ({
        id: asStr(r.id, crypto.randomUUID()),
        businessId: asStr(r.business_id),
        membershipId: asStr(r.membership_id),
        memberId: asStr(r.member_id),
        amount: asNum(r.amount, 0),
        paymentMode: asStr(r.payment_mode, "cash"),
        transactionRef: asOptStr(r.transaction_ref),
        status: asStr(r.status, "paid"),
        dataSource: asStr(r.data_source, "manual"),
        importJobId: asOptStr(r.import_job_id),
        notes: asOptStr(r.notes),
        paidAt: asDate(r.paid_at ?? r.created_at),
        createdAt: asDate(r.created_at),
      })),
      skipDuplicates: true,
    });
    recordCount("member_payments", memberPayments.length, res.count);
  } else {
    recordCount("member_payments", memberPayments.length, 0);
  }

  const pauses = snapshot.membership_pauses ?? [];
  if (apply && pauses.length > 0) {
    const res = await prisma.membershipPause.createMany({
      data: pauses.map((r) => {
        const status = asStr(r.status, "resumed");
        const originalEnd = asDate(r.original_end_date ?? r.previous_end_date);
        return {
          id: asStr(r.id, crypto.randomUUID()),
          businessId: asStr(r.business_id),
          memberId: asStr(r.member_id),
          membershipId: asStr(r.membership_id),
          activePauseMembershipId: status === "paused" ? asStr(r.membership_id) : null,
          status,
          pauseStartDate: asDate(r.pause_start_date),
          expectedResumeDate: asOptDate(r.expected_resume_date),
          actualResumeDate: asOptDate(r.actual_resume_date),
          pausedDays: asOptNum(r.paused_days),
          originalEndDate: originalEnd,
          adjustedEndDate: asOptDate(r.adjusted_end_date ?? r.new_end_date),
          originalGraceUntilDate: asDate(r.original_grace_until_date ?? originalEnd),
          adjustedGraceUntilDate: asOptDate(r.adjusted_grace_until_date),
          reason: asOptStr(r.reason ?? r.notes),
          pausedByUserId: asOptStr(r.paused_by_user_id),
          pausedByName: asStr(r.paused_by_name ?? r.created_by_name, "Business Admin"),
          resumedByUserId: asOptStr(r.resumed_by_user_id),
          resumedByName: asOptStr(r.resumed_by_name),
          createdAt: asDate(r.created_at),
          resumedAt: asOptDate(r.resumed_at),
        };
      }),
      skipDuplicates: true,
    });
    recordCount("membership_pauses", pauses.length, res.count);
  } else {
    recordCount("membership_pauses", pauses.length, 0);
  }

  const leads = snapshot.leads ?? [];
  if (apply && leads.length > 0) {
    const res = await prisma.lead.createMany({
      data: leads.map((r) => {
        const phone = asStr(r.phone);
        return {
          id: asStr(r.id, crypto.randomUUID()),
          businessId: asStr(r.business_id),
          fullName: asStr(r.full_name),
          phone,
          phoneDigits: digitsOnly(phone),
          email: asOptStr(r.email),
          source: asStr(r.source, "walk_in"),
          status: asStr(r.status, "new"),
          interestedPlanId: asOptStr(r.interested_plan_id),
          interestedService: asOptStr(r.interested_service),
          latestEnquiryAt: asOptDate(r.latest_enquiry_at),
          nextFollowupDate: asOptDate(r.next_followup_date),
          convertedMemberId: asOptStr(r.converted_member_id),
          notes: asOptStr(r.notes),
          importJobId: asOptStr(r.import_job_id),
          createdAt: asDate(r.created_at),
        };
      }),
      skipDuplicates: true,
    });
    recordCount("leads", leads.length, res.count);
  } else {
    recordCount("leads", leads.length, 0);
  }

  const attendance = snapshot.member_attendance ?? [];
  if (apply && attendance.length > 0) {
    const res = await prisma.memberAttendance.createMany({
      data: attendance.map((r) => ({
        id: asStr(r.id, crypto.randomUUID()),
        businessId: asStr(r.business_id),
        memberId: asStr(r.member_id),
        attendanceDate: asDate(r.attendance_date),
        checkInTime: asOptDate(r.check_in_time),
        checkOutTime: asOptDate(r.check_out_time),
        status: asStr(r.status, "present"),
        source: asStr(r.source, "manual"),
        notes: asOptStr(r.notes),
        recordedByUserId: asOptStr(r.recorded_by_user_id ?? r.marked_by_user_id),
        recordedByName: asStr(r.recorded_by_name ?? r.marked_by_name, "System"),
        updatedByUserId: asOptStr(r.updated_by_user_id),
        updatedByName: asOptStr(r.updated_by_name),
        createdAt: asDate(r.created_at),
      })),
      skipDuplicates: true,
    });
    recordCount("member_attendance", attendance.length, res.count);
  } else {
    recordCount("member_attendance", attendance.length, 0);
  }

  const notifications = snapshot.notifications ?? [];
  if (apply && notifications.length > 0) {
    const res = await prisma.notification.createMany({
      data: notifications.map((r) => {
        const role = asStr(r.recipient_role, "business_admin");
        const bizId = role === "super_admin" ? null : asOptStr(r.business_id);
        return {
          id: asStr(r.id, crypto.randomUUID()),
          recipientRole: role,
          businessId: bizId,
          businessScopeKey: role === "super_admin" ? "platform" : bizId || "platform",
          eventType: asStr(r.event_type, "platform_alert"),
          severity: asStr(r.severity, "info"),
          title: asStr(r.title).slice(0, 160),
          message: asStr(r.message),
          actionUrl: asStr(r.action_url, role === "super_admin" ? "/super-admin" : "/business"),
          entityType: asOptStr(r.entity_type),
          entityId: asOptStr(r.entity_id),
          dedupeKey: asOptStr(r.dedupe_key)?.slice(0, 191) ?? null,
          metadata: asJson(r.metadata) ?? {},
          isRead: asBool(r.is_read, false),
          readAt: asOptDate(r.read_at),
          createdAt: asDate(r.created_at),
        };
      }),
      skipDuplicates: true,
    });
    recordCount("notifications", notifications.length, res.count);
  } else {
    recordCount("notifications", notifications.length, 0);
  }

  const activityLogs = snapshot.activity_logs ?? [];
  if (apply && activityLogs.length > 0) {
    const res = await prisma.activityLog.createMany({
      data: activityLogs.map((r) => {
        const id = asStr(r.id, crypto.randomUUID());
        return {
          id,
          businessId: asOptStr(r.business_id),
          userName: asStr(r.user_name, "System"),
          entityType: asStr(r.entity_type, "system"),
          entityId: asStr(r.entity_id, id),
          action: asStr(r.action),
          description: asStr(r.description),
          createdAt: asDate(r.created_at),
        };
      }),
      skipDuplicates: true,
    });
    recordCount("activity_logs", activityLogs.length, res.count);
  } else {
    recordCount("activity_logs", activityLogs.length, 0);
  }

  return {
    mode: apply ? "apply" : "dry-run",
    tableCounts,
    financialTotals: {
      saasPaymentsAmount,
      memberPaymentsAmount,
    },
    usersRequiringPasswordReset,
  };
}

export async function verifyMigratedSnapshot(params: {
  prisma: PrismaClient;
  snapshot: SupabaseSnapshot;
}): Promise<VerificationReport> {
  const { prisma, snapshot } = params;
  const mismatches: string[] = [];

  const [
    bizCount,
    userCount,
    saasPlanCount,
    saasPayAgg,
    memberPlanCount,
    memberCount,
    membershipCount,
    memberPayAgg,
    leadCount,
    attendanceCount,
    notifCount,
  ] = await Promise.all([
    prisma.business.count(),
    prisma.user.count(),
    prisma.saasPlan.count(),
    prisma.saasPayment.aggregate({ _count: true, _sum: { amount: true } }),
    prisma.membershipPlan.count(),
    prisma.member.count(),
    prisma.membership.count(),
    prisma.memberPayment.aggregate({ _count: true, _sum: { amount: true } }),
    prisma.lead.count(),
    prisma.memberAttendance.count(),
    prisma.notification.count(),
  ]);

  const counts: Record<string, { source: number; target: number }> = {
    businesses: { source: (snapshot.businesses ?? []).length, target: bizCount },
    users: { source: (snapshot.profiles ?? []).length, target: userCount },
    saas_plans: { source: (snapshot.saas_plans ?? []).length, target: saasPlanCount },
    saas_payments: {
      source: (snapshot.saas_payments ?? []).length,
      target: Number(saasPayAgg._count ?? 0),
    },
    membership_plans: {
      source: (snapshot.membership_plans ?? []).length,
      target: memberPlanCount,
    },
    members: { source: (snapshot.members ?? []).length, target: memberCount },
    memberships: { source: (snapshot.memberships ?? []).length, target: membershipCount },
    member_payments: {
      source: (snapshot.member_payments ?? []).length,
      target: Number(memberPayAgg._count ?? 0),
    },
    leads: { source: (snapshot.leads ?? []).length, target: leadCount },
    member_attendance: {
      source: (snapshot.member_attendance ?? []).length,
      target: attendanceCount,
    },
    notifications: { source: (snapshot.notifications ?? []).length, target: notifCount },
  };

  for (const [table, c] of Object.entries(counts)) {
    if (c.target < c.source) {
      mismatches.push(`${table}: target has ${c.target} rows < source ${c.source} rows`);
    }
  }

  const saasPaymentsSource = (snapshot.saas_payments ?? []).reduce(
    (acc, r) => acc + asNum(r.amount, 0),
    0
  );
  const saasPaymentsTarget = Number(saasPayAgg._sum?.amount ?? 0);
  const memberPaymentsSource = (snapshot.member_payments ?? []).reduce(
    (acc, r) => acc + asNum(r.amount, 0),
    0
  );
  const memberPaymentsTarget = Number(memberPayAgg._sum?.amount ?? 0);

  if (Math.abs(saasPaymentsTarget - saasPaymentsSource) > 0.01) {
    mismatches.push(
      `saas_payments total mismatch: source=${saasPaymentsSource}, target=${saasPaymentsTarget}`
    );
  }
  if (Math.abs(memberPaymentsTarget - memberPaymentsSource) > 0.01) {
    mismatches.push(
      `member_payments total mismatch: source=${memberPaymentsSource}, target=${memberPaymentsTarget}`
    );
  }

  return {
    ok: mismatches.length === 0,
    mismatches,
    counts,
    financials: {
      saasPaymentsSource,
      saasPaymentsTarget,
      memberPaymentsSource,
      memberPaymentsTarget,
    },
  };
}

async function runCli() {
  const args = process.argv.slice(2);
  const sourceIdx = args.indexOf("--source");
  const sourcePath = sourceIdx >= 0 ? args[sourceIdx + 1] : "";
  const apply = args.includes("--apply");
  const verifyOnly = args.includes("--verify");
  const defaultPwdIdx = args.indexOf("--default-password");
  const defaultPassword = defaultPwdIdx >= 0 ? args[defaultPwdIdx + 1] : undefined;

  if (!sourcePath) {
    console.error(
      "Usage: npx tsx scripts/migrate-supabase-to-mysql.ts --source <json-file-or-dir> [--dry-run | --apply | --verify]"
    );
    process.exit(1);
  }

  const snapshot = loadSupabaseSnapshot(sourcePath);
  const prisma = new PrismaClient();
  try {
    if (verifyOnly) {
      const report = await verifyMigratedSnapshot({ prisma, snapshot });
      console.log(JSON.stringify(report, null, 2));
      process.exit(report.ok ? 0 : 1);
    }

    const summary = await migrateSnapshotToMysql({
      prisma,
      snapshot,
      apply,
      defaultPassword,
    });
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  runCli().catch((err) => {
    console.error("Migration failed:", err);
    process.exit(1);
  });
}
