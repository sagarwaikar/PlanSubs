import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import { listAdminSaasPlans, saveAdminSaasPlan } from "@/lib/admin-server";
import { normalizePlanMaxMembers } from "@/lib/member-capacity";
import {
  noStoreJson,
  readJsonBodyWithLimit,
  verifySameOriginRequest,
} from "@/lib/security";
import type { SaaSBillingCycle } from "@/types";

const VALID_CYCLES: SaaSBillingCycle[] = [
  "monthly",
  "quarterly",
  "half_yearly",
  "annual",
  "custom",
];

export async function GET() {
  const auth = await requireApiRole("super_admin");
  if (auth.response) return auth.response;

  const plans = await listAdminSaasPlans();
  return noStoreJson({ plans });
}

export async function POST(request: NextRequest) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const auth = await requireApiRole("super_admin");
  if (auth.response) return auth.response;

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 16_384);
  if (!parsed.ok) {
    return noStoreJson({ error: parsed.error }, { status: parsed.status });
  }
  const body = parsed.data;

  const price = Number(body.price);
  const rawMaxMembers = body.max_members;
  const isUnlimitedRequest =
    rawMaxMembers === null ||
    rawMaxMembers === "" ||
    (typeof rawMaxMembers === "string" && rawMaxMembers.trim().toLowerCase() === "unlimited");
  const maxMembers = isUnlimitedRequest ? null : normalizePlanMaxMembers(rawMaxMembers);
  if (!Number.isFinite(price) || price < 0 || price > 10_000_000) {
    return noStoreJson({ error: "Plan price must be a valid non-negative number." }, { status: 400 });
  }
  if (!isUnlimitedRequest && (maxMembers === null || maxMembers < 1 || maxMembers > 1_000_000)) {
    return noStoreJson({ error: "Max members must be between 1 and 1,000,000, or left unlimited." }, { status: 400 });
  }

  const durationDays =
    typeof body.duration_days === "number" &&
    Number.isFinite(body.duration_days) &&
    body.duration_days >= 1 &&
    body.duration_days <= 1825
      ? Math.round(body.duration_days)
      : undefined;

  const cycle =
    typeof body.billing_cycle === "string" &&
    VALID_CYCLES.includes(body.billing_cycle as SaaSBillingCycle)
      ? (body.billing_cycle as SaaSBillingCycle)
      : "monthly";

  const result = await saveAdminSaasPlan({
    id: typeof body.id === "string" ? body.id.trim() : undefined,
    name: typeof body.name === "string" ? body.name.trim().slice(0, 80) : "",
    price,
    billing_cycle: cycle,
    custom_cycle_label:
      typeof body.custom_cycle_label === "string"
        ? body.custom_cycle_label.trim().slice(0, 60)
        : undefined,
    duration_days: durationDays,
    max_members: maxMembers,
    is_popular: Boolean(body.is_popular),
    is_active: body.is_active !== false,
    features: Array.isArray(body.features)
      ? body.features
          .filter((f): f is string => typeof f === "string" && f.trim().length > 0)
          .slice(0, 20)
          .map((f) => f.trim().slice(0, 120))
      : [],
    actorName: auth.context?.fullName || auth.context?.email || "Platform Super Admin",
  });

  if (!result.ok) {
    return noStoreJson({ error: result.error }, { status: result.statusCode });
  }
  return noStoreJson({ plan: result.plan }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  return POST(request);
}
