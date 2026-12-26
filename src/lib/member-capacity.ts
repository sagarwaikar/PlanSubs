import type { Member, MemberCapacityStatus, MemberCapacitySummary, SaaSPlan } from "@/types";

export const CAPACITY_WARNING_PERCENT = 80;
export const CAPACITY_UPGRADE_PERCENT = 90;

export function parsePositiveCapacityInt(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = typeof value === "number" ? value : Number(String(value).trim());
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 1) return null;
  return num;
}

export function normalizePlanMaxMembers(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "string" && value.trim().toLowerCase() === "unlimited") return null;
  const num = typeof value === "number" ? value : Number(String(value).trim());
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 1) return null;
  return num;
}

/**
 * Counts members belonging to a business according to MemSubs counting rules:
 * - Includes: active, upcoming, expiring_soon, grace_period, expired, inactive, paused
 * - Excludes: archived (lifecycle_status === "archived")
 * - Deduplicates by member id
 */
export function countBusinessMembersFromList(
  members: Array<Pick<Member, "id" | "business_id" | "lifecycle_status">>,
  businessId: string
): number {
  const seen = new Set<string>();
  for (const member of members) {
    if (member.business_id !== businessId) continue;
    if (member.lifecycle_status === "archived") continue;
    seen.add(member.id);
  }
  return seen.size;
}

/**
 * Precedence for effective member capacity:
 * 1. Authorised business-specific override, if configured
 * 2. Subscribed package member limit, if configured
 * 3. Unlimited (null), if no limit is configured
 */
export function resolveEffectiveMemberLimit(params: {
  overrideLimit?: number | null;
  plan?: Pick<SaaSPlan, "max_members"> | null;
  planMaxMembers?: number | null;
}): {
  memberLimit: number | null;
  isUnlimited: boolean;
  limitSource: "override" | "plan" | "unlimited";
  planLimit: number | null;
  overrideLimit: number | null;
} {
  const overrideLimit = parsePositiveCapacityInt(params.overrideLimit);
  const rawPlanLimit =
    params.plan !== undefined ? params.plan?.max_members : params.planMaxMembers;
  const planLimit = normalizePlanMaxMembers(rawPlanLimit);

  if (overrideLimit !== null) {
    return {
      memberLimit: overrideLimit,
      isUnlimited: false,
      limitSource: "override",
      planLimit,
      overrideLimit,
    };
  }

  if (planLimit !== null) {
    return {
      memberLimit: planLimit,
      isUnlimited: false,
      limitSource: "plan",
      planLimit,
      overrideLimit: null,
    };
  }

  return {
    memberLimit: null,
    isUnlimited: true,
    limitSource: "unlimited",
    planLimit: null,
    overrideLimit: null,
  };
}

export function buildMemberCapacitySummary(params: {
  memberCount: number | null;
  overrideLimit?: number | null;
  plan?: Pick<SaaSPlan, "max_members"> | null;
  planMaxMembers?: number | null;
  unavailable?: boolean;
}): MemberCapacitySummary {
  if (params.unavailable || params.memberCount === null || !Number.isFinite(params.memberCount)) {
    return {
      member_count: null,
      member_limit: null,
      is_unlimited: false,
      limit_source: "unavailable",
      plan_limit: null,
      override_limit: null,
      usage_percent: null,
      remaining: null,
      status: "unavailable",
      can_add_members: true,
    };
  }

  const memberCount = Math.max(0, Math.floor(params.memberCount));
  const resolved = resolveEffectiveMemberLimit({
    overrideLimit: params.overrideLimit,
    plan: params.plan,
    planMaxMembers: params.planMaxMembers,
  });

  if (resolved.isUnlimited || resolved.memberLimit === null) {
    return {
      member_count: memberCount,
      member_limit: null,
      is_unlimited: true,
      limit_source: resolved.limitSource,
      plan_limit: resolved.planLimit,
      override_limit: resolved.overrideLimit,
      usage_percent: null,
      remaining: null,
      status: "unlimited",
      can_add_members: true,
    };
  }

  const limit = resolved.memberLimit;
  const usagePercent = Math.round((memberCount / limit) * 1000) / 10;
  const remaining = Math.max(0, limit - memberCount);

  let status: MemberCapacityStatus = "ok";
  if (memberCount > limit) status = "exceeded";
  else if (memberCount === limit) status = "limit_reached";
  else if (usagePercent >= CAPACITY_UPGRADE_PERCENT) status = "upgrade_90";
  else if (usagePercent >= CAPACITY_WARNING_PERCENT) status = "warning_80";

  return {
    member_count: memberCount,
    member_limit: limit,
    is_unlimited: false,
    limit_source: resolved.limitSource,
    plan_limit: resolved.planLimit,
    override_limit: resolved.overrideLimit,
    usage_percent: usagePercent,
    remaining,
    status,
    can_add_members: memberCount < limit,
  };
}

export function checkCanAddMembers(
  summary: MemberCapacitySummary,
  additionalCount = 1
): { allowed: true } | { allowed: false; error: string } {
  const countToAdd = Math.max(1, Math.floor(additionalCount));
  if (summary.status === "unavailable" || summary.member_count === null) {
    return { allowed: true };
  }
  if (summary.is_unlimited || summary.member_limit === null) {
    return { allowed: true };
  }
  if (summary.member_count + countToAdd > summary.member_limit) {
    if (countToAdd === 1) {
      return {
        allowed: false,
        error: `Member capacity reached (${summary.member_count} / ${summary.member_limit}). This business cannot add new members on its current plan. Please contact the platform administrator to upgrade your package or increase capacity.`,
      };
    }
    const available = Math.max(0, summary.member_limit - summary.member_count);
    return {
      allowed: false,
      error: `Cannot add ${countToAdd} new members: this business has ${available} slot(s) remaining (${summary.member_count} / ${summary.member_limit}). Please reduce the batch or contact the platform administrator to upgrade capacity.`,
    };
  }
  return { allowed: true };
}

export function formatCapacityLimitLabel(summary?: Pick<MemberCapacitySummary, "is_unlimited" | "member_limit" | "status"> | null): string {
  if (!summary || summary.status === "unavailable") return "—";
  if (summary.is_unlimited || summary.member_limit === null) return "Unlimited";
  return String(summary.member_limit);
}
