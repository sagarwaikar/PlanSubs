import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import { createAdminBusiness, listAdminBusinesses } from "@/lib/admin-server";
import { parsePositiveCapacityInt } from "@/lib/member-capacity";
import { setBusinessPaymentOptions } from "@/lib/payment-options-server";
import type { BusinessPaymentOptions } from "@/lib/payment-options";
import { noStoreJson, readJsonBodyWithLimit, verifySameOriginRequest } from "@/lib/security";
import type { BusinessCategory } from "@/types";

const VALID_CATEGORIES: BusinessCategory[] = [
  "gym",
  "coaching",
  "library",
  "yoga",
  "dance",
  "sports",
  "other",
];

export async function GET() {
  const auth = await requireApiRole("super_admin");
  if (auth.response) return auth.response;

  const businesses = await listAdminBusinesses();
  return noStoreJson({ businesses });
}

export async function POST(request: NextRequest) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const auth = await requireApiRole("super_admin");
  if (auth.response) return auth.response;

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 2_000_000);
  if (!parsed.ok) {
    return noStoreJson({ error: parsed.error }, { status: parsed.status });
  }
  const body = parsed.data;

  const category =
    typeof body.category === "string" &&
    VALID_CATEGORIES.includes(body.category as BusinessCategory)
      ? (body.category as BusinessCategory)
      : "other";

  const password = typeof body.password === "string" ? body.password : "";
  const hasPasswordConfirm = typeof body.passwordConfirm === "string";
  const passwordConfirm = hasPasswordConfirm ? (body.passwordConfirm as string) : "";
  if (hasPasswordConfirm && password !== passwordConfirm) {
    return noStoreJson({ error: "Password and confirmation do not match." }, { status: 400 });
  }

  let memberLimitOverride: number | null = null;
  if (
    body.memberLimitOverride !== undefined &&
    body.memberLimitOverride !== null &&
    body.memberLimitOverride !== ""
  ) {
    const parsedOverride = parsePositiveCapacityInt(body.memberLimitOverride);
    if (parsedOverride === null) {
      return noStoreJson(
        { error: "Member capacity override must be a positive whole number or left blank." },
        { status: 400 }
      );
    }
    memberLimitOverride = parsedOverride;
  }

  const result = await createAdminBusiness({
    name: typeof body.name === "string" ? body.name : "",
    ownerName: typeof body.ownerName === "string" ? body.ownerName : "",
    category,
    phone: typeof body.phone === "string" ? body.phone : "",
    email: typeof body.email === "string" ? body.email : "",
    address: typeof body.address === "string" ? body.address : "",
    upiId: typeof body.upiId === "string" ? body.upiId : "",
    upiName: typeof body.upiName === "string" ? body.upiName : "",
    logoUrl: typeof body.logoUrl === "string" ? body.logoUrl : "",
    plan: typeof body.plan === "string" && body.plan.trim() ? body.plan.trim() : "Starter",
    memberLimitOverride,
    subscriptionStartDate:
      typeof body.subscriptionStartDate === "string"
        ? body.subscriptionStartDate
        : new Date().toISOString().slice(0, 10),
    subscriptionEndDate:
      typeof body.subscriptionEndDate === "string"
        ? body.subscriptionEndDate
        : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    accountStatus: body.accountStatus === "suspended" ? "suspended" : "active",
    password,
    attendanceEnabled: typeof body.attendanceEnabled === "boolean" ? body.attendanceEnabled : true,
    qrAttendanceEnabled:
      typeof body.qrAttendanceEnabled === "boolean" ? body.qrAttendanceEnabled : false,
    manualAttendanceEnabled:
      typeof body.manualAttendanceEnabled === "boolean" ? body.manualAttendanceEnabled : true,
    membershipPauseEnabled:
      typeof body.membershipPauseEnabled === "boolean"
        ? body.membershipPauseEnabled
        : false,
    gracePeriodEnabled:
      typeof body.gracePeriodEnabled === "boolean" ? body.gracePeriodEnabled : false,
    leadsManagementEnabled:
      typeof body.leadsManagementEnabled === "boolean"
        ? body.leadsManagementEnabled
        : false,
    actorName: auth.context?.fullName || auth.context?.email || "Platform Super Admin",
  });

  if (!result.ok) {
    return noStoreJson({ error: result.error }, { status: result.statusCode });
  }

  const rawPaymentOptions =
    body.paymentOptions && typeof body.paymentOptions === "object"
      ? (body.paymentOptions as Partial<BusinessPaymentOptions>)
      : null;
  const payment_options = rawPaymentOptions
    ? await setBusinessPaymentOptions(result.business.id, rawPaymentOptions)
    : undefined;

  return noStoreJson(
    { business: payment_options ? { ...result.business, payment_options } : result.business },
    { status: 201 }
  );
}
