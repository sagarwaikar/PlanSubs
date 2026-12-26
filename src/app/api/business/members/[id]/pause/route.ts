import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import { isMysqlConfigured } from "@/lib/db";
import {
  mysqlResumeMembershipPause,
  mysqlStartMembershipPause,
} from "@/lib/mysql-business-server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  DEFAULT_BUSINESS_TIMEZONE,
  getBusinessLocalDateString,
} from "@/lib/attendance-utils";
import {
  differenceInIsoDays,
  normalizeMembershipPauseSettings,
} from "@/lib/membership-pause";
import {
  endLocalMembershipPause,
  startLocalMembershipPause,
} from "@/lib/membership-pause-server";
import {
  logAndBuildSafeError,
  noStoreJson,
  readJsonBodyWithLimit,
  verifySameOriginRequest,
} from "@/lib/security";

function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export async function POST(
  request: NextRequest,
  context: RouteContext<"/api/business/members/[id]/pause">
) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;
  const ctx = auth.context!;
  const businessId = ctx.businessId;
  if (!businessId) return noStoreJson({ error: "Business workspace not found." }, { status: 403 });

  const { id: memberId } = await context.params;
  if (!memberId || memberId.length > 64) {
    return noStoreJson({ error: "Valid Member ID is required." }, { status: 400 });
  }

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 8_192);
  if (!parsed.ok) return noStoreJson({ error: parsed.error }, { status: parsed.status });
  const body = parsed.data;
  const operation = body.operation;
  const membershipId =
    typeof body.membershipId === "string" ? body.membershipId.trim() : "";
  if (!membershipId || membershipId.length > 64) {
    return noStoreJson({ error: "Valid membership ID is required." }, { status: 400 });
  }
  if (operation !== "pause" && operation !== "resume") {
    return noStoreJson({ error: "Unsupported membership pause operation." }, { status: 400 });
  }

  if (ctx.business?.membership_pause_enabled !== true) {
    return noStoreJson(
      { error: "Membership Pause is unavailable for this business. Contact your platform administrator." },
      { status: 403 }
    );
  }
  const settings = normalizeMembershipPauseSettings(ctx.business.membership_pause_settings);
  if (!settings?.enabled) {
    return noStoreJson(
      { error: "Membership Pause is disabled in Business Settings." },
      { status: 403 }
    );
  }

  const admin = createSupabaseAdminClient();
  const timezone = ctx.business?.timezone || DEFAULT_BUSINESS_TIMEZONE;
  const today = getBusinessLocalDateString(new Date(), timezone);
  const actorName = ctx.fullName || ctx.email || "Business Admin";

  if (operation === "resume") {
    if (isMysqlConfigured()) {
      const resumed = await mysqlResumeMembershipPause({
        businessId,
        memberId,
        membershipId,
        resumeDate: today,
        actorUserId: ctx.userId || null,
        actorName,
      });
      if (!resumed.ok) {
        return noStoreJson({ error: resumed.error }, { status: resumed.statusCode });
      }
      return noStoreJson({ ok: true, mode: "database", pause: resumed.pause });
    }
    if (!admin) {
      const resumed = endLocalMembershipPause({
        business_id: businessId,
        member_id: memberId,
        membership_id: membershipId,
      });
      if (!resumed) {
        return noStoreJson({ error: "No active pause was found for this membership." }, { status: 409 });
      }
      return noStoreJson({ ok: true, mode: "local" });
    }

    const { data, error } = await admin.rpc("resume_membership_pause", {
      p_business_id: businessId,
      p_member_id: memberId,
      p_membership_id: membershipId,
      p_resume_date: today,
      p_actor_user_id: ctx.userId,
      p_actor_name: actorName,
    });
    if (error || !data) {
      const expected = error?.message?.match(
        /Membership pause is not enabled for this business\.|No active pause was found for this membership\.|Resume date cannot be before the pause start date\.|Membership is not currently paused\.|Member not found or access denied\.|Actual pause duration exceeds the configured limit\.|This membership has reached its configured pause limit\.|Expiry adjustment exceeds the supported date range\./
      )?.[0];
      if (expected) {
        return noStoreJson({ error: expected }, { status: 409 });
      }
      const safe = logAndBuildSafeError(
        "api/business/members/pause:resume",
        error,
        "Could not resume this membership."
      );
      return noStoreJson(
        { error: safe.publicMessage, errorId: safe.errorId },
        { status: 500 }
      );
    }
    return noStoreJson({ ok: true, mode: "database", pause: data });
  }

  if (ctx.business?.membership_pause_enabled !== true) {
    return noStoreJson(
      { error: "Membership Pause is unavailable for this business. Contact your platform administrator." },
      { status: 403 }
    );
  }
  const expectedResumeDate =
    typeof body.expectedResumeDate === "string" && body.expectedResumeDate.trim()
      ? body.expectedResumeDate.trim()
      : null;
  if (expectedResumeDate && !isIsoDate(expectedResumeDate)) {
    return noStoreJson({ error: "Choose a valid expected resume date." }, { status: 400 });
  }
  if (expectedResumeDate) {
    const requestedDays = differenceInIsoDays(today, expectedResumeDate);
    if (requestedDays < 1 || requestedDays > settings.max_days_per_pause) {
      return noStoreJson(
        { error: `A pause must be between 1 and ${settings.max_days_per_pause} days.` },
        { status: 400 }
      );
    }
  }

  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (reason.length > 1000 || (settings.reason_required && !reason)) {
    return noStoreJson(
      { error: settings.reason_required ? "Enter a reason to pause this membership." : "Reason must be 1,000 characters or fewer." },
      { status: 400 }
    );
  }

  if (isMysqlConfigured()) {
    const started = await mysqlStartMembershipPause({
      businessId,
      memberId,
      membershipId,
      pauseStartDate: today,
      expectedResumeDate,
      reason: reason || null,
      actorUserId: ctx.userId || null,
      actorName,
    });
    if (!started.ok) {
      return noStoreJson({ error: started.error }, { status: started.statusCode });
    }
    return noStoreJson({ ok: true, mode: "database", pause: started.pause });
  }

  if (!admin) {
    const started = startLocalMembershipPause({
      business_id: businessId,
      member_id: memberId,
      membership_id: membershipId,
    });
    if (!started) {
      return noStoreJson(
        { error: "This member already has a paused membership." },
        { status: 409 }
      );
    }
    return noStoreJson({ ok: true, mode: "local" });
  }

  const { data: latestMembership, error: membershipError } = await admin
    .from("memberships")
    .select("id")
    .eq("member_id", memberId)
    .eq("business_id", businessId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (membershipError) {
    const safe = logAndBuildSafeError(
      "api/business/members/pause:latest-membership",
      membershipError,
      "Could not load the current membership."
    );
    return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 500 });
  }
  if (!latestMembership || latestMembership.id !== membershipId) {
    return noStoreJson(
      { error: "Only the member's current membership can be paused." },
      { status: 409 }
    );
  }

  const { data, error } = await admin.rpc("start_membership_pause", {
    p_business_id: businessId,
    p_member_id: memberId,
    p_membership_id: membershipId,
    p_pause_start_date: today,
    p_expected_resume_date: expectedResumeDate,
    p_reason: reason || null,
    p_actor_user_id: ctx.userId,
    p_actor_name: actorName,
  });
  if (error || !data) {
    const expected = error?.message?.match(
      /Membership pause is not enabled for this business\.|Requested pause duration is outside the configured limit\.|Member not found or access denied\.|Only a current, unexpired membership can be paused\.|This membership has reached its configured pause limit\.|A reason is required to pause this membership\./
    )?.[0];
    if (expected) {
      return noStoreJson({ error: expected }, { status: 409 });
    }
    const safe = logAndBuildSafeError(
      "api/business/members/pause:start",
      error,
      "Could not pause this membership."
    );
    return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 500 });
  }
  return noStoreJson({ ok: true, mode: "database", pause: data });
}
