import { NextRequest } from "next/server";
import crypto from "node:crypto";
import { requireApiRole } from "@/lib/supabase/auth";
import { isMysqlConfigured } from "@/lib/db";
import { mysqlConvertLeadToMember } from "@/lib/mysql-leads-server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { DEFAULT_BUSINESS_TIMEZONE, getBusinessLocalDateString } from "@/lib/attendance-utils";
import {
  addCalendarDaysToIsoDate,
  DEFAULT_GRACE_PERIOD_DAYS,
  normalizeGracePeriodDays,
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

const PAYMENT_MODES = new Set(["cash", "upi", "manual", "razorpay"]);

function addIsoDays(date: string, days: number) {
  const result = new Date(`${date}T00:00:00.000Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

export async function POST(
  request: NextRequest,
  context: RouteContext<"/api/business/public-enquiry/leads/[id]/convert">
) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;
  const businessId = auth.context?.businessId;
  if (!businessId) return noStoreJson({ error: "Business workspace not found." }, { status: 403 });
  if (auth.context?.business?.leads_management_enabled === false) {
    return noStoreJson({ error: "Leads Management is disabled for this business." }, { status: 403 });
  }

  const { id: leadId } = await context.params;
  if (!leadId || leadId.length > 64) {
    return noStoreJson({ error: "Valid Lead ID is required." }, { status: 400 });
  }
  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 65_536);
  if (!parsed.ok) return noStoreJson({ error: parsed.error }, { status: parsed.status });
  const body = parsed.data;
  const capacityHint = {
    subscription_plan: auth.context?.business?.current_plan_name ?? null,
    member_limit_override: auth.context?.business?.member_limit_override ?? null,
  };

  if (isMysqlConfigured()) {
    const converted = await mysqlConvertLeadToMember({
      businessId,
      leadId,
      actorName: auth.context?.fullName || auth.context?.email || "Business Admin",
      business: auth.context?.business,
      body,
    });
    if (!converted.ok) {
      return noStoreJson(
        {
          error: converted.error,
          ...("code" in converted && converted.code ? { code: converted.code } : {}),
          ...("capacity" in converted && converted.capacity ? { capacity: converted.capacity } : {}),
        },
        { status: converted.statusCode }
      );
    }
    return noStoreJson(
      {
        ok: true,
        mode: "database",
        memberId: converted.memberId,
        ...("alreadyConverted" in converted && converted.alreadyConverted
          ? { alreadyConverted: true }
          : {}),
      },
      { status: converted.statusCode }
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
    const localPaid = Number(body.paidAmount ?? 0);
    if (Number.isFinite(localPaid) && localPaid > 0) {
      await emitBusinessPaymentRecordedNotification({
        businessId,
        paymentId: `local-pay-${crypto.randomUUID()}`,
        memberId: localMemberId,
        memberName: typeof body.full_name === "string" && body.full_name.trim() ? body.full_name.trim() : "Member",
        amount: localPaid,
        currency: auth.context?.business?.currency || "INR",
        paymentMode: typeof body.paymentMode === "string" ? body.paymentMode : "upi",
        dataSource: "manual",
      }).catch(() => undefined);
    }
    invalidateNotificationSyncCache("business_admin", businessId);
    const capacity = await getSingleBusinessCapacitySummary(businessId, capacityHint);
    return noStoreJson({ ok: true, mode: "local", memberId: localMemberId, capacity });
  }

  const { data: lead, error: leadError } = await admin
    .from("leads")
    .select("id,status,converted_member_id,full_name,phone,email,source")
    .eq("id", leadId)
    .eq("business_id", businessId)
    .maybeSingle();
  if (leadError) {
    const safe = logAndBuildSafeError("api/business/leads/convert:load", leadError, "Could not load lead.");
    return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 500 });
  }
  if (!lead) return noStoreJson({ error: "Lead not found or access denied." }, { status: 404 });

  if (lead.converted_member_id) {
    const { data: existingMember } = await admin
      .from("members")
      .select("id")
      .eq("id", lead.converted_member_id)
      .eq("business_id", businessId)
      .maybeSingle();
    if (existingMember) {
      return noStoreJson({ ok: true, mode: "database", memberId: existingMember.id, alreadyConverted: true });
    }
    return noStoreJson({ error: "This lead's linked member could not be found." }, { status: 409 });
  }
  if (lead.status === "converted") {
    return noStoreJson({ error: "This lead is already marked converted. Refresh before continuing." }, { status: 409 });
  }

  const fullName = typeof body.full_name === "string" ? body.full_name.trim() : "";
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";
  if (!fullName || !phone || fullName.length > 120 || phone.length > 25) {
    return noStoreJson({ error: "Valid full name and mobile number are required." }, { status: 400 });
  }
  const email = typeof body.email === "string" ? body.email.trim() : "";
  if (email && (email.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    return noStoreJson({ error: "Please enter a valid email address." }, { status: 400 });
  }
  const planId = typeof body.planId === "string" ? body.planId : "";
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

  const discount = Number(body.discount ?? 0);
  const paidInput = Number(body.paidAmount ?? 0);
  if (!Number.isFinite(discount) || discount < 0 || !Number.isFinite(paidInput) || paidInput < 0) {
    return noStoreJson({ error: "Discount and payment amount must be valid non-negative numbers." }, { status: 400 });
  }
  const paymentMode =
    typeof body.paymentMode === "string" && PAYMENT_MODES.has(body.paymentMode)
      ? body.paymentMode
      : "upi";
  const timezone = auth.context?.business?.timezone || DEFAULT_BUSINESS_TIMEZONE;
  const startDate = getBusinessLocalDateString(new Date(), timezone);
  const endDate = addIsoDays(startDate, Number(plan.duration_days));
  const graceDays = auth.context?.business?.grace_period_enabled
    ? normalizeGracePeriodDays(
        auth.context.business.grace_period_days ?? DEFAULT_GRACE_PERIOD_DAYS
      )
    : 0;
  if (graceDays === null) {
    return noStoreJson({ error: "Grace Period duration is invalid." }, { status: 500 });
  }
  const graceUntilDate = addCalendarDaysToIsoDate(endDate, graceDays);
  const finalAmount = Math.max(0, Number(plan.price) - discount);
  const paidAmount = Math.min(paidInput, finalAmount);
  const balanceAmount = Math.max(0, finalAmount - paidAmount);

  const { data: usedCodes, error: codesError } = await admin
    .from("members")
    .select("member_code")
    .eq("business_id", businessId);
  if (codesError) {
    const safe = logAndBuildSafeError("api/business/leads/convert:codes", codesError, "Could not create member.");
    return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 500 });
  }
  const existingCodes = new Set((usedCodes || []).map((row) => String(row.member_code)));
  let suffix = 101;
  while (existingCodes.has(`M-${suffix}`)) suffix += 1;
  const memberCode = `M-${suffix}`;
  const { data: member, error: memberError } = await admin
    .from("members")
    .insert({
      business_id: businessId,
      member_code: memberCode,
      full_name: fullName,
      phone,
      email: email || null,
      gender:
        body.gender === "male" || body.gender === "female" || body.gender === "other"
          ? body.gender
          : null,
      join_date: startDate,
      status: "active",
      notes: typeof body.notes === "string" ? body.notes.trim().slice(0, 2000) || null : null,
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
    const safe = logAndBuildSafeError("api/business/leads/convert:member", memberError, "Could not create member.");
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
      discount,
      final_amount: finalAmount,
      paid_amount: paidAmount,
      balance_amount: balanceAmount,
      status: "active",
      action_type: "initial",
      notes: typeof body.notes === "string" ? body.notes.trim().slice(0, 2000) || null : null,
    })
    .select("id")
    .single();
  if (membershipError || !membership) {
    const { error: cleanupError } = await admin
      .from("members")
      .delete()
      .eq("id", member.id)
      .eq("business_id", businessId);
    if (cleanupError) console.error("Converted member cleanup failed after membership insert error", cleanupError);
    const safe = logAndBuildSafeError("api/business/leads/convert:membership", membershipError, "Could not create membership.");
    return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 400 });
  }

  let paymentId: string | null = null;
  if (paidAmount > 0) {
    const { data: payment, error: paymentError } = await admin
      .from("member_payments")
      .insert({
        business_id: businessId,
        membership_id: membership.id,
        member_id: member.id,
        amount: paidAmount,
        payment_mode: paymentMode,
        transaction_ref: `${paymentMode.toUpperCase()}-${crypto.randomUUID().slice(0, 8)}`,
        status: balanceAmount === 0 ? "paid" : "partial",
        notes: "Initial payment upon lead conversion",
      })
      .select("id")
      .single();
    if (paymentError || !payment) {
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
        console.error("Lead conversion cleanup failed after payment insert error", {
          membershipCleanupError,
          memberCleanupError,
        });
      }
      const safe = logAndBuildSafeError("api/business/leads/convert:payment", paymentError, "Could not record initial payment.");
      return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 400 });
    }
    paymentId = String(payment.id);
  }

  const { data: convertedLead, error: conversionError } = await admin
    .from("leads")
    .update({ status: "converted", converted_member_id: member.id })
    .eq("id", leadId)
    .eq("business_id", businessId)
    .eq("status", lead.status)
    .is("converted_member_id", null)
    .select("id")
    .maybeSingle();
  if (conversionError || !convertedLead) {
    if (paymentId) {
      const { error: paymentCleanupError } = await admin
        .from("member_payments")
        .delete()
        .eq("id", paymentId)
        .eq("business_id", businessId);
      if (paymentCleanupError) console.error("Lead conversion payment cleanup failed", paymentCleanupError);
    }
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
      console.error("Lead conversion cleanup failed after lead update error", {
        membershipCleanupError,
        memberCleanupError,
      });
    }
    if (conversionError) {
      const safe = logAndBuildSafeError("api/business/leads/convert:lead", conversionError, "Could not mark lead converted.");
      return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 400 });
    }
    return noStoreJson({ error: "Lead status changed during conversion. Refresh and try again." }, { status: 409 });
  }

  if (paymentId && paidAmount > 0) {
    await emitBusinessPaymentRecordedNotification({
      businessId,
      paymentId,
      memberId: member.id,
      memberName: fullName,
      amount: paidAmount,
      currency: auth.context?.business?.currency || "INR",
      paymentMode,
      dataSource: "manual",
    }).catch(() => undefined);
  }
  invalidateNotificationSyncCache("business_admin", businessId);

  const { error: activityError } = await admin.from("activity_logs").insert({
    business_id: businessId,
    user_name: auth.context?.fullName || auth.context?.email || "Business Admin",
    entity_type: "member",
    entity_id: member.id,
    action: "Lead Converted",
    description: `Converted ${fullName} (${memberCode}) from lead ${leadId} to ${plan.name}`,
  });
  if (activityError) console.error("Lead conversion activity log could not be saved", activityError);

  const capacity = await getSingleBusinessCapacitySummary(businessId, capacityHint);
  return noStoreJson(
    { ok: true, mode: "database", memberId: member.id, membershipId: membership.id, paymentId, capacity },
    { status: 201 }
  );
  });
}
