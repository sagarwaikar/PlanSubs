import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import {
  listAdminPayments,
  recordAdminPayment,
  updateAdminPaymentStatus,
} from "@/lib/admin-server";
import {
  noStoreJson,
  readJsonBodyWithLimit,
  verifySameOriginRequest,
} from "@/lib/security";
import type { SaaSPayment } from "@/types";

const VALID_METHODS: SaaSPayment["payment_method"][] = [
  "upi",
  "bank_transfer",
  "razorpay",
  "cash",
];
const VALID_STATUSES: SaaSPayment["status"][] = ["completed", "pending", "failed"];

export async function GET(request: NextRequest) {
  const auth = await requireApiRole("super_admin");
  if (auth.response) return auth.response;

  const businessId = request.nextUrl.searchParams.get("businessId") || undefined;
  const payments = await listAdminPayments(businessId);
  return noStoreJson({ payments });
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

  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000_000) {
    return noStoreJson({ error: "Payment amount must be a valid positive number." }, { status: 400 });
  }

  let paidAt: string | undefined;
  if (typeof body.paidAt === "string" && body.paidAt.trim()) {
    const parsedTs = Date.parse(body.paidAt.trim());
    if (!Number.isFinite(parsedTs)) {
      return noStoreJson({ error: "Invalid payment date format." }, { status: 400 });
    }
    paidAt = new Date(parsedTs).toISOString();
  }

  const extendDays =
    typeof body.extendDays === "number" &&
    Number.isFinite(body.extendDays) &&
    body.extendDays > 0 &&
    body.extendDays <= 1825
      ? Math.round(body.extendDays)
      : undefined;

  const method =
    typeof body.paymentMethod === "string" &&
    VALID_METHODS.includes(body.paymentMethod as SaaSPayment["payment_method"])
      ? (body.paymentMethod as SaaSPayment["payment_method"])
      : "upi";
  const status =
    typeof body.status === "string" &&
    VALID_STATUSES.includes(body.status as SaaSPayment["status"])
      ? (body.status as SaaSPayment["status"])
      : "completed";

  const result = await recordAdminPayment({
    businessId: typeof body.businessId === "string" ? body.businessId.trim() : "",
    amount,
    paymentMethod: method,
    referenceNo:
      typeof body.referenceNo === "string" ? body.referenceNo.trim().slice(0, 120) : undefined,
    status,
    paidAt,
    notes: typeof body.notes === "string" ? body.notes.trim().slice(0, 1000) : undefined,
    extendDays,
    actorName: auth.context?.fullName || auth.context?.email || "Platform Super Admin",
  });

  if (!result.ok) {
    return noStoreJson({ error: result.error }, { status: result.statusCode });
  }
  return noStoreJson({ payment: result.payment }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const auth = await requireApiRole("super_admin");
  if (auth.response) return auth.response;

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 8192);
  if (!parsed.ok) {
    return noStoreJson({ error: parsed.error }, { status: parsed.status });
  }
  const body = parsed.data;

  const paymentId = typeof body.paymentId === "string" ? body.paymentId.trim() : "";
  const status =
    typeof body.status === "string" &&
    VALID_STATUSES.includes(body.status as SaaSPayment["status"])
      ? (body.status as SaaSPayment["status"])
      : null;

  if (!paymentId || !status) {
    return noStoreJson(
      { error: "Valid paymentId and status (completed, pending, or failed) are required." },
      { status: 400 }
    );
  }

  const result = await updateAdminPaymentStatus({
    paymentId,
    status,
    actorName: auth.context?.fullName || auth.context?.email || "Platform Super Admin",
  });

  if (!result.ok) {
    return noStoreJson({ error: result.error }, { status: result.statusCode });
  }
  return noStoreJson({ payment: result.payment });
}
