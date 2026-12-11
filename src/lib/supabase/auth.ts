import "server-only";

import { redirect } from "next/navigation";
import { connection } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getActiveSession, DEMO_BUSINESSES } from "@/lib/dev-auth";
import { getLocalBusinessAttendanceFeatures } from "@/lib/business-features-server";
import { getLocalBusinessBranding } from "@/lib/business-branding-server";
import { sanitizeBrandTheme } from "@/lib/brand-themes";
import { getLocalAdminBusinessById } from "@/lib/admin-server";
import { parsePositiveCapacityInt } from "@/lib/member-capacity";
import { getSingleBusinessCapacitySummary } from "@/lib/member-capacity-server";
import type { Business } from "@/types";

function toFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = typeof value === "number" ? value : Number(value);
  return Number.isFinite(num) ? num : null;
}

export type AppRole = "super_admin" | "business_admin";

export interface AuthContext {
  userId: string;
  email: string;
  fullName: string;
  role: AppRole;
  businessId: string | null;
  businessName: string | null;
  accountStatus: "active" | "suspended" | null;
  accountLifecycleStatus: "active" | "suspended" | "archived" | null;
  subscriptionStatus: string | null;
  subscriptionStartDate: string | null;
  subscriptionEndDate: string | null;
  business: Business | null;
}

export async function getAuthContext(options?: {
  includeCapacity?: boolean;
}): Promise<AuthContext | null> {
  const includeCapacity = options?.includeCapacity !== false;
  // 1. Try Supabase session if configured
  const supabase = await createServerSupabaseClient();
  if (supabase) {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const { data: profile } = await supabase
          .from("profiles")
          .select("id,email,full_name,role,business_id")
          .eq("id", user.id)
          .maybeSingle();

        if (profile && (profile.role === "super_admin" || profile.role === "business_admin")) {
          let business: Business | null = null;
          let accountStatus: "active" | "suspended" = "active";
          let accountLifecycleStatus: "active" | "suspended" | "archived" = "active";
          let subStatus: string = "active";
          let subStart: string | null = null;
          let subEnd: string | null = null;

          if (profile.role === "business_admin" && profile.business_id) {
            const fullSelect =
              "id,name,category,phone,email,address,business_description,logo_url,brand_theme,upi_id,upi_name,upi_qr_url,currency,timezone,attendance_enabled,qr_attendance_enabled,manual_attendance_enabled,attendance_qr_token,attendance_latitude,attendance_longitude,attendance_location_accuracy_m,attendance_location_updated_at,attendance_location_address,membership_pause_enabled,membership_pause_settings,grace_period_enabled,grace_period_enabled_at,grace_period_days,leads_management_enabled,member_limit_override,created_at,account_status,account_lifecycle_status,subscription_plan,subscription_status,subscription_start_date,subscription_end_date";
            const legacySelect =
              "id,name,category,phone,email,address,business_description,logo_url,brand_theme,upi_id,upi_name,upi_qr_url,currency,timezone,attendance_enabled,qr_attendance_enabled,manual_attendance_enabled,attendance_qr_token,attendance_latitude,attendance_longitude,attendance_location_accuracy_m,attendance_location_updated_at,membership_pause_enabled,membership_pause_settings,grace_period_enabled,grace_period_enabled_at,grace_period_days,leads_management_enabled,created_at,account_status,account_lifecycle_status,subscription_plan,subscription_status,subscription_start_date,subscription_end_date";
            const primaryRes = await supabase
              .from("businesses")
              .select(fullSelect)
              .eq("id", profile.business_id)
              .maybeSingle();
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const data: Record<string, any> | null =
              primaryRes.error && !primaryRes.data
                ? (
                    await supabase
                      .from("businesses")
                      .select(legacySelect)
                      .eq("id", profile.business_id)
                      .maybeSingle()
                  ).data
                : primaryRes.data;

            if (data) {
              accountStatus = data.account_status || "active";
              accountLifecycleStatus =
                data.account_lifecycle_status === "archived"
                  ? "archived"
                  : accountStatus;
              subStatus = data.subscription_status || "active";
              subStart = data.subscription_start_date;
              subEnd = data.subscription_end_date;
              const memberLimitOverride = parsePositiveCapacityInt(data.member_limit_override);
              const memberCapacity = includeCapacity
                ? await getSingleBusinessCapacitySummary(data.id, {
                    subscription_plan: data.subscription_plan,
                    member_limit_override: memberLimitOverride,
                  })
                : undefined;
              business = {
                id: data.id,
                name: data.name,
                category: data.category,
                phone: data.phone,
                email: data.email ?? "",
                address: data.address ?? "",
                business_description: data.business_description ?? undefined,
                logo_url: data.logo_url ?? undefined,
                brand_theme: sanitizeBrandTheme(data.brand_theme),
                upi_id: data.upi_id,
                upi_name: data.upi_name,
                upi_qr_url: data.upi_qr_url ?? undefined,
                currency: data.currency || "INR",
                timezone: data.timezone || "Asia/Kolkata",
                attendance_enabled: data.attendance_enabled !== false,
                qr_attendance_enabled: Boolean(data.qr_attendance_enabled),
                manual_attendance_enabled: data.manual_attendance_enabled !== false,
                attendance_qr_token: data.attendance_qr_token ?? undefined,
                attendance_latitude: toFiniteNumber(data.attendance_latitude),
                attendance_longitude: toFiniteNumber(data.attendance_longitude),
                attendance_location_accuracy_m: toFiniteNumber(data.attendance_location_accuracy_m),
                attendance_location_updated_at: data.attendance_location_updated_at ?? null,
                attendance_location_address: data.attendance_location_address ?? null,
                membership_pause_enabled: data.membership_pause_enabled === true,
                membership_pause_settings: data.membership_pause_settings ?? undefined,
                grace_period_enabled: data.grace_period_enabled === true,
                grace_period_enabled_at: data.grace_period_enabled_at ?? null,
                grace_period_days: Number(data.grace_period_days || 3),
                leads_management_enabled: data.leads_management_enabled !== false,
                member_limit_override: memberLimitOverride,
                member_capacity: memberCapacity,
                created_at: data.created_at,
                status: data.account_status,
                current_plan_name: data.subscription_plan,
                subscription_end_date: data.subscription_end_date ?? undefined,
              };
            }
          }

          return {
            userId: user.id,
            email: profile.email || user.email || "",
            fullName: profile.full_name || "",
            role: profile.role,
            businessId: profile.business_id,
            businessName: business?.name ?? null,
            accountStatus,
            accountLifecycleStatus,
            subscriptionStatus: subStatus,
            subscriptionStartDate: subStart,
            subscriptionEndDate: subEnd,
            business,
          };
        }
      }
    } catch {
      // Fall through to active session
    }
  }

  // 2. Try dev/demo session (strictly disabled in production when Supabase is configured)
  const session = await getActiveSession();
  if (!session) return null;

  if (session.role === "super_admin") {
    return {
      userId: session.userId,
      email: session.email,
      fullName: session.fullName,
      role: "super_admin",
      businessId: null,
      businessName: null,
      accountStatus: "active",
      accountLifecycleStatus: "active",
      subscriptionStatus: "active",
      subscriptionStartDate: null,
      subscriptionEndDate: null,
      business: null,
    };
  }

  if (session.role === "business_admin") {
    const bizId = session.businessId;
    if (!bizId) return null;
    const localAdminBiz = getLocalAdminBusinessById(bizId);
    const demoBiz = DEMO_BUSINESSES[bizId];
    if (!localAdminBiz && !demoBiz) return null;
    const baseBiz = localAdminBiz
      ? {
          id: localAdminBiz.id,
          name: localAdminBiz.name,
          category: localAdminBiz.category,
          phone: localAdminBiz.phone,
          email: localAdminBiz.email,
          address: localAdminBiz.address,
          logo_url: localAdminBiz.logo_url || undefined,
          upi_id: localAdminBiz.upi_id,
          upi_name: localAdminBiz.upi_name,
          status: localAdminBiz.status,
          currency: localAdminBiz.currency,
          timezone: localAdminBiz.timezone,
          membership_pause_enabled: localAdminBiz.membership_pause_enabled === true,
          grace_period_enabled: localAdminBiz.grace_period_enabled === true,
          leads_management_enabled: localAdminBiz.leads_management_enabled !== false,
          grace_period_enabled_at: localAdminBiz.grace_period_enabled_at ?? null,
          grace_period_days: localAdminBiz.grace_period_days ?? 3,
          created_at: localAdminBiz.created_at,
          current_plan_name: localAdminBiz.subscription_plan,
          subscription_end_date: localAdminBiz.subscription_end_date,
        }
      : demoBiz!;

    const status = localAdminBiz?.account_status || session.accountStatus || baseBiz.status || "active";
    const lifecycleStatus = localAdminBiz?.account_lifecycle_status || session.accountLifecycleStatus || (status === "suspended" ? "suspended" : "active");
    const isSuspended = status === "suspended";
    const features = getLocalBusinessAttendanceFeatures(baseBiz.id, {
      attendanceEnabled: localAdminBiz ? localAdminBiz.attendance_enabled : demoBiz?.attendance_enabled !== false,
      qrAttendanceEnabled: localAdminBiz ? localAdminBiz.qr_attendance_enabled : Boolean(demoBiz?.qr_attendance_enabled),
      manualAttendanceEnabled: localAdminBiz
        ? localAdminBiz.manual_attendance_enabled
        : demoBiz?.manual_attendance_enabled !== false,
    });

    const localBranding = getLocalBusinessBranding(baseBiz.id);
    const mergedName = localBranding?.name || baseBiz.name;
    const memberLimitOverride = parsePositiveCapacityInt(localAdminBiz?.member_limit_override);
    const memberCapacity = includeCapacity
      ? await getSingleBusinessCapacitySummary(baseBiz.id, {
          subscription_plan: localAdminBiz?.subscription_plan || baseBiz.current_plan_name,
          member_limit_override: memberLimitOverride,
        })
      : undefined;

    return {
      userId: session.userId,
      email: session.email,
      fullName: session.fullName,
      role: "business_admin",
      businessId: baseBiz.id,
      businessName: mergedName,
      accountStatus: isSuspended ? "suspended" : "active",
      accountLifecycleStatus: lifecycleStatus,
      subscriptionStatus: localAdminBiz?.subscription_status || (isSuspended ? "suspended" : "active"),
      subscriptionStartDate: localAdminBiz?.subscription_start_date || "2026-01-01",
      subscriptionEndDate: localAdminBiz?.subscription_end_date || session.subscriptionEndDate || baseBiz.subscription_end_date || "2027-12-31",
      business: {
        ...baseBiz,
        ...(localBranding || {}),
        name: mergedName,
        brand_theme: sanitizeBrandTheme(localBranding?.brand_theme),
        attendance_enabled: features.attendanceEnabled,
        qr_attendance_enabled: features.qrAttendanceEnabled,
        manual_attendance_enabled: features.manualAttendanceEnabled,
        attendance_qr_token: features.attendanceQrToken,
        leads_management_enabled:
          localAdminBiz?.leads_management_enabled !== false &&
          baseBiz.leads_management_enabled !== false,
        member_limit_override: memberLimitOverride,
        member_capacity: memberCapacity,
      },
    };
  }

  return null;
}

export async function requireRole(role: AppRole) {
  await connection();
  const context = await getAuthContext();
  if (!context) redirect("/login");

  if (context.role !== role) {
    redirect(context.role === "super_admin" ? "/super-admin" : "/business");
  }

  if (role === "business_admin") {
    if (!context.businessId || !context.accountStatus) {
      redirect("/login?error=account_unavailable");
    }

    const today = new Date().toISOString().slice(0, 10);

    if (context.accountLifecycleStatus === "archived") {
      redirect("/account-status?reason=archived");
    }

    if (context.accountStatus === "suspended") {
      redirect("/account-status?reason=suspended");
    }

    if (
      context.subscriptionStatus === "expired" ||
      (context.subscriptionEndDate && context.subscriptionEndDate < today)
    ) {
      redirect("/account-status?reason=expired");
    }

    if (context.subscriptionStartDate && context.subscriptionStartDate > today) {
      redirect("/account-status?reason=not_started");
    }
  }

  return context;
}

export async function requireAnyApiRole(
  roles: AppRole[],
  options?: { includeCapacity?: boolean }
) {
  const noStoreHeaders = {
    "Cache-Control": "private, no-store, max-age=0",
    Vary: "Cookie",
  };
  const context = await getAuthContext({ includeCapacity: options?.includeCapacity === true });
  if (!context) {
    return {
      context: null,
      response: Response.json(
        { error: "Authentication required." },
        { status: 401, headers: noStoreHeaders }
      ),
    };
  }

  if (!roles.includes(context.role)) {
    return {
      context: null,
      response: Response.json(
        { error: "You are not authorized to perform this action." },
        { status: 403, headers: noStoreHeaders }
      ),
    };
  }

  if (context.role === "business_admin") {
    const today = new Date().toISOString().slice(0, 10);
    const blocked =
      !context.businessId ||
      context.accountLifecycleStatus === "archived" ||
      context.accountStatus !== "active" ||
      context.subscriptionStatus === "expired" ||
      Boolean(context.subscriptionStartDate && context.subscriptionStartDate > today) ||
      Boolean(context.subscriptionEndDate && context.subscriptionEndDate < today);

    if (blocked) {
      return {
        context: null,
        response: Response.json(
          {
            error:
              context.accountLifecycleStatus === "archived"
                ? "This business account is archived."
                : "This business account is not active or its subscription has expired.",
          },
          { status: 403, headers: noStoreHeaders }
        ),
      };
    }
  }

  return { context, response: null };
}

export async function requireApiRole(
  role: AppRole,
  options?: { includeCapacity?: boolean }
) {
  return requireAnyApiRole([role], options);
}
