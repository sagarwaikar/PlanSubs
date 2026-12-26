import { NextRequest } from "next/server";
import crypto from "node:crypto";
import { requireApiRole } from "@/lib/supabase/auth";
import { getPrismaClient, isMysqlConfigured } from "@/lib/db";
import {
  mysqlCreateBusinessMember,
  mysqlGetBusinessMembersSnapshot,
} from "@/lib/mysql-business-server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { validateDateOfBirth } from "@/lib/member-validation";
import {
  DEFAULT_BUSINESS_TIMEZONE,
  getBusinessLocalDateString,
} from "@/lib/attendance-utils";
import {
  addCalendarDaysToIsoDate,
  DEFAULT_GRACE_PERIOD_DAYS,
  normalizeGracePeriodDays,
  resolveCurrentMembershipStatus,
} from "@/lib/membership-grace-period";
import {
  logAndBuildSafeError,
  noStoreJson,
  readJsonBodyWithLimit,
  verifySameOriginRequest,
} from "@/lib/security";
import { checkCanAddMembers } from "@/lib/member-capacity";
import {
  getSingleBusinessCapacitySummary,
  registerLocalMember,
  withBusinessCapacityLock,
} from "@/lib/member-capacity-server";
import {
  emitBusinessPaymentRecordedNotification,
  invalidateNotificationSyncCache,
} from "@/lib/notifications-server";

const ALLOWED_BLOOD_GROUPS = new Set(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]);
const ALLOWED_PAYMENT_MODES = new Set(["cash", "upi", "manual", "razorpay"]);

function addIsoDays(date: string, days: number) {
  return addCalendarDaysToIsoDate(date, days);
}

export async function GET(request?: NextRequest) {
  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;
  const businessId = auth.context?.businessId;
  if (!businessId) {
    return noStoreJson({ error: "Business workspace not found." }, { status: 403 });
  }

  const sp = request?.nextUrl?.searchParams;
  const rawPage = sp?.get("page");
  const rawLimit = sp?.get("limit");

  if (isMysqlConfigured() && (rawPage !== null || rawLimit !== null)) {
    const prisma = getPrismaClient();
    if (!prisma) {
      return noStoreJson({ error: "Could not load member records." }, { status: 500 });
    }
    const page = Math.max(1, Number.parseInt(rawPage || "1", 10) || 1);
    const limit = Math.min(200, Math.max(1, Number.parseInt(rawLimit || "50", 10) || 50));
    const search = (sp?.get("search") || "").trim().slice(0, 120);
    const status = (sp?.get("status") || "").trim();
    const includeArchived = sp?.get("includeArchived") === "1";

    const where = {
      businessId,
      ...(!includeArchived ? { lifecycleStatus: { not: "archived" } } : {}),
      ...(status && status !== "all" ? { status } : {}),
      ...(search
        ? {
            OR: [
              { fullName: { contains: search } },
              { phone: { contains: search } },
              { memberCode: { contains: search } },
            ],
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      prisma.member.count({ where }),
      prisma.member.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          businessId: true,
          memberCode: true,
          fullName: true,
          phone: true,
          email: true,
          status: true,
          lifecycleStatus: true,
          joinDate: true,
          createdAt: true,
        },
      }),
    ]);

    return noStoreJson({
      members: rows.map((r) => ({
        id: r.id,
        business_id: r.businessId,
        member_code: r.memberCode,
        full_name: r.fullName,
        phone: r.phone,
        email: r.email || undefined,
        status: r.status,
        lifecycle_status: r.lifecycleStatus,
        join_date: r.joinDate.toISOString().slice(0, 10),
        created_at: r.createdAt.toISOString(),
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  }

  const capacityHint = {
    subscription_plan: auth.context?.business?.current_plan_name ?? null,
    member_limit_override: auth.context?.business?.member_limit_override ?? null,
  };

  if (isMysqlConfigured()) {
    const snapshot = await mysqlGetBusinessMembersSnapshot(businessId, auth.context?.business);
    if (!snapshot) {
      return noStoreJson({ error: "Could not load member records." }, { status: 500 });
    }
    return noStoreJson(snapshot);
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    const capacity = await getSingleBusinessCapacitySummary(businessId, capacityHint);
    return noStoreJson({ ok: true, mode: "local", capacity });
  }

  const [
    membersResult,
    membershipsResult,
    pauseHistoryResult,
    paymentsResult,
    plansResult,
    followupsResult,
    logsResult,
    capacity,
  ] =
    await Promise.all([
      admin.from("members").select("*").eq("business_id", businessId).order("created_at", { ascending: false }).limit(10000),
      admin.from("memberships").select("*").eq("business_id", businessId).order("created_at", { ascending: false }).limit(10000),
      admin.from("membership_pauses").select("*").eq("business_id", businessId).order("created_at", { ascending: false }).limit(10000),
      admin.from("member_payments").select("*").eq("business_id", businessId).order("paid_at", { ascending: false }).limit(10000),
      admin.from("membership_plans").select("*").eq("business_id", businessId).order("created_at", { ascending: true }),
      admin.from("member_followups").select("*").eq("business_id", businessId).order("created_at", { ascending: false }).limit(10000),
      admin.from("activity_logs").select("*").eq("business_id", businessId).in("entity_type", ["member", "membership", "payment", "renewal", "followup"]).order("created_at", { ascending: false }).limit(10000),
      getSingleBusinessCapacitySummary(businessId, capacityHint),
    ]);

  const queryError = [
    membersResult.error,
    membershipsResult.error,
    pauseHistoryResult.error,
    paymentsResult.error,
    plansResult.error,
    followupsResult.error,
    logsResult.error,
  ].find(Boolean);
  if (queryError) {
    const safe = logAndBuildSafeError(
      "api/business/members:GET",
      queryError,
      "Could not load member records."
    );
    return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 500 });
  }

  const planRows = plansResult.data || [];
  const planById = new Map(planRows.map((plan) => [String(plan.id), plan]));
  const plans = planRows.map((plan) => ({
    id: String(plan.id),
    business_id: businessId,
    name: String(plan.name || ""),
    duration_days: Number(plan.duration_days || 0),
    price: Number(plan.price || 0),
    grace_period_days: Number(plan.grace_period_days || 0),
    description: plan.description || undefined,
    is_active: Boolean(plan.is_active),
    created_at: String(plan.created_at || ""),
  }));
  const memberships = (membershipsResult.data || []).map((row) => {
    const plan = planById.get(String(row.plan_id));
    return {
      id: String(row.id),
      business_id: businessId,
      member_id: String(row.member_id),
      plan_id: String(row.plan_id),
      plan_name: plan?.name || "Membership Plan",
      start_date: String(row.start_date || ""),
      end_date: String(row.end_date || ""),
      grace_until_date: String(row.grace_until_date || ""),
      plan_fee: Number(row.plan_fee || 0),
      discount: Number(row.discount || 0),
      final_amount: Number(row.final_amount || 0),
      paid_amount: Number(row.paid_amount || 0),
      balance_amount: Number(row.balance_amount || 0),
      status: row.status,
      action_type: row.action_type || undefined,
      data_source: row.data_source || "manual",
      import_job_id: row.import_job_id || undefined,
      notes: row.notes || undefined,
      created_at: String(row.created_at || ""),
      renewed_into_id: row.renewed_into_id || undefined,
    };
  });
  const membershipPauses = (pauseHistoryResult.data || []).map((row) => ({
    id: String(row.id),
    business_id: businessId,
    member_id: String(row.member_id),
    membership_id: String(row.membership_id),
    status: row.status,
    pause_start_date: String(row.pause_start_date || ""),
    expected_resume_date: String(row.expected_resume_date || ""),
    actual_resume_date: row.actual_resume_date || null,
    paused_days: row.paused_days === null ? null : Number(row.paused_days),
    original_end_date: String(row.original_end_date || ""),
    adjusted_end_date: row.adjusted_end_date || null,
    original_grace_until_date: String(row.original_grace_until_date || ""),
    adjusted_grace_until_date: row.adjusted_grace_until_date || null,
    reason: row.reason || null,
    paused_by_name: String(row.paused_by_name || "Business Admin"),
    resumed_by_name: row.resumed_by_name || null,
    created_at: String(row.created_at || ""),
    resumed_at: row.resumed_at || null,
  }));
  const latestMembershipByMember = new Map<string, (typeof memberships)[number]>();
  for (const membership of memberships) {
    if (!latestMembershipByMember.has(membership.member_id)) {
      latestMembershipByMember.set(membership.member_id, membership);
    }
  }

  const business = auth.context?.business;
  const businessToday = getBusinessLocalDateString(
    new Date(),
    business?.timezone || DEFAULT_BUSINESS_TIMEZONE
  );
  const members = (membersResult.data || []).map((row) => {
    const storedStatus = row.status;
    const currentMembership = latestMembershipByMember.get(String(row.id));
    return {
      id: String(row.id),
      business_id: businessId,
      member_code: String(row.member_code || ""),
      full_name: String(row.full_name || ""),
      phone: String(row.phone || ""),
      email: row.email || undefined,
      photo_url: row.photo_url || undefined,
      photo_storage_path: row.photo_storage_path || undefined,
      gender: row.gender || undefined,
      date_of_birth: row.date_of_birth || undefined,
      blood_group: row.blood_group || undefined,
      address: row.address || undefined,
      city: row.city || undefined,
      emergency_contact_name: row.emergency_contact_name || undefined,
      emergency_contact_phone: row.emergency_contact_phone || undefined,
      join_date: String(row.join_date || ""),
      status: resolveCurrentMembershipStatus({
        memberStatus: storedStatus,
        membership: currentMembership,
        today: businessToday,
        gracePeriodEnabled: business?.grace_period_enabled === true,
        gracePeriodEnabledAt: business?.grace_period_enabled_at,
      }),
      lifecycle_status: row.lifecycle_status || "active",
      archived_at: row.archived_at || null,
      archived_by_name: row.archived_by_name || null,
      notes: row.notes || undefined,
      import_job_id: row.import_job_id || undefined,
      created_at: String(row.created_at || ""),
      updated_at: row.updated_at || undefined,
      current_membership: currentMembership,
    };
  });
  const memberById = new Map(members.map((member) => [member.id, member]));
  const membershipById = new Map(memberships.map((membership) => [membership.id, membership]));
  const payments = (paymentsResult.data || []).map((row) => ({
    id: String(row.id),
    business_id: businessId,
    membership_id: String(row.membership_id),
    member_id: String(row.member_id),
    member_name: memberById.get(String(row.member_id))?.full_name || "",
    plan_name: membershipById.get(String(row.membership_id))?.plan_name || "",
    amount: Number(row.amount || 0),
    payment_mode: row.payment_mode,
    transaction_ref: row.transaction_ref || undefined,
    status: row.status,
    data_source: row.data_source || "manual",
    import_job_id: row.import_job_id || undefined,
    notes: row.notes || undefined,
    paid_at: String(row.paid_at || ""),
  }));
  const memberFollowups = (followupsResult.data || []).map((row) => ({
    id: String(row.id),
    business_id: businessId,
    member_id: String(row.member_id),
    note: String(row.note || ""),
    followup_date: row.followup_date || undefined,
    status: row.status,
    recorded_by_name: String(row.recorded_by_name || "Business Admin"),
    created_at: String(row.created_at || ""),
    updated_at: row.updated_at || undefined,
  }));
  const logs = (logsResult.data || []).map((row) => ({
    id: String(row.id),
    business_id: businessId,
    user_name: String(row.user_name || "Business Admin"),
    entity_type: row.entity_type,
    entity_id: String(row.entity_id),
    action: String(row.action || ""),
    description: String(row.description || ""),
    created_at: String(row.created_at || ""),
  }));

  return noStoreJson({
    ok: true,
    mode: "database",
    members,
    memberships,
    membershipPauses,
    payments,
    plans,
    memberFollowups,
    logs,
    capacity,
  });
}

/**
 * Server-side member creation validation & persistence endpoint.
 * Enforces business_admin authentication, tenant isolation, field constraints,
 * and strict DOB validation (rejects future dates even on direct API calls).
 */
export async function POST(request: NextRequest) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;
  const businessId = auth.context?.businessId;
  if (!businessId) {
    return noStoreJson({ error: "Business workspace not found." }, { status: 403 });
  }

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 65_536);
  if (!parsed.ok) {
    return noStoreJson({ error: parsed.error }, { status: parsed.status });
  }
  const body = parsed.data;

  const fullName =
    typeof body.full_name === "string"
      ? body.full_name.trim()
      : typeof body.fullName === "string"
        ? body.fullName.trim()
        : "";
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";

  if (!fullName || !phone || fullName.length > 120 || phone.length > 25) {
    return noStoreJson(
      { error: "Valid full name (max 120 chars) and mobile number (max 25 chars) are required." },
      { status: 400 }
    );
  }

  const rawEmail = typeof body.email === "string" ? body.email.trim() : "";
  if (rawEmail && (rawEmail.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail))) {
    return noStoreJson({ error: "Please enter a valid email address." }, { status: 400 });
  }

  const rawDob =
    typeof body.date_of_birth === "string"
      ? body.date_of_birth
      : typeof body.dateOfBirth === "string"
        ? body.dateOfBirth
        : "";

  const timezone =
    auth.context?.business?.timezone ||
    (typeof body.timezone === "string" && body.timezone.trim()
      ? body.timezone.trim()
      : DEFAULT_BUSINESS_TIMEZONE);

  const dobCheck = validateDateOfBirth(rawDob, { timezone });
  if (!dobCheck.ok) {
    return noStoreJson({ error: dobCheck.error, field: "date_of_birth" }, { status: 400 });
  }

  const rawBg =
    typeof body.blood_group === "string"
      ? body.blood_group.trim()
      : typeof body.bloodGroup === "string"
        ? body.bloodGroup.trim()
        : "";
  const bloodGroup = rawBg && ALLOWED_BLOOD_GROUPS.has(rawBg) ? rawBg : null;
  const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 2000) || null : null;
  const optionalText = (value: unknown) =>
    typeof value === "string" ? value.trim() || null : null;
  const address = optionalText(body.address);
  const city = optionalText(body.city);
  const emergencyContactName = optionalText(body.emergency_contact_name);
  const emergencyContactPhone = optionalText(body.emergency_contact_phone);
  if (
    (address && address.length > 300) ||
    (city && city.length > 120) ||
    (emergencyContactName && emergencyContactName.length > 120) ||
    (emergencyContactPhone && emergencyContactPhone.length > 25)
  ) {
    return noStoreJson({ error: "One or more member details are too long." }, { status: 400 });
  }

  const paymentMode =
    typeof body.paymentMode === "string" && ALLOWED_PAYMENT_MODES.has(body.paymentMode)
      ? body.paymentMode
      : "upi";
  const discountInput = Number(body.discount ?? 0);
  const paidInput = Number(body.paidAmount ?? body.paid_amount ?? 0);
  if (!Number.isFinite(discountInput) || discountInput < 0 || !Number.isFinite(paidInput) || paidInput < 0) {
    return noStoreJson({ error: "Discount and payment amount must be valid non-negative numbers." }, { status: 400 });
  }

  const capacityHint = {
    subscription_plan: auth.context?.business?.current_plan_name ?? null,
    member_limit_override: auth.context?.business?.member_limit_override ?? null,
  };

  if (isMysqlConfigured()) {
    const planId =
      typeof body.planId === "string"
        ? body.planId
        : typeof body.plan_id === "string"
          ? body.plan_id
          : "";
    if (!planId) return noStoreJson({ error: "Select a membership plan." }, { status: 400 });

    const created = await mysqlCreateBusinessMember({
      businessId,
      actorName: auth.context?.fullName || auth.context?.email || "Business Admin",
      business: auth.context?.business,
      fullName,
      phone,
      email: rawEmail || null,
      gender:
        body.gender === "male" || body.gender === "female" || body.gender === "other"
          ? body.gender
          : null,
      dateOfBirth: dobCheck.value || null,
      bloodGroup,
      address,
      city,
      emergencyContactName,
      emergencyContactPhone,
      notes,
      planId,
      discount: discountInput,
      paidInput,
      paymentMode,
      timezone,
    });

    if (!created.ok) {
      return noStoreJson(
        {
          error: created.error,
          ...("code" in created && created.code ? { code: created.code } : {}),
          ...("capacity" in created && created.capacity ? { capacity: created.capacity } : {}),
        },
        { status: created.statusCode }
      );
    }

    return noStoreJson(
      {
        ok: true,
        mode: "database",
        memberId: created.memberId,
        membershipId: created.membershipId,
        capacity: created.capacity,
      },
      { status: 201 }
    );
  }

  return withBusinessCapacityLock(businessId, async () => {
    const capacityBefore = await getSingleBusinessCapacitySummary(businessId, capacityHint);
    const capacityCheck = checkCanAddMembers(capacityBefore, 1);
    if (!capacityCheck.allowed) {
      return noStoreJson(
        {
          error: capacityCheck.error,
          code: "MEMBER_CAPACITY_REACHED",
          capacity: capacityBefore,
        },
        { status: 403 }
      );
    }

    const admin = createSupabaseAdminClient();
    if (!admin) {
      const localMemberId = `mem-${crypto.randomUUID()}`;
      registerLocalMember(businessId, localMemberId);
      if (paidInput > 0) {
        await emitBusinessPaymentRecordedNotification({
          businessId,
          paymentId: `local-pay-${crypto.randomUUID()}`,
          memberId: localMemberId,
          memberName: fullName,
          amount: paidInput,
          currency: auth.context?.business?.currency || "INR",
          paymentMode,
          dataSource: "manual",
        }).catch(() => undefined);
      }
      invalidateNotificationSyncCache("business_admin", businessId);
      const updatedCapacity = await getSingleBusinessCapacitySummary(businessId, capacityHint);
      return noStoreJson({
        ok: true,
        mode: "local",
        memberId: localMemberId,
        capacity: updatedCapacity,
        validated: {
          business_id: businessId,
          full_name: fullName,
          phone,
          date_of_birth: dobCheck.value || null,
        },
      });
    }

    const planId =
      typeof body.planId === "string"
        ? body.planId
        : typeof body.plan_id === "string"
          ? body.plan_id
          : "";
    if (!planId) return noStoreJson({ error: "Select a membership plan." }, { status: 400 });

    const { data: plan, error: planError } = await admin
      .from("membership_plans")
      .select("id,name,duration_days,price,is_active")
      .eq("id", planId)
      .eq("business_id", businessId)
      .maybeSingle();
    if (planError || !plan || !plan.is_active) {
      return noStoreJson({ error: "Selected membership plan is unavailable." }, { status: 400 });
    }

    const { data: existingCodes, error: codesError } = await admin
      .from("members")
      .select("member_code")
      .eq("business_id", businessId);
    if (codesError) {
      const safe = logAndBuildSafeError("api/business/members:POST", codesError, "Could not create member.");
      return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 500 });
    }
    const usedCodes = new Set((existingCodes || []).map((row) => String(row.member_code)));
    let suffix = 101;
    while (usedCodes.has(`M-${suffix}`)) suffix += 1;
    const memberCode = `M-${suffix}`;
    const localTimezone = auth.context?.business?.timezone || timezone;
    const startDate = getBusinessLocalDateString(new Date(), localTimezone);
    const endDate = addIsoDays(startDate, Number(plan.duration_days));
    const graceDays = auth.context?.business?.grace_period_enabled
      ? normalizeGracePeriodDays(
          auth.context.business.grace_period_days ?? DEFAULT_GRACE_PERIOD_DAYS
        )
      : 0;
    if (graceDays === null) {
      return noStoreJson({ error: "Grace Period duration is invalid." }, { status: 500 });
    }
    const graceUntilDate = addIsoDays(endDate, graceDays);
    const finalAmount = Math.max(0, Number(plan.price) - discountInput);
    const paidAmount = Math.min(paidInput, finalAmount);
    const balanceAmount = Math.max(0, finalAmount - paidAmount);

    const { data: member, error: memberError } = await admin
      .from("members")
      .insert({
        business_id: businessId,
        member_code: memberCode,
        full_name: fullName,
        phone,
        email: rawEmail || null,
        gender:
          body.gender === "male" || body.gender === "female" || body.gender === "other"
            ? body.gender
            : null,
        date_of_birth: dobCheck.value || null,
        blood_group: bloodGroup,
        address,
        city,
        emergency_contact_name: emergencyContactName,
        emergency_contact_phone: emergencyContactPhone,
        join_date: startDate,
        status: "active",
        notes,
      })
      .select("id")
      .single();

    if (memberError || !member) {
      if (memberError?.message?.includes("MEMBER_CAPACITY_REACHED")) {
        const latestCapacity = await getSingleBusinessCapacitySummary(businessId, capacityHint);
        const capErr = checkCanAddMembers(latestCapacity, 1);
        return noStoreJson(
          {
            error: !capErr.allowed
              ? capErr.error
              : "Member capacity reached. Please upgrade your package to add more members.",
            code: "MEMBER_CAPACITY_REACHED",
            capacity: latestCapacity,
          },
          { status: 403 }
        );
      }
      const safe = logAndBuildSafeError("api/business/members:POST", memberError, "Could not create member.");
      return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 400 });
    }

    const { data: membership, error: membershipError } = await admin
      .from("memberships")
      .insert({
        business_id: businessId,
        member_id: member.id,
        plan_id: plan.id,
        start_date: startDate,
        end_date: endDate,
        grace_until_date: graceUntilDate,
        plan_fee: Number(plan.price),
        discount: discountInput,
        final_amount: finalAmount,
        paid_amount: paidAmount,
        balance_amount: balanceAmount,
        status: "active",
        action_type: "initial",
        notes,
      })
      .select("id")
      .single();

    if (membershipError || !membership) {
      const { error: cleanupError } = await admin
        .from("members")
        .delete()
        .eq("id", member.id)
        .eq("business_id", businessId);
      if (cleanupError) console.error("Member registration cleanup failed after membership insert error", cleanupError);
      const safe = logAndBuildSafeError(
        "api/business/members:POST:membership",
        membershipError,
        "Could not create initial membership."
      );
      return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 400 });
    }

    let initialPaymentId: string | null = null;
    if (paidAmount > 0) {
      const { data: paymentRow, error: paymentError } = await admin.from("member_payments").insert({
        business_id: businessId,
        membership_id: membership.id,
        member_id: member.id,
        amount: paidAmount,
        payment_mode: paymentMode,
        transaction_ref: `${paymentMode.toUpperCase()}-${crypto.randomUUID().slice(0, 8)}`,
        status: balanceAmount === 0 ? "paid" : "partial",
        notes: "Initial payment upon registration",
      }).select("id").maybeSingle();
      if (paymentError) {
        const { error: membershipCleanupError } = await admin
          .from("memberships")
          .delete()
          .eq("id", membership.id)
          .eq("business_id", businessId);
        const { error: memberCleanupError } = await admin
          .from("members")
          .delete()
          .eq("id", member.id)
          .eq("business_id", businessId);
        if (membershipCleanupError || memberCleanupError) {
          console.error("Member registration cleanup failed after payment insert error", {
            membershipCleanupError,
            memberCleanupError,
          });
        }
        const safe = logAndBuildSafeError(
          "api/business/members:POST:payment",
          paymentError,
          "Could not record the initial payment."
        );
        return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 400 });
      }
      initialPaymentId = paymentRow?.id ? String(paymentRow.id) : null;
    }

    if (paidAmount > 0 && initialPaymentId) {
      await emitBusinessPaymentRecordedNotification({
        businessId,
        paymentId: initialPaymentId,
        memberId: member.id,
        memberName: fullName,
        amount: paidAmount,
        currency: auth.context?.business?.currency || "INR",
        paymentMode,
        dataSource: "manual",
      }).catch(() => undefined);
    }
    invalidateNotificationSyncCache("business_admin", businessId);

    const { error: logError } = await admin.from("activity_logs").insert({
      business_id: businessId,
      user_name: auth.context?.fullName || auth.context?.email || "Business Admin",
      entity_type: "member",
      entity_id: member.id,
      action: "New Member Registered",
      description: `Added ${fullName} (${memberCode}) on plan ${plan.name}`,
    });
    if (logError) console.error("Member registration activity log could not be saved", logError);

    const updatedCapacity = await getSingleBusinessCapacitySummary(businessId, capacityHint);
    return noStoreJson({
      ok: true,
      mode: "database",
      memberId: member.id,
      membershipId: membership.id,
      capacity: updatedCapacity,
    }, { status: 201 });
  });
}
