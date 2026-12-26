import { NextRequest } from "next/server";
import crypto from "node:crypto";
import { requireApiRole } from "@/lib/supabase/auth";
import { isMysqlConfigured } from "@/lib/db";
import { mysqlPerformMemberOperation } from "@/lib/mysql-business-server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { DEFAULT_BUSINESS_TIMEZONE, getBusinessLocalDateString } from "@/lib/attendance-utils";
import {
  addCalendarDaysToIsoDate,
  DEFAULT_GRACE_PERIOD_DAYS,
  normalizeGracePeriodDays,
} from "@/lib/membership-grace-period";
import {
  isStrictCalendarDate,
  logAndBuildSafeError,
  noStoreJson,
  readJsonBodyWithLimit,
  verifySameOriginRequest,
} from "@/lib/security";
import {
  emitBusinessPaymentRecordedNotification,
  invalidateNotificationSyncCache,
} from "@/lib/notifications-server";

const PAYMENT_MODES = new Set(["cash", "upi", "manual", "other", "razorpay"]);

function addIsoDays(date: string, days: number) {
  const result = new Date(`${date}T00:00:00.000Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

async function writeActivity(
  admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>,
  businessId: string,
  memberId: string,
  actorName: string,
  entityType: "payment" | "renewal" | "followup",
  entityId: string,
  action: string,
  description: string
) {
  const { error } = await admin.from("activity_logs").insert({
    business_id: businessId,
    user_name: actorName,
    entity_type: entityType,
    entity_id: entityId,
    action,
    description,
  });
  if (error) console.error("Member activity log could not be saved", error);
}

export async function POST(
  request: NextRequest,
  context: RouteContext<"/api/business/members/[id]/operations">
) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;
  const businessId = auth.context?.businessId;
  if (!businessId) return noStoreJson({ error: "Business workspace not found." }, { status: 403 });

  const { id: memberId } = await context.params;
  if (!memberId || memberId.length > 64) {
    return noStoreJson({ error: "Valid Member ID is required." }, { status: 400 });
  }
  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 65_536);
  if (!parsed.ok) return noStoreJson({ error: parsed.error }, { status: parsed.status });
  const body = parsed.data;
  const operation = typeof body.operation === "string" ? body.operation : "";
  if (operation === "extend") {
    return noStoreJson(
      { error: "Extend Membership is no longer available." },
      { status: 410 }
    );
  }

  if (isMysqlConfigured()) {
    const result = await mysqlPerformMemberOperation({
      businessId,
      memberId,
      actorUserId: auth.context?.userId || null,
      actorName: auth.context?.fullName || auth.context?.email || "Business Admin",
      business: auth.context?.business,
      body,
    });
    if (!result.ok) {
      return noStoreJson({ error: result.error }, { status: result.statusCode });
    }
    return noStoreJson(
      {
        ok: true,
        mode: result.mode,
        ...("followupId" in result && result.followupId ? { followupId: result.followupId } : {}),
        ...("membershipId" in result && result.membershipId ? { membershipId: result.membershipId } : {}),
        ...("paymentId" in result && result.paymentId !== undefined ? { paymentId: result.paymentId } : {}),
        ...("payment" in result && result.payment ? { payment: result.payment } : {}),
      },
      { status: result.statusCode }
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    if (
      (operation === "record_payment" || operation === "renew" || operation === "plan_change") &&
      Number(body.amount ?? body.paidAmount ?? 0) > 0
    ) {
      const localPaid = Number(body.amount ?? body.paidAmount ?? 0);
      if (Number.isFinite(localPaid) && localPaid > 0) {
        const localMemberName =
          typeof body.memberName === "string" && body.memberName.trim()
            ? body.memberName.trim()
            : "Member";
        await emitBusinessPaymentRecordedNotification({
          businessId,
          paymentId: `local-pay-${crypto.randomUUID()}`,
          memberId,
          memberName: localMemberName,
          amount: localPaid,
          currency: auth.context?.business?.currency || "INR",
          paymentMode: typeof body.paymentMode === "string" ? body.paymentMode : "upi",
          dataSource: "manual",
        }).catch(() => undefined);
      }
    }
    invalidateNotificationSyncCache("business_admin", businessId);
    return noStoreJson({ ok: true, mode: "local" });
  }

  const { data: member, error: memberError } = await admin
    .from("members")
    .select("id,business_id,member_code,full_name,status")
    .eq("id", memberId)
    .eq("business_id", businessId)
    .maybeSingle();
  if (memberError) {
    const safe = logAndBuildSafeError("api/business/members/operations:member", memberError, "Could not load member.");
    return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 500 });
  }
  if (!member) return noStoreJson({ error: "Member not found or access denied." }, { status: 404 });

  const actorName = auth.context?.fullName || auth.context?.email || "Business Admin";

  if (operation === "add_followup") {
    const note = typeof body.note === "string" ? body.note.trim() : "";
    const rawFollowupDate = typeof body.followupDate === "string" ? body.followupDate.trim() : "";
    if (rawFollowupDate && !isStrictCalendarDate(rawFollowupDate)) {
      return noStoreJson({ error: "Follow-up date must be a valid YYYY-MM-DD date." }, { status: 400 });
    }
    const followupDate = rawFollowupDate || null;
    if (!note || note.length > 2000) {
      return noStoreJson({ error: "Enter a follow-up note of up to 2,000 characters." }, { status: 400 });
    }
    const { data, error } = await admin
      .from("member_followups")
      .insert({
        business_id: businessId,
        member_id: memberId,
        note,
        followup_date: followupDate,
        status: "pending",
        recorded_by_user_id: auth.context?.userId || null,
        recorded_by_name: actorName,
      })
      .select("*")
      .single();
    if (error || !data) {
      const safe = logAndBuildSafeError("api/business/members/operations:add-followup", error, "Could not save follow-up.");
      return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 400 });
    }
    await writeActivity(admin, businessId, memberId, actorName, "followup", data.id, "Follow-up Added", note);
    return noStoreJson({ ok: true, mode: "database", followupId: data.id }, { status: 201 });
  }

  if (operation === "toggle_followup") {
    const followupId = typeof body.followupId === "string" ? body.followupId : "";
    if (!followupId) return noStoreJson({ error: "Follow-up ID is required." }, { status: 400 });
    const { data: followup, error: followupError } = await admin
      .from("member_followups")
      .select("id,status,note")
      .eq("id", followupId)
      .eq("member_id", memberId)
      .eq("business_id", businessId)
      .maybeSingle();
    if (followupError || !followup) {
      return noStoreJson({ error: "Follow-up not found or access denied." }, { status: 404 });
    }
    const nextStatus = followup.status === "completed" ? "pending" : "completed";
    const { error } = await admin
      .from("member_followups")
      .update({ status: nextStatus, updated_at: new Date().toISOString() })
      .eq("id", followupId)
      .eq("member_id", memberId)
      .eq("business_id", businessId);
    if (error) {
      const safe = logAndBuildSafeError("api/business/members/operations:toggle-followup", error, "Could not update follow-up.");
      return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 400 });
    }
    await writeActivity(
      admin,
      businessId,
      memberId,
      actorName,
      "followup",
      followupId,
      nextStatus === "completed" ? "Follow-up Completed" : "Follow-up Reopened",
      String(followup.note || "")
    );
    return noStoreJson({ ok: true, mode: "database" });
  }

  const timezone = auth.context?.business?.timezone || DEFAULT_BUSINESS_TIMEZONE;
  const today = getBusinessLocalDateString(new Date(), timezone);

  if (operation === "renewal" || operation === "plan_change") {
    const { data: activePause, error: pauseLookupError } = await admin
      .from("membership_pauses")
      .select("id")
      .eq("business_id", businessId)
      .eq("member_id", memberId)
      .eq("status", "paused")
      .limit(1)
      .maybeSingle();
    if (pauseLookupError) {
      const safe = logAndBuildSafeError(
        "api/business/members/operations:active-pause",
        pauseLookupError,
        "Could not verify membership pause status."
      );
      return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 500 });
    }
    if (activePause) {
      return noStoreJson(
        { error: "Resume the paused membership before renewing or changing its plan." },
        { status: 409 }
      );
    }

    const { data: previousMembership, error: previousError } = await admin
      .from("memberships")
      .select("*")
      .eq("member_id", memberId)
      .eq("business_id", businessId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (previousError) {
      const safe = logAndBuildSafeError("api/business/members/operations:history", previousError, "Could not load membership history.");
      return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 500 });
    }

    let plan: { id: string; name: string; duration_days: number; price: number } | null = null;
    let startDate: string;
    let durationDays: number;
    let planFee: number;
    let actionType: "renewal" | "plan_change";
    let planName: string;
    {
      const planId = typeof body.planId === "string" ? body.planId : "";
      if (!planId) return noStoreJson({ error: "Select a membership plan." }, { status: 400 });
      const { data: selectedPlan, error: planError } = await admin
        .from("membership_plans")
        .select("id,name,duration_days,price,is_active")
        .eq("id", planId)
        .eq("business_id", businessId)
        .maybeSingle();
      if (planError || !selectedPlan || !selectedPlan.is_active) {
        return noStoreJson({ error: "Selected membership plan is unavailable." }, { status: 400 });
      }
      plan = {
        id: selectedPlan.id,
        name: String(selectedPlan.name || ""),
        duration_days: Number(selectedPlan.duration_days),
        price: Number(selectedPlan.price),
      };
      const extendFromPreviousExpiry = body.extendFromPreviousExpiry !== false;
      const manualStartDate =
        typeof body.startDate === "string" ? body.startDate.trim() : "";
      if (manualStartDate) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(manualStartDate)) {
          return noStoreJson({ error: "Renewal start date must use YYYY-MM-DD." }, { status: 400 });
        }
        const parsed = new Date(`${manualStartDate}T00:00:00.000Z`);
        if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== manualStartDate) {
          return noStoreJson({ error: "Enter a valid renewal start date." }, { status: 400 });
        }
        startDate = manualStartDate;
      } else if (
        extendFromPreviousExpiry &&
        previousMembership?.end_date &&
        String(previousMembership.end_date) >= today
      ) {
        startDate = addIsoDays(String(previousMembership.end_date), 1);
      } else {
        startDate = today;
      }
      durationDays = plan.duration_days;
      planFee = plan.price;
      planName = plan.name;
      actionType = operation;
    }

    const discount = Number(body.discount ?? 0);
    const paidInput = Number(body.paidAmount ?? 0);
    const paymentMode =
      typeof body.paymentMode === "string" && PAYMENT_MODES.has(body.paymentMode)
        ? body.paymentMode
        : "upi";
    if (!Number.isFinite(discount) || discount < 0 || !Number.isFinite(paidInput) || paidInput < 0) {
      return noStoreJson({ error: "Discount and payment amount must be valid non-negative numbers." }, { status: 400 });
    }
    const finalAmount = Math.max(0, planFee - discount);
    const paidAmount = Math.min(paidInput, finalAmount);
    const balanceAmount = Math.max(0, finalAmount - paidAmount);
    const endDate = addIsoDays(startDate, durationDays);
    const graceDays = auth.context?.business?.grace_period_enabled
      ? normalizeGracePeriodDays(
          auth.context.business.grace_period_days ?? DEFAULT_GRACE_PERIOD_DAYS
        )
      : 0;
    if (graceDays === null) {
      return noStoreJson({ error: "Grace Period duration is invalid." }, { status: 500 });
    }
    const graceUntilDate = addCalendarDaysToIsoDate(endDate, graceDays);
    const nextStatus = startDate > today ? "upcoming" : "active";
    const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 2000) || null : null;

    const { data: newMembership, error: insertError } = await admin
      .from("memberships")
      .insert({
        business_id: businessId,
        member_id: memberId,
        plan_id: plan.id,
        start_date: startDate,
        end_date: endDate,
        grace_until_date: graceUntilDate,
        plan_fee: planFee,
        discount,
        final_amount: finalAmount,
        paid_amount: paidAmount,
        balance_amount: balanceAmount,
        status: nextStatus,
        action_type: actionType,
        notes,
      })
      .select("id")
      .single();
    if (insertError || !newMembership) {
      const safe = logAndBuildSafeError("api/business/members/operations:new-membership", insertError, "Could not create membership history.");
      return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 400 });
    }

    let paymentId: string | null = null;
    if (paidAmount > 0) {
      const { data: payment, error: paymentError } = await admin
        .from("member_payments")
        .insert({
          business_id: businessId,
          membership_id: newMembership.id,
          member_id: memberId,
          amount: paidAmount,
          payment_mode: paymentMode,
          transaction_ref: `${paymentMode.toUpperCase()}-${crypto.randomUUID().slice(0, 8)}`,
          status: balanceAmount === 0 ? "paid" : "partial",
          notes: notes || `${actionType.replace("_", " ")} payment (${planName})`,
        })
        .select("id")
        .single();
      if (paymentError || !payment) {
        const { error: cleanupError } = await admin
          .from("memberships")
          .delete()
          .eq("id", newMembership.id)
          .eq("business_id", businessId);
        if (cleanupError) console.error("Membership cleanup failed after payment insert error", cleanupError);
        const safe = logAndBuildSafeError("api/business/members/operations:payment", paymentError, "Could not record membership payment.");
        return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 400 });
      }
      paymentId = String(payment.id);
    }

    if (previousMembership) {
      let archiveQuery = admin
        .from("memberships")
        .update({ status: "renewed", renewed_into_id: newMembership.id })
        .eq("id", previousMembership.id)
        .eq("business_id", businessId)
        .eq("status", previousMembership.status);
      archiveQuery = previousMembership.renewed_into_id
        ? archiveQuery.eq("renewed_into_id", previousMembership.renewed_into_id)
        : archiveQuery.is("renewed_into_id", null);
      const { data: archivedMembership, error: archiveError } = await archiveQuery
        .select("id")
        .maybeSingle();
      if (archiveError || !archivedMembership) {
        if (paymentId) {
          const { error: paymentCleanupError } = await admin
            .from("member_payments")
            .delete()
            .eq("id", paymentId)
            .eq("business_id", businessId);
          if (paymentCleanupError) console.error("New membership payment cleanup failed after renewal conflict", paymentCleanupError);
        }
        const { error: membershipCleanupError } = await admin
          .from("memberships")
          .delete()
          .eq("id", newMembership.id)
          .eq("business_id", businessId);
        if (membershipCleanupError) console.error("New membership cleanup failed after renewal conflict", membershipCleanupError);
        if (archiveError) {
          const safe = logAndBuildSafeError("api/business/members/operations:archive", archiveError, "Could not archive prior membership history.");
          return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 400 });
        }
        return noStoreJson(
          { error: "Membership history changed while renewing. Refresh and try again." },
          { status: 409 }
        );
      }
    }

    const { error: memberUpdateError } = await admin
      .from("members")
      .update({ status: nextStatus })
      .eq("id", memberId)
      .eq("business_id", businessId);
    if (memberUpdateError) {
      if (previousMembership) {
        const { error: archiveRollbackError } = await admin
          .from("memberships")
          .update({ status: previousMembership.status, renewed_into_id: previousMembership.renewed_into_id })
          .eq("id", previousMembership.id)
          .eq("business_id", businessId)
          .eq("renewed_into_id", newMembership.id);
        if (archiveRollbackError) console.error("Prior membership rollback failed after member update error", archiveRollbackError);
      }
      if (paymentId) {
        const { error: paymentCleanupError } = await admin
          .from("member_payments")
          .delete()
          .eq("id", paymentId)
          .eq("business_id", businessId);
        if (paymentCleanupError) console.error("New membership payment cleanup failed after member update error", paymentCleanupError);
      }
      const { error: membershipCleanupError } = await admin
        .from("memberships")
        .delete()
        .eq("id", newMembership.id)
        .eq("business_id", businessId);
      if (membershipCleanupError) console.error("New membership cleanup failed after member update error", membershipCleanupError);
      const safe = logAndBuildSafeError("api/business/members/operations:member-status", memberUpdateError, "Could not update member status.");
      return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 400 });
    }

    const action = actionType === "plan_change" ? "Plan Changed" : "Membership Renewed";
    if (paymentId && paidAmount > 0) {
      await emitBusinessPaymentRecordedNotification({
        businessId,
        paymentId,
        memberId,
        memberName: String(member.full_name || "Member"),
        amount: paidAmount,
        currency: auth.context?.business?.currency || "INR",
        paymentMode,
        dataSource: "manual",
      }).catch(() => undefined);
    }
    invalidateNotificationSyncCache("business_admin", businessId);
    await writeActivity(
      admin,
      businessId,
      memberId,
      actorName,
      "renewal",
      String(newMembership.id),
      action,
      `${member.full_name}: ${planName}, ${startDate} to ${endDate}${typeof body.startDate === "string" && body.startDate.trim() ? ` (manual start date override: ${body.startDate.trim()})` : ""}`
    );
    return noStoreJson({ ok: true, mode: "database", membershipId: newMembership.id, paymentId });
  }

  if (operation === "record_payment") {
    const membershipId = typeof body.membershipId === "string" ? body.membershipId : "";
    const requestedAmount = Number(body.amount);
    const paymentMode =
      typeof body.paymentMode === "string" && PAYMENT_MODES.has(body.paymentMode)
        ? body.paymentMode
        : "upi";
    if (!membershipId || !Number.isFinite(requestedAmount) || requestedAmount <= 0) {
      return noStoreJson({ error: "Select a membership and enter a valid payment amount." }, { status: 400 });
    }
    const { data: membership, error: membershipError } = await admin
      .from("memberships")
      .select("id,paid_amount,balance_amount,final_amount")
      .eq("id", membershipId)
      .eq("member_id", memberId)
      .eq("business_id", businessId)
      .maybeSingle();
    if (membershipError || !membership) {
      return noStoreJson({ error: "Membership not found or access denied." }, { status: 404 });
    }
    if (requestedAmount > Number(membership.balance_amount || 0)) {
      return noStoreJson(
        { error: `Payment amount exceeds the selected charge outstanding balance of ${Number(membership.balance_amount || 0)}.` },
        { status: 400 }
      );
    }
    const paymentAmount = requestedAmount;
    if (paymentAmount <= 0) return noStoreJson({ error: "This membership has no balance due." }, { status: 400 });
    const previousPaid = Number(membership.paid_amount || 0);
    const nextPaid = previousPaid + paymentAmount;
    const nextBalance = Math.max(0, Number(membership.final_amount) - nextPaid);
    const { data: updatedMembership, error: balanceError } = await admin
      .from("memberships")
      .update({ paid_amount: nextPaid, balance_amount: nextBalance })
      .eq("id", membershipId)
      .eq("business_id", businessId)
      .eq("paid_amount", previousPaid)
      .select("id")
      .maybeSingle();
    if (balanceError || !updatedMembership) {
      return noStoreJson({ error: "The balance changed while recording payment. Refresh and try again." }, { status: 409 });
    }

    const { data: payment, error: paymentError } = await admin
      .from("member_payments")
      .insert({
        business_id: businessId,
        membership_id: membershipId,
        member_id: memberId,
        amount: paymentAmount,
        payment_mode: paymentMode,
        transaction_ref:
          (typeof body.transactionRef === "string" && body.transactionRef.trim().slice(0, 120)) ||
          `${paymentMode.toUpperCase()}-${crypto.randomUUID().slice(0, 8)}`,
        status: nextBalance === 0 ? "paid" : "partial",
        notes: typeof body.notes === "string" ? body.notes.trim().slice(0, 2000) || null : null,
      })
      .select("*")
      .single();
    if (paymentError || !payment) {
      const { error: rollbackError } = await admin
        .from("memberships")
        .update({ paid_amount: previousPaid, balance_amount: membership.balance_amount })
        .eq("id", membershipId)
        .eq("business_id", businessId)
        .eq("paid_amount", nextPaid);
      if (rollbackError) console.error("Payment balance rollback failed after ledger insert error", rollbackError);
      const safe = logAndBuildSafeError("api/business/members/operations:record-payment", paymentError, "Could not record payment.");
      return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 400 });
    }
    await emitBusinessPaymentRecordedNotification({
      businessId,
      paymentId: String(payment.id),
      memberId,
      memberName: String(member.full_name || "Member"),
      amount: paymentAmount,
      currency: auth.context?.business?.currency || "INR",
      paymentMode,
      dataSource: "manual",
    }).catch(() => undefined);
    invalidateNotificationSyncCache("business_admin", businessId);
    await writeActivity(
      admin,
      businessId,
      memberId,
      actorName,
      "payment",
      String(payment.id),
      `Collected ${paymentAmount}`,
      `Payment recorded for ${member.full_name} via ${paymentMode.toUpperCase()}`
    );
    return noStoreJson({ ok: true, mode: "database", paymentId: payment.id, payment });
  }

  return noStoreJson({ error: "Unsupported member operation." }, { status: 400 });
}
