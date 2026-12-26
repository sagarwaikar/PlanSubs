import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import { getAdminBusinessDetails, updateAdminBusiness } from "@/lib/admin-server";
import { parsePositiveCapacityInt } from "@/lib/member-capacity";
import {
  getBusinessPaymentOptions,
  setBusinessPaymentOptions,
} from "@/lib/payment-options-server";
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

export async function GET(
  _request: NextRequest,
  context: RouteContext<"/api/admin/businesses/[id]">
) {
  const auth = await requireApiRole("super_admin");
  if (auth.response) return auth.response;

  const { id } = await context.params;
  const details = await getAdminBusinessDetails(id);
  if (!details) {
    return noStoreJson({ error: "Business not found." }, { status: 404 });
  }
  const payment_options = await getBusinessPaymentOptions(id);
  return noStoreJson({
    ...details,
    business: { ...details.business, payment_options },
  });
}

export async function PATCH(
  request: NextRequest,
  context: RouteContext<"/api/admin/businesses/[id]">
) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const auth = await requireApiRole("super_admin");
  if (auth.response) return auth.response;

  const { id } = await context.params;
  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 2_000_000);
  if (!parsed.ok) {
    return noStoreJson({ error: parsed.error }, { status: parsed.status });
  }
  const body = parsed.data;

  const rawPaymentOptions =
    body.paymentOptions && typeof body.paymentOptions === "object"
      ? (body.paymentOptions as Partial<BusinessPaymentOptions>)
      : null;

  const hasOtherUpdates = Object.keys(body).some((k) => k !== "paymentOptions");

  if (rawPaymentOptions && !hasOtherUpdates) {
    const existing = await getAdminBusinessDetails(id);
    if (!existing) {
      return noStoreJson({ error: "Business not found." }, { status: 404 });
    }
    const payment_options = await setBusinessPaymentOptions(id, rawPaymentOptions);
    return noStoreJson({
      business: { ...existing.business, payment_options },
    });
  }

  const result = await updateAdminBusiness({
    businessId: id,
    actorName: auth.context?.fullName || auth.context?.email || "Platform Super Admin",
    updates: {
      name: typeof body.name === "string" ? body.name : undefined,
      ownerName: typeof body.ownerName === "string" ? body.ownerName : undefined,
      category:
        typeof body.category === "string" &&
        VALID_CATEGORIES.includes(body.category as BusinessCategory)
          ? (body.category as BusinessCategory)
          : undefined,
      phone: typeof body.phone === "string" ? body.phone : undefined,
      email: typeof body.email === "string" ? body.email : undefined,
      address: typeof body.address === "string" ? body.address : undefined,
      upiId: typeof body.upiId === "string" ? body.upiId : undefined,
      upiName: typeof body.upiName === "string" ? body.upiName : undefined,
      logoUrl: typeof body.logoUrl === "string" ? body.logoUrl : undefined,
      accountStatus:
        body.accountStatus === "active" || body.accountStatus === "suspended"
          ? body.accountStatus
          : undefined,
      plan: typeof body.plan === "string" ? body.plan : undefined,
      memberLimitOverride:
        body.memberLimitOverride === null || body.memberLimitOverride === ""
          ? null
          : body.memberLimitOverride !== undefined
            ? (parsePositiveCapacityInt(body.memberLimitOverride) ?? -1)
            : undefined,
      subscriptionStartDate:
        typeof body.subscriptionStartDate === "string" ? body.subscriptionStartDate : undefined,
      subscriptionEndDate:
        typeof body.subscriptionEndDate === "string" ? body.subscriptionEndDate : undefined,
      attendanceEnabled:
        typeof body.attendanceEnabled === "boolean" ? body.attendanceEnabled : undefined,
      qrAttendanceEnabled:
        typeof body.qrAttendanceEnabled === "boolean" ? body.qrAttendanceEnabled : undefined,
      manualAttendanceEnabled:
        typeof body.manualAttendanceEnabled === "boolean"
          ? body.manualAttendanceEnabled
          : undefined,
      membershipPauseEnabled:
        typeof body.membershipPauseEnabled === "boolean"
          ? body.membershipPauseEnabled
          : undefined,
      gracePeriodEnabled:
        typeof body.gracePeriodEnabled === "boolean" ? body.gracePeriodEnabled : undefined,
      leadsManagementEnabled:
        typeof body.leadsManagementEnabled === "boolean"
          ? body.leadsManagementEnabled
          : undefined,
      publicEnquiryFeatureEnabled:
        typeof body.publicEnquiryFeatureEnabled === "boolean"
          ? body.publicEnquiryFeatureEnabled
          : undefined,
      publicWebsiteEnabled:
        typeof body.publicWebsiteEnabled === "boolean" ? body.publicWebsiteEnabled : undefined,
      publicUsername:
        body.publicUsername === null
          ? null
          : typeof body.publicUsername === "string"
            ? body.publicUsername
            : undefined,
      regenerateQrToken: body.regenerateQrToken === true,
    },
  });

  if (!result.ok) {
    return noStoreJson({ error: result.error }, { status: result.statusCode });
  }

  const payment_options = rawPaymentOptions
    ? await setBusinessPaymentOptions(id, rawPaymentOptions)
    : await getBusinessPaymentOptions(id);

  return noStoreJson({ business: { ...result.business, payment_options } });
}
