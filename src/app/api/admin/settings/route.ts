import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import {
  getAdminPlatformSettings,
  listAdminActivityLogs,
  listAdminBusinesses,
  listAdminSaasPlans,
  updateAdminPlatformSettings,
} from "@/lib/admin-server";
import { isDevAuthEnabled } from "@/lib/dev-auth";
import { getPrismaClient, isMysqlConfigured } from "@/lib/db";
import type { PlatformGlobalFeatures } from "@/types";
import {
  noStoreJson,
  readJsonBodyWithLimit,
  verifySameOriginRequest,
} from "@/lib/security";

export async function GET() {
  const auth = await requireApiRole("super_admin");
  if (auth.response) return auth.response;

  const [settings, plans, logs, businesses] = await Promise.all([
    getAdminPlatformSettings(),
    listAdminSaasPlans(),
    listAdminActivityLogs(undefined, 100),
    listAdminBusinesses(),
  ]);

  const planBusinessCounts: Record<string, number> = {};
  const planIdByNormalizedName = new Map<string, string>();
  for (const plan of plans) {
    planBusinessCounts[plan.id] = 0;
    const key = plan.name.trim().toLowerCase();
    if (key && !planIdByNormalizedName.has(key)) {
      planIdByNormalizedName.set(key, plan.id);
    }
  }
  for (const biz of businesses) {
    const lifecycle = biz.account_lifecycle_status || "active";
    if (lifecycle === "archived" || biz.account_status === "suspended" || biz.status === "suspended") {
      continue;
    }
    if (biz.subscription_status === "expired") continue;
    const planKey = (biz.subscription_plan || "").trim().toLowerCase();
    const matchedPlanId = planIdByNormalizedName.get(planKey);
    if (matchedPlanId) {
      planBusinessCounts[matchedPlanId] = (planBusinessCounts[matchedPlanId] ?? 0) + 1;
    }
  }

  return noStoreJson({
    settings,
    plans,
    planBusinessCounts,
    logs,
    security: {
      demoAuthEnabled: isDevAuthEnabled(),
      signedSessionCookies: true,
      mysqlConfigured: isMysqlConfigured(),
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
  if (body.global_features && typeof body.global_features === "object" && !Array.isArray(body.global_features)) {
    const gf = body.global_features as Record<string, unknown>;
    const attendanceEnabled = gf.attendance_enabled !== false;
    const normalized: PlatformGlobalFeatures = {
      attendance_enabled: attendanceEnabled,
      qr_attendance_enabled: attendanceEnabled && gf.qr_attendance_enabled === true,
      manual_attendance_enabled: attendanceEnabled && gf.manual_attendance_enabled !== false,
      membership_pause_enabled: gf.membership_pause_enabled === true,
      grace_period_enabled: gf.grace_period_enabled === true,
      leads_management_enabled: gf.leads_management_enabled !== false,
    };
    updates.global_features = normalized;

    if (body.apply_global_features_to_all === true && isMysqlConfigured()) {
      const prisma = getPrismaClient();
      if (prisma) {
        await prisma.business.updateMany({
          where: { accountLifecycleStatus: { not: "archived" } },
          data: {
            attendanceEnabled: normalized.attendance_enabled,
            qrAttendanceEnabled: normalized.qr_attendance_enabled,
            manualAttendanceEnabled: normalized.manual_attendance_enabled,
            membershipPauseEnabled: normalized.membership_pause_enabled,
            gracePeriodEnabled: normalized.grace_period_enabled,
            leadsManagementEnabled: normalized.leads_management_enabled,
          },
        });
      }
    }
  }

  const updated = await updateAdminPlatformSettings(
    updates,
    auth.context?.fullName || auth.context?.email || "Platform Super Admin"
  );

  return noStoreJson({ settings: updated });
}
