import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import {
  listAdminBusinesses,
  listAdminSaasPlans,
  listAdminSubscriptions,
  processAdminRenewal,
} from "@/lib/admin-server";
import {
  isStrictCalendarDate,
  noStoreJson,
  readJsonBodyWithLimit,
  verifySameOriginRequest,
} from "@/lib/security";
import type { SaaSPayment } from "@/types";

export async function GET(request: NextRequest) {
  const auth = await requireApiRole("super_admin");
  if (auth.response) return auth.response;

  const businessId = request.nextUrl.searchParams.get("businessId") || undefined;
  const [businesses, subscriptions, plans] = await Promise.all([
    listAdminBusinesses(),
    listAdminSubscriptions(businessId),
    listAdminSaasPlans(),
  ]);

  return noStoreJson({ businesses, subscriptions, plans });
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

  const rawAmount = Number(body.amount ?? 0);
  if (!Number.isFinite(rawAmount) || rawAmount < 0 || rawAmount > 100_000_000) {
    return noStoreJson({ error: "Renewal amount must be a valid non-negative number." }, { status: 400 });
  }

  const startDate = typeof body.startDate === "string" ? body.startDate.trim() : "";
  const expiryDate = typeof body.expiryDate === "string" ? body.expiryDate.trim() : "";
  if (
    (startDate && !isStrictCalendarDate(startDate)) ||
    (expiryDate && !isStrictCalendarDate(expiryDate))
  ) {
    return noStoreJson({ error: "Invalid subscription date format (expected YYYY-MM-DD)." }, { status: 400 });
  }

  const actionType = body.actionType === "plan_change" ? "plan_change" : "renewal";
  const paymentMethod = (
    ["upi", "bank_transfer", "razorpay", "cash"].includes(String(body.paymentMethod))
      ? body.paymentMethod
      : "upi"
  ) as SaaSPayment["payment_method"];

  const result = await processAdminRenewal({
    businessId: typeof body.businessId === "string" ? body.businessId.trim() : "",
    planName: typeof body.planName === "string" ? body.planName.trim().slice(0, 80) : "Starter",
    startDate,
    expiryDate,
    amount: rawAmount,
    paymentMethod,
    referenceNo:
      typeof body.referenceNo === "string" ? body.referenceNo.trim().slice(0, 120) : undefined,
    recordPayment: body.recordPayment !== false,
    actionType,
    notes: typeof body.notes === "string" ? body.notes.trim().slice(0, 1000) : undefined,
    actorName: auth.context?.fullName || auth.context?.email || "Platform Super Admin",
  });

  if (!result.ok) {
    return noStoreJson({ error: result.error }, { status: result.statusCode });
  }

  return noStoreJson(
    { subscription: result.subscription, payment: result.payment },
    { status: 201 }
  );
}
