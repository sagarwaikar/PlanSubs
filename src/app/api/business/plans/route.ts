import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import { isMysqlConfigured } from "@/lib/db";
import { mysqlListMembershipPlans, mysqlSaveMembershipPlan } from "@/lib/mysql-business-server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  allowLocalFallback,
  noStoreJson,
  readJsonBodyWithLimit,
  verifySameOriginRequest,
} from "@/lib/security";

export async function GET() {
  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;
  const businessId = auth.context?.businessId;
  if (!businessId) {
    return noStoreJson({ error: "Business workspace not found." }, { status: 403 });
  }

  if (isMysqlConfigured()) {
    const plans = await mysqlListMembershipPlans(businessId);
    return noStoreJson({ ok: true, mode: "database", plans });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    if (!allowLocalFallback()) {
      return noStoreJson({ error: "Database service unavailable." }, { status: 503 });
    }
    return noStoreJson({ ok: true, mode: "local", plans: [] });
  }

  const { data, error } = await admin
    .from("membership_plans")
    .select("*")
    .eq("business_id", businessId)
    .order("created_at", { ascending: true });
  if (error) {
    return noStoreJson({ error: "Could not load membership plans." }, { status: 500 });
  }
  return noStoreJson({ ok: true, mode: "database", plans: data ?? [] });
}

export async function POST(request: NextRequest) {
  const origin = verifySameOriginRequest(request);
  if (!origin.ok) return origin.response;

  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;
  const businessId = auth.context?.businessId;
  if (!businessId) {
    return noStoreJson({ error: "Business workspace not found." }, { status: 403 });
  }

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 16_384);
  if (!parsed.ok) return noStoreJson({ error: parsed.error }, { status: parsed.status });
  const body = parsed.data;

  const planId = typeof body.id === "string" && body.id.trim() ? body.id.trim() : undefined;
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 120) : undefined;
  const durationDays =
    body.duration_days !== undefined ? Math.round(Number(body.duration_days)) : undefined;
  const price = body.price !== undefined ? Number(body.price) : undefined;
  const gracePeriodDays =
    body.grace_period_days !== undefined
      ? Math.max(0, Math.min(90, Math.round(Number(body.grace_period_days))))
      : undefined;
  const rawDescription =
    typeof body.description === "string" ? body.description.replace(/\r\n/g, "\n") : undefined;
  if (rawDescription !== undefined && rawDescription.length > 1000) {
    return noStoreJson(
      { error: "Plan description must be 1,000 characters or fewer." },
      { status: 400 }
    );
  }
  const description = rawDescription;
  const isActive = typeof body.is_active === "boolean" ? body.is_active : undefined;

  if (durationDays !== undefined && (!Number.isFinite(durationDays) || durationDays < 1 || durationDays > 3650)) {
    return noStoreJson({ error: "Plan duration must be between 1 and 3,650 days." }, { status: 400 });
  }
  if (price !== undefined && (!Number.isFinite(price) || price <= 0 || price > 10_000_000)) {
    return noStoreJson({ error: "Plan price must be a positive number." }, { status: 400 });
  }

  const actorName = auth.context?.fullName || auth.context?.email || "Business Admin";

  if (isMysqlConfigured()) {
    const result = await mysqlSaveMembershipPlan({
      businessId,
      actorName,
      planId,
      name,
      durationDays,
      price,
      gracePeriodDays,
      description,
      isActive,
    });
    if (!result.ok) return noStoreJson({ error: result.error }, { status: result.statusCode });
    return noStoreJson({ ok: true, mode: "database", plan: result.plan }, { status: planId ? 200 : 201 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    if (!allowLocalFallback()) {
      return noStoreJson({ error: "Database service unavailable." }, { status: 503 });
    }
    return noStoreJson({ ok: true, mode: "local" });
  }

  if (planId) {
    const updates: Record<string, unknown> = {};
    if (name !== undefined) updates.name = name;
    if (durationDays !== undefined) updates.duration_days = durationDays;
    if (price !== undefined) updates.price = price;
    if (gracePeriodDays !== undefined) updates.grace_period_days = gracePeriodDays;
    if (description !== undefined) updates.description = description.trim() || null;
    if (isActive !== undefined) updates.is_active = isActive;

    const { data, error } = await admin
      .from("membership_plans")
      .update(updates)
      .eq("id", planId)
      .eq("business_id", businessId)
      .select("*")
      .maybeSingle();
    if (error || !data) {
      return noStoreJson({ error: "Membership plan could not be updated." }, { status: 404 });
    }
    return noStoreJson({ ok: true, mode: "database", plan: data });
  }

  if (!name || !durationDays || !price) {
    return noStoreJson({ error: "Plan name, duration days, and price are required." }, { status: 400 });
  }

  const { data, error } = await admin
    .from("membership_plans")
    .insert({
      business_id: businessId,
      name,
      duration_days: durationDays,
      price,
      grace_period_days: gracePeriodDays ?? 3,
      description: description?.trim() || null,
      is_active: isActive !== false,
    })
    .select("*")
    .single();
  if (error || !data) {
    return noStoreJson({ error: "Could not create membership plan." }, { status: 500 });
  }
  return noStoreJson({ ok: true, mode: "database", plan: data }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  return POST(request);
}
