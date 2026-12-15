import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import { isMysqlConfigured } from "@/lib/db";
import { mysqlGetBusinessProfile, mysqlUpdateBusinessProfile } from "@/lib/mysql-business-server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { syncBusinessBrandingToLocalPublicEnquiry } from "@/lib/public-enquiry-server";
import {
  appendLocalLocationAudit,
  getLocalBusinessBranding,
  saveLocalBusinessBranding,
} from "@/lib/business-branding-server";
import { isValidHexColor, sanitizeBrandTheme } from "@/lib/brand-themes";
import { normalizeMembershipPauseSettings } from "@/lib/membership-pause";
import { normalizeGracePeriodDays } from "@/lib/membership-grace-period";
import { getBusinessPaymentOptions } from "@/lib/payment-options-server";
import {
  allowLocalFallback,
  noStoreJson,
  readJsonBodyWithLimit,
  validateSafeImageUrl,
  verifySameOriginRequest,
} from "@/lib/security";
import type { BrandThemeConfig, MembershipPauseSettings } from "@/types";

const categories = ["gym", "coaching", "library", "yoga", "dance", "sports", "other"];
const socialFields = ["instagram_url", "facebook_url", "google_business_url"] as const;

function toFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = typeof value === "number" ? value : Number(value);
  return Number.isFinite(num) ? num : null;
}

function normalizeBusinessLocationFields<T extends Record<string, unknown>>(business: T): T {
  return {
    ...business,
    attendance_latitude: toFiniteNumber(business.attendance_latitude),
    attendance_longitude: toFiniteNumber(business.attendance_longitude),
    attendance_location_accuracy_m: toFiniteNumber(business.attendance_location_accuracy_m),
  };
}

export async function GET() {
  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;

  if (isMysqlConfigured() && auth.context?.businessId) {
    const business = await mysqlGetBusinessProfile(auth.context.businessId);
    if (!business) {
      return noStoreJson({ error: "Business profile could not be loaded." }, { status: 404 });
    }
    const payment_options = await getBusinessPaymentOptions(auth.context.businessId);
    return noStoreJson({ business: { ...business, payment_options } });
  }

  const admin = createSupabaseAdminClient();
  if (admin && auth.context?.businessId) {
    const fullSelect =
      "id,business_code,name,owner_name,category,phone,email,address,upi_id,upi_name,upi_qr_url,business_description,logo_url,instagram_url,facebook_url,google_business_url,brand_theme,timezone,attendance_enabled,qr_attendance_enabled,manual_attendance_enabled,attendance_qr_token,attendance_latitude,attendance_longitude,attendance_location_accuracy_m,attendance_location_updated_at,attendance_location_address,membership_pause_enabled,membership_pause_settings,grace_period_enabled,grace_period_enabled_at,grace_period_days,account_status,subscription_plan,subscription_start_date,subscription_end_date,subscription_status";
    const legacySelect =
      "id,business_code,name,owner_name,category,phone,email,address,upi_id,upi_name,upi_qr_url,business_description,logo_url,instagram_url,facebook_url,google_business_url,brand_theme,timezone,attendance_enabled,qr_attendance_enabled,manual_attendance_enabled,attendance_qr_token,attendance_latitude,attendance_longitude,attendance_location_accuracy_m,attendance_location_updated_at,membership_pause_enabled,membership_pause_settings,grace_period_enabled,grace_period_enabled_at,grace_period_days,account_status,subscription_plan,subscription_start_date,subscription_end_date,subscription_status";
    const primaryRes = await admin
      .from("businesses")
      .select(fullSelect)
      .eq("id", auth.context.businessId)
      .maybeSingle();
    const business =
      primaryRes.error && !primaryRes.data
        ? (
            await admin
              .from("businesses")
              .select(legacySelect)
              .eq("id", auth.context.businessId)
              .maybeSingle()
          ).data
        : primaryRes.data;

    if (business) {
      const payment_options = await getBusinessPaymentOptions(auth.context.businessId);
      return noStoreJson({
        business: {
          ...normalizeBusinessLocationFields(business),
          brand_theme: sanitizeBrandTheme(business.brand_theme),
          payment_options,
        },
      });
    }
  }

  // Fallback to authenticated business context + persisted local branding overrides
  if (allowLocalFallback() && auth.context?.business && auth.context?.businessId) {
    const localBranding = getLocalBusinessBranding(auth.context.businessId);
    const payment_options = await getBusinessPaymentOptions(auth.context.businessId);
    return noStoreJson({
      business: {
        ...auth.context.business,
        ...(localBranding || {}),
        brand_theme: sanitizeBrandTheme(
          localBranding?.brand_theme || auth.context.business.brand_theme
        ),
        payment_options,
      },
    });
  }

  return noStoreJson({ error: "Business profile could not be loaded." }, { status: 404 });
}

export async function PATCH(request: NextRequest) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 2_621_440);
  if (!parsed.ok) {
    return noStoreJson({ error: parsed.error }, { status: parsed.status });
  }
  const body = parsed.data;

  const businessUpdate: Record<string, string | number | boolean | null | BrandThemeConfig | MembershipPauseSettings> = {};
  for (const field of [
    "name",
    "phone",
    "address",
    "upi_id",
    "upi_name",
    "upi_qr_url",
    "business_description",
    "logo_url",
    "instagram_url",
    "facebook_url",
    "google_business_url",
    "attendance_location_address",
    "timezone",
  ] as const) {
    if (typeof body[field] === "string") {
      const maxLen =
        field === "logo_url"
          ? 900_000
          : field === "business_description"
          ? 600
          : field === "upi_qr_url"
            ? 900_000
            : field === "attendance_location_address"
              ? 400
              : 1000;
      businessUpdate[field] = body[field].trim().slice(0, maxLen);
    }
  }

  // Security: Only allow safe raster logo formats (PNG, JPEG, WEBP) or HTTPS URLs; block SVG
  if (typeof businessUpdate.logo_url === "string" && businessUpdate.logo_url) {
    const logoVal = businessUpdate.logo_url;
    if (/^data:image\/svg\+xml/i.test(logoVal)) {
      return noStoreJson(
        { error: "SVG logo uploads are not permitted for security. Please upload PNG, JPG, or WEBP." },
        { status: 400 }
      );
    }
    const logoCheck = validateSafeImageUrl(logoVal, 900_000);
    if (!logoCheck.ok) {
      return noStoreJson(
        { error: "Business logo must be a PNG, JPG, or WEBP image or an HTTPS image URL." },
        { status: 400 }
      );
    }
    businessUpdate.logo_url = logoCheck.value;
  }
  if (typeof businessUpdate.upi_qr_url === "string" && businessUpdate.upi_qr_url) {
    const upiCheck = validateSafeImageUrl(businessUpdate.upi_qr_url, 900_000);
    if (!upiCheck.ok) {
      return noStoreJson(
        { error: "UPI QR must be a PNG, JPG, WEBP image or HTTPS image URL." },
        { status: 400 }
      );
    }
    businessUpdate.upi_qr_url = upiCheck.value;
  }
  for (const field of socialFields) {
    const value = businessUpdate[field];
    if (typeof value === "string" && value) {
      try {
        const url = new URL(value);
        if (url.protocol !== "https:") throw new Error("unsafe");
      } catch {
        return noStoreJson({ error: `${field.replaceAll("_url", "").replaceAll("_", " ")} must be a valid HTTPS URL.` }, { status: 400 });
      }
    }
  }

  const hasLocationKey =
    "attendance_latitude" in body ||
    "attendance_longitude" in body ||
    "attendance_location_accuracy_m" in body;
  if (hasLocationKey) {
    const parsedLat = toFiniteNumber(body.attendance_latitude);
    const parsedLng = toFiniteNumber(body.attendance_longitude);
    const parsedAcc = toFiniteNumber(body.attendance_location_accuracy_m);
    if (
      parsedLat === null ||
      parsedLng === null ||
      parsedLat < -90 ||
      parsedLat > 90 ||
      parsedLng < -180 ||
      parsedLng > 180 ||
      (body.attendance_location_accuracy_m !== undefined &&
        body.attendance_location_accuracy_m !== null &&
        (parsedAcc === null || parsedAcc < 0))
    ) {
      return noStoreJson(
        { error: "Enter valid latitude (-90 to 90) and longitude (-180 to 180) coordinates." },
        { status: 400 }
      );
    }
    businessUpdate.attendance_latitude = Number(parsedLat.toFixed(6));
    businessUpdate.attendance_longitude = Number(parsedLng.toFixed(6));
    businessUpdate.attendance_location_accuracy_m =
      parsedAcc === null ? null : Number(parsedAcc.toFixed(2));
    businessUpdate.attendance_location_updated_at = new Date().toISOString();
    if (body.attendance_location_address === null) {
      businessUpdate.attendance_location_address = null;
    }
  }

  if (typeof body.category === "string" && categories.includes(body.category)) {
    businessUpdate.category = body.category;
  }

  if (body.membership_pause_settings !== undefined) {
    const pauseSettings = normalizeMembershipPauseSettings(body.membership_pause_settings);
    if (!pauseSettings) {
      return noStoreJson({ error: "Membership pause limits are invalid." }, { status: 400 });
    }
    if (pauseSettings.enabled && auth.context?.business?.membership_pause_enabled !== true) {
      return noStoreJson(
        { error: "Membership Pause is unavailable for this business. Contact your platform administrator." },
        { status: 403 }
      );
    }
    businessUpdate.membership_pause_settings = pauseSettings;
  }

  if (body.grace_period_days !== undefined) {
    const gracePeriodDays = normalizeGracePeriodDays(body.grace_period_days);
    if (!gracePeriodDays) {
      return noStoreJson(
        { error: "Grace Period duration must be between 1 and 90 calendar days." },
        { status: 400 }
      );
    }
    if (auth.context?.business?.grace_period_enabled !== true) {
      return noStoreJson(
        { error: "Grace Period is unavailable for this business. Contact your platform administrator." },
        { status: 403 }
      );
    }
    businessUpdate.grace_period_days = gracePeriodDays;
  }

  // Validate and sanitize optional brand_theme
  if (body.brand_theme !== undefined) {
    if (!body.brand_theme || typeof body.brand_theme !== "object") {
      return noStoreJson({ error: "Invalid brand theme configuration." }, { status: 400 });
    }
    const rawTheme = body.brand_theme as Record<string, unknown>;
    if (rawTheme.primary !== undefined && !isValidHexColor(rawTheme.primary)) {
      return noStoreJson(
        { error: "Primary brand colour must be a valid #RRGGBB hex code." },
        { status: 400 }
      );
    }
    businessUpdate.brand_theme = sanitizeBrandTheme(rawTheme);
  }

  if (!Object.keys(businessUpdate).length) {
    return noStoreJson({ error: "No permitted profile changes were supplied." }, { status: 400 });
  }

  if (isMysqlConfigured() && auth.context?.businessId) {
    const result = await mysqlUpdateBusinessProfile({
      businessId: auth.context.businessId,
      actorUserId: auth.context.userId,
      actorName: auth.context.fullName || auth.context.email || "Business Admin",
      businessUpdate,
    });
    if (!result.ok) {
      return noStoreJson({ error: result.error }, { status: result.statusCode });
    }
    return noStoreJson({ business: result.business });
  }

  const admin = createSupabaseAdminClient();
  if (admin && auth.context?.businessId) {
    const locationSubmitted =
      typeof businessUpdate.attendance_latitude === "number" &&
      typeof businessUpdate.attendance_longitude === "number";
    let previousLocation: { attendance_latitude: number | null; attendance_longitude: number | null } | null = null;
    if (locationSubmitted) {
      const { data: currentLocation } = await admin
        .from("businesses")
        .select("attendance_latitude,attendance_longitude")
        .eq("id", auth.context.businessId)
        .maybeSingle();
      previousLocation = currentLocation
        ? {
            attendance_latitude: toFiniteNumber(currentLocation.attendance_latitude),
            attendance_longitude: toFiniteNumber(currentLocation.attendance_longitude),
          }
        : null;
    }
    const fullSelect =
      "id,business_code,name,owner_name,category,phone,email,address,upi_id,upi_name,upi_qr_url,business_description,logo_url,instagram_url,facebook_url,google_business_url,brand_theme,timezone,attendance_enabled,qr_attendance_enabled,manual_attendance_enabled,attendance_qr_token,attendance_latitude,attendance_longitude,attendance_location_accuracy_m,attendance_location_updated_at,attendance_location_address,membership_pause_enabled,membership_pause_settings,grace_period_enabled,grace_period_enabled_at,grace_period_days,account_status,subscription_plan,subscription_start_date,subscription_end_date,subscription_status";
    const legacySelect =
      "id,business_code,name,owner_name,category,phone,email,address,upi_id,upi_name,upi_qr_url,business_description,logo_url,instagram_url,facebook_url,google_business_url,brand_theme,timezone,attendance_enabled,qr_attendance_enabled,manual_attendance_enabled,attendance_qr_token,attendance_latitude,attendance_longitude,attendance_location_accuracy_m,attendance_location_updated_at,membership_pause_enabled,membership_pause_settings,grace_period_enabled,grace_period_enabled_at,grace_period_days,account_status,subscription_plan,subscription_start_date,subscription_end_date,subscription_status";

    let updateRes = await admin
      .from("businesses")
      .update(businessUpdate)
      .eq("id", auth.context.businessId)
      .select(fullSelect)
      .maybeSingle();

    if (updateRes.error && "attendance_location_address" in businessUpdate) {
      const fallbackUpdate = { ...businessUpdate };
      delete fallbackUpdate.attendance_location_address;
      updateRes = await admin
        .from("businesses")
        .update(fallbackUpdate)
        .eq("id", auth.context.businessId)
        .select(legacySelect)
        .maybeSingle();
    }

    const business = updateRes.data;
    const error = updateRes.error;

    if (!error && business) {
      if (
        locationSubmitted &&
        previousLocation &&
        (previousLocation.attendance_latitude !== businessUpdate.attendance_latitude ||
          previousLocation.attendance_longitude !== businessUpdate.attendance_longitude)
      ) {
        const actorName = auth.context.fullName || auth.context.email || "Business Admin";
        await admin.from("business_location_audit").insert({
          business_id: auth.context.businessId,
          actor_user_id: auth.context.userId,
          actor_name: actorName,
          previous_latitude: previousLocation.attendance_latitude,
          previous_longitude: previousLocation.attendance_longitude,
          new_latitude: businessUpdate.attendance_latitude,
          new_longitude: businessUpdate.attendance_longitude,
        });
        await admin.from("activity_logs").insert({
          business_id: auth.context.businessId,
          user_name: actorName,
          entity_type: "business",
          entity_id: auth.context.businessId,
          action: "Attendance Location Updated",
          description: `Updated QR attendance coordinates to ${businessUpdate.attendance_latitude}, ${businessUpdate.attendance_longitude}`,
        });
      }
      return noStoreJson({ business: normalizeBusinessLocationFields(business) });
    }
    return noStoreJson(
      {
        error: locationSubmitted
          ? "Could not save business attendance location. Previous location was preserved."
          : "Could not save business profile.",
      },
      { status: 500 }
    );
  }

  if (!allowLocalFallback()) {
    return noStoreJson({ error: "Business profile service is unavailable." }, { status: 503 });
  }

  // Local fallback persistence + keep public enquiry & QR check-in branding synced
  if (auth.context?.business && auth.context?.businessId) {
    const previousBranding = getLocalBusinessBranding(auth.context.businessId);
    const prevLat = toFiniteNumber(
      previousBranding?.attendance_latitude ?? auth.context.business.attendance_latitude
    );
    const prevLng = toFiniteNumber(
      previousBranding?.attendance_longitude ?? auth.context.business.attendance_longitude
    );

    const savedLocal = saveLocalBusinessBranding(auth.context.businessId, {
      name: typeof businessUpdate.name === "string" ? businessUpdate.name : undefined,
      logo_url: typeof businessUpdate.logo_url === "string" ? businessUpdate.logo_url : undefined,
      instagram_url: typeof businessUpdate.instagram_url === "string" ? businessUpdate.instagram_url : undefined,
      facebook_url: typeof businessUpdate.facebook_url === "string" ? businessUpdate.facebook_url : undefined,
      google_business_url: typeof businessUpdate.google_business_url === "string" ? businessUpdate.google_business_url : undefined,
      phone: typeof businessUpdate.phone === "string" ? businessUpdate.phone : undefined,
      address: typeof businessUpdate.address === "string" ? businessUpdate.address : undefined,
      upi_id: typeof businessUpdate.upi_id === "string" ? businessUpdate.upi_id : undefined,
      upi_name: typeof businessUpdate.upi_name === "string" ? businessUpdate.upi_name : undefined,
      upi_qr_url: typeof businessUpdate.upi_qr_url === "string" ? businessUpdate.upi_qr_url : undefined,
      attendance_latitude: typeof businessUpdate.attendance_latitude === "number" ? businessUpdate.attendance_latitude : undefined,
      attendance_longitude: typeof businessUpdate.attendance_longitude === "number" ? businessUpdate.attendance_longitude : undefined,
      attendance_location_accuracy_m:
        businessUpdate.attendance_location_accuracy_m === null
          ? null
          : typeof businessUpdate.attendance_location_accuracy_m === "number"
            ? businessUpdate.attendance_location_accuracy_m
            : undefined,
      attendance_location_updated_at: typeof businessUpdate.attendance_location_updated_at === "string" ? businessUpdate.attendance_location_updated_at : undefined,
      attendance_location_address:
        businessUpdate.attendance_location_address === null
          ? null
          : typeof businessUpdate.attendance_location_address === "string"
            ? businessUpdate.attendance_location_address
            : undefined,
      business_description:
        typeof businessUpdate.business_description === "string"
          ? businessUpdate.business_description
          : undefined,
      timezone: typeof businessUpdate.timezone === "string" ? businessUpdate.timezone : undefined,
      membership_pause_settings:
        businessUpdate.membership_pause_settings &&
        typeof businessUpdate.membership_pause_settings === "object" &&
        "enabled" in businessUpdate.membership_pause_settings
          ? (businessUpdate.membership_pause_settings as MembershipPauseSettings)
          : undefined,
      grace_period_days:
        typeof businessUpdate.grace_period_days === "number"
          ? businessUpdate.grace_period_days
          : undefined,
      brand_theme:
        businessUpdate.brand_theme && typeof businessUpdate.brand_theme === "object"
          ? (businessUpdate.brand_theme as BrandThemeConfig)
          : undefined,
    });

    const mergedBusiness = {
      ...auth.context.business,
      ...savedLocal,
    };

    syncBusinessBrandingToLocalPublicEnquiry(
      auth.context.businessId,
      {
        name: typeof businessUpdate.name === "string" ? businessUpdate.name : undefined,
        logo_url: typeof businessUpdate.logo_url === "string" ? businessUpdate.logo_url : undefined,
        business_description:
          typeof businessUpdate.business_description === "string"
            ? businessUpdate.business_description
            : undefined,
        phone: typeof businessUpdate.phone === "string" ? businessUpdate.phone : undefined,
      },
      mergedBusiness
    );

    if (
      typeof businessUpdate.attendance_latitude === "number" &&
      typeof businessUpdate.attendance_longitude === "number" &&
      (prevLat !== businessUpdate.attendance_latitude ||
        prevLng !== businessUpdate.attendance_longitude)
    ) {
      appendLocalLocationAudit({
        business_id: auth.context.businessId,
        actor_user_id: auth.context.userId,
        actor_name: auth.context.fullName || auth.context.email || "Business Admin",
        previous_latitude: prevLat,
        previous_longitude: prevLng,
        new_latitude: businessUpdate.attendance_latitude,
        new_longitude: businessUpdate.attendance_longitude,
      });
    }

    return noStoreJson({ business: normalizeBusinessLocationFields(mergedBusiness) });
  }

  return noStoreJson({ error: "Business profile could not be updated." }, { status: 500 });
}
