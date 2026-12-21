import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import { noStoreJson, readJsonBodyWithLimit, verifySameOriginRequest } from "@/lib/security";
import {
  getBusinessPublicEnquiryConfig,
  updateBusinessPublicEnquiryConfig,
} from "@/lib/public-enquiry-server";

export async function GET(request: NextRequest) {
  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;
  const ctx = auth.context!;
  if (!ctx.businessId) {
    return noStoreJson({ error: "Business scope is required." }, { status: 403 });
  }
  if (ctx.business?.leads_management_enabled === false) {
    return noStoreJson({ error: "Leads Management is disabled for this business." }, { status: 403 });
  }
  if (ctx.business?.public_enquiry_feature_enabled === false) {
    return noStoreJson({ error: "Public Enquiry Form is disabled for this business." }, { status: 403 });
  }

  const origin = request.nextUrl.origin;
  const config = await getBusinessPublicEnquiryConfig({
    businessId: ctx.businessId,
    fallbackBusiness: ctx.business,
    origin,
  });

  return noStoreJson(config);
}

export async function PATCH(request: NextRequest) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;
  const ctx = auth.context!;
  if (!ctx.businessId) {
    return noStoreJson({ error: "Business scope is required." }, { status: 403 });
  }
  if (ctx.business?.leads_management_enabled === false) {
    return noStoreJson({ error: "Leads Management is disabled for this business." }, { status: 403 });
  }
  if (ctx.business?.public_enquiry_feature_enabled === false) {
    return noStoreJson({ error: "Public Enquiry Form is disabled for this business." }, { status: 403 });
  }

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 65_536);
  if (!parsed.ok) {
    return noStoreJson({ error: parsed.error }, { status: parsed.status });
  }
  const body = parsed.data;

  const updates: {
    public_enquiry_enabled?: boolean;
    public_phone_enabled?: boolean;
    public_enquiry_slug?: string;
    business_description?: string;
    public_enquiry_options?: string[];
  } = {};

  if (typeof body.public_enquiry_enabled === "boolean") {
    updates.public_enquiry_enabled = body.public_enquiry_enabled;
  }
  if (typeof body.public_phone_enabled === "boolean") {
    updates.public_phone_enabled = body.public_phone_enabled;
  }
  if (typeof body.public_enquiry_slug === "string") {
    updates.public_enquiry_slug = body.public_enquiry_slug;
  }
  if (typeof body.business_description === "string") {
    updates.business_description = body.business_description;
  }
  if (Array.isArray(body.public_enquiry_options)) {
    updates.public_enquiry_options = body.public_enquiry_options.filter(
      (item): item is string => typeof item === "string"
    );
  }

  if (Object.keys(updates).length === 0) {
    return noStoreJson(
      { error: "No valid public enquiry settings were supplied." },
      { status: 400 }
    );
  }

  const result = await updateBusinessPublicEnquiryConfig({
    businessId: ctx.businessId,
    fallbackBusiness: ctx.business,
    origin: request.nextUrl.origin,
    updates,
  });

  if (!result.ok) {
    return noStoreJson({ error: result.error }, { status: result.statusCode });
  }

  return noStoreJson(result.config);
}
