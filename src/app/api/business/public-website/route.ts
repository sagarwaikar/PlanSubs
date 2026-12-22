import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import { noStoreJson, readJsonBodyWithLimit, verifySameOriginRequest } from "@/lib/security";
import {
  getBusinessPublicWebsiteSettings,
  updateBusinessPublicWebsiteSettings,
} from "@/lib/public-website-server";

export async function GET(request: NextRequest) {
  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;
  const ctx = auth.context!;
  if (!ctx.businessId) {
    return noStoreJson({ error: "Business scope is required." }, { status: 403 });
  }
  if (ctx.business?.public_website_enabled !== true) {
    return noStoreJson(
      { error: "Public Website is disabled for this business by the platform administrator." },
      { status: 403 }
    );
  }

  const settings = await getBusinessPublicWebsiteSettings({
    businessId: ctx.businessId,
    fallbackBusiness: ctx.business,
    origin: request.nextUrl.origin,
  });
  if (!settings) {
    return noStoreJson({ error: "Public Website settings unavailable." }, { status: 404 });
  }

  return noStoreJson(settings);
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
  if (ctx.business?.public_website_enabled !== true) {
    return noStoreJson(
      { error: "Public Website is disabled for this business by the platform administrator." },
      { status: 403 }
    );
  }

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 128_000);
  if (!parsed.ok) {
    return noStoreJson({ error: parsed.error }, { status: parsed.status });
  }
  const body = parsed.data;

  // Enforce Super Admin exclusive control over username and feature access
  if ("public_username" in body || "publicUsername" in body) {
    return noStoreJson(
      { error: "Only the platform Super Admin can assign or change the public username." },
      { status: 403 }
    );
  }
  if ("public_website_enabled" in body || "publicWebsiteEnabled" in body) {
    return noStoreJson(
      { error: "Only the platform Super Admin can enable or disable Public Website access." },
      { status: 403 }
    );
  }

  const updates: {
    public_website_published?: boolean;
    config?: unknown;
  } = {};

  if (typeof body.public_website_published === "boolean") {
    updates.public_website_published = body.public_website_published;
  }
  if (body.config !== undefined) {
    updates.config = body.config;
  }

  if (Object.keys(updates).length === 0) {
    return noStoreJson({ error: "No valid website settings were supplied." }, { status: 400 });
  }

  const result = await updateBusinessPublicWebsiteSettings({
    businessId: ctx.businessId,
    fallbackBusiness: ctx.business,
    origin: request.nextUrl.origin,
    updates,
  });
  if (!result.ok) {
    return noStoreJson({ error: result.error }, { status: result.statusCode });
  }

  return noStoreJson(result.settings);
}
