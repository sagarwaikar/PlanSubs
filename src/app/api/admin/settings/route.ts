import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import {
  getAdminPlatformSettings,
  listAdminActivityLogs,
  listAdminSaasPlans,
  updateAdminPlatformSettings,
} from "@/lib/admin-server";
import { isDevAuthEnabled } from "@/lib/dev-auth";
import {
  noStoreJson,
  readJsonBodyWithLimit,
  verifySameOriginRequest,
} from "@/lib/security";

export async function GET() {
  const auth = await requireApiRole("super_admin");
  if (auth.response) return auth.response;

  const [settings, plans, logs] = await Promise.all([
    getAdminPlatformSettings(),
    listAdminSaasPlans(),
    listAdminActivityLogs(undefined, 100),
  ]);

  return noStoreJson({
    settings,
    plans,
    logs,
    security: {
      demoAuthEnabled: isDevAuthEnabled(),
      signedSessionCookies: true,
      supabaseConfigured: Boolean(
        process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
      ),
    },
  });
}

export async function PATCH(request: NextRequest) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const auth = await requireApiRole("super_admin");
  if (auth.response) return auth.response;

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 16_384);
  if (!parsed.ok) {
    return noStoreJson({ error: parsed.error }, { status: parsed.status });
  }
  const body = parsed.data;

  // Only include defined, validated keys so partial PATCH never wipes existing settings
  const updates: Parameters<typeof updateAdminPlatformSettings>[0] = {};
  if (typeof body.platform_name === "string" && body.platform_name.trim()) {
    updates.platform_name = body.platform_name.trim().slice(0, 80);
  }
  if (typeof body.support_email === "string") {
    updates.support_email = body.support_email.trim().slice(0, 160);
  }
  if (typeof body.support_phone === "string") {
    updates.support_phone = body.support_phone.trim().slice(0, 30);
  }
  if (typeof body.default_currency === "string" && body.default_currency.trim()) {
    updates.default_currency = body.default_currency.trim().slice(0, 10);
  }
  if (typeof body.default_timezone === "string" && body.default_timezone.trim()) {
    updates.default_timezone = body.default_timezone.trim().slice(0, 64);
  }
  if (
    typeof body.default_trial_days === "number" &&
    Number.isFinite(body.default_trial_days)
  ) {
    updates.default_trial_days = Math.min(365, Math.max(1, Math.round(body.default_trial_days)));
  }
  if (
    typeof body.renewal_reminder_days === "number" &&
    Number.isFinite(body.renewal_reminder_days)
  ) {
    updates.renewal_reminder_days = Math.min(
      90,
      Math.max(1, Math.round(body.renewal_reminder_days))
    );
  }
  if (typeof body.renewal_alert_template === "string") {
    updates.renewal_alert_template = body.renewal_alert_template.slice(0, 2000);
  }
  if (typeof body.super_admin_name === "string" && body.super_admin_name.trim()) {
    updates.super_admin_name = body.super_admin_name.trim().slice(0, 120);
  }
  if (typeof body.super_admin_email === "string") {
    updates.super_admin_email = body.super_admin_email.trim().slice(0, 160);
  }
  if (typeof body.enforce_strong_passwords === "boolean") {
    updates.enforce_strong_passwords = body.enforce_strong_passwords;
  }
  if (
    typeof body.session_timeout_days === "number" &&
    Number.isFinite(body.session_timeout_days)
  ) {
    updates.session_timeout_days = Math.min(90, Math.max(1, Math.round(body.session_timeout_days)));
  }

  const updated = await updateAdminPlatformSettings(
    updates,
    auth.context?.fullName || auth.context?.email || "Platform Super Admin"
  );

  return noStoreJson({ settings: updated });
}
