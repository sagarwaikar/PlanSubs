import "server-only";

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { allowLocalFallback, escapeIlikePattern, validateSafeImageUrl } from "@/lib/security";
import { isMysqlConfigured } from "@/lib/db";
import {
  mysqlArchiveAdminBusiness,
  mysqlCreateAdminBusiness,
  mysqlGetAdminBusinessDetails,
  mysqlGetAdminPlatformSettings,
  mysqlListAdminActivityLogs,
  mysqlListAdminBusinesses,
  mysqlListAdminPayments,
  mysqlListAdminSaasPlans,
  mysqlListAdminSubscriptions,
  mysqlProcessAdminRenewal,
  mysqlRecordAdminPayment,
  mysqlResetAdminBusinessPassword,
  mysqlRestoreAdminBusiness,
  mysqlSaveAdminSaasPlan,
  mysqlUpdateAdminBusiness,
  mysqlUpdateAdminPaymentStatus,
  mysqlUpdateAdminPlatformSettings,
} from "@/lib/mysql-admin-server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { DEMO_BUSINESSES } from "@/lib/dev-auth";
import {
  generateBusinessUsernameFromMobile,
  isInternalAuthEmail,
  sanitizePublicEmail,
  usernameToAuthEmail,
  validateIndianMobile10,
} from "@/lib/auth-username";
import {
  getLocalBusinessAttendanceFeatures,
  updateLocalBusinessAttendanceFeatures,
} from "@/lib/business-features-server";
import { normalizePlanMaxMembers, parsePositiveCapacityInt } from "@/lib/member-capacity";
import { getBusinessesCapacityMap } from "@/lib/member-capacity-server";
import {
  emitSuperAdminBusinessSuspendedNotification,
  emitSuperAdminNewBusinessNotification,
  emitSuperAdminSubscriptionPaymentNotification,
  invalidateNotificationSyncCache,
} from "@/lib/notifications-server";
import type {
  ActivityLog,
  BusinessLifecycleStatus,
  BusinessCategory,
  MemberCapacitySummary,
  PlatformSettings,
  SaaSBillingCycle,
  SaaSPayment,
  SaaSPlan,
  SaaSSubscription,
} from "@/types";

export interface AdminBusinessRecord {
  id: string;
  business_code: string;
  name: string;
  owner_name: string;
  category: BusinessCategory;
  phone: string;
  email: string;
  address: string;
  logo_url: string;
  upi_id: string;
  upi_name: string;
  currency: string;
  timezone: string;
  account_status: "active" | "suspended";
  account_lifecycle_status: BusinessLifecycleStatus;
  deleted_at?: string | null;
  deleted_by?: string | null;
  deletion_reason?: string | null;
  previous_account_status?: "active" | "suspended" | null;
  restored_at?: string | null;
  restored_by?: string | null;
  status: "active" | "trial" | "past_due" | "suspended";
  subscription_plan: string;
  subscription_start_date: string;
  subscription_end_date: string;
  subscription_status: "active" | "trialing" | "past_due" | "expired" | "cancelled";
  attendance_enabled: boolean;
  qr_attendance_enabled: boolean;
  manual_attendance_enabled: boolean;
  membership_pause_enabled: boolean;
  grace_period_enabled: boolean;
  grace_period_enabled_at: string | null;
  grace_period_days: number;
  leads_management_enabled: boolean;
  public_enquiry_feature_enabled?: boolean;
  public_website_enabled?: boolean;
  public_username?: string | null;
  public_website_published?: boolean;
  public_page_mode?: "enquiry_only" | "full_website";
  public_enquiry_slug?: string | null;
  attendance_qr_token: string;
  attendance_latitude?: number | null;
  attendance_longitude?: number | null;
  attendance_records_count?: number;
  last_attendance_at?: string | null;
  member_count?: number | null;
  member_limit?: number | null;
  member_limit_override?: number | null;
  member_usage_percent?: number | null;
  member_capacity_remaining?: number | null;
  member_capacity_status?: MemberCapacitySummary["status"];
  member_capacity?: MemberCapacitySummary;
  created_at: string;
  business_admin: {
    user_id?: string;
    email: string;
    full_name: string;
    phone: string;
    username: string;
    last_login_at?: string | null;
  };
}

interface LocalAuthCredential {
  businessId: string;
  username: string;
  email: string;
  fullName: string;
  passwordHash: string;
  lastLoginAt?: string | null;
}

interface LocalAdminStore {
  businesses: AdminBusinessRecord[];
  credentials: LocalAuthCredential[];
  saasPlans: SaaSPlan[];
  saasSubscriptions: SaaSSubscription[];
  saasPayments: SaaSPayment[];
  logs: ActivityLog[];
  platformSettings: PlatformSettings;
}

const LOCAL_DIR = path.join(process.cwd(), ".memsubs-local-data");
const LOCAL_ADMIN_FILE = path.join(LOCAL_DIR, "admin-store.json");
const LOCAL_ATTENDANCE_FILE = path.join(LOCAL_DIR, "attendance.json");

const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
  platform_name: "MemSubs",
  support_email: "support@memsubs.plansubs.com",
  support_phone: "+91 98000 00000",
  default_currency: "INR",
  default_timezone: "Asia/Kolkata",
  default_trial_days: 14,
  renewal_reminder_days: 15,
  renewal_alert_template:
    "Dear {business_name} Owner, your MemSubs SaaS subscription ({plan_name}) is valid until {expiry_date}. Please renew to maintain uninterrupted access. Thank you!",
  super_admin_name: "Platform Super Admin",
  super_admin_email: "admin@memsubs.plansubs.com",
  enforce_strong_passwords: true,
  session_timeout_days: 30,
};

const DEFAULT_SAAS_PLANS: SaaSPlan[] = [
  {
    id: "saas-starter",
    name: "Starter",
    price: 999,
    billing_cycle: "monthly",
    duration_days: 30,
    is_active: true,
    max_members: 100,
    features: [
      "Up to 100 Members",
      "WhatsApp Click-to-Chat Reminders",
      "Dynamic UPI QR Collection",
      "Public Enquiry Form",
      "CSV/Excel Export",
    ],
  },
  {
    id: "saas-growth",
    name: "Growth",
    price: 1999,
    billing_cycle: "monthly",
    duration_days: 30,
    is_popular: true,
    is_active: true,
    max_members: 500,
    features: [
      "Up to 500 Members",
      "Full Lead Pipeline & Conversion",
      "Manual & QR Attendance Module",
      "Grace Period & Renewal Tracking",
      "Priority Support",
    ],
  },
  {
    id: "saas-pro",
    name: "Pro",
    price: 3499,
    billing_cycle: "monthly",
    duration_days: 30,
    is_active: true,
    max_members: 2000,
    features: [
      "Up to 2,000 Members",
      "Custom Business Branding",
      "Manual & QR Attendance Module",
      "Immutable Audit Logs",
      "Dedicated Onboarding Support",
    ],
  },
];

function hashLocalPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 32).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

function verifyLocalPasswordHash(password: string, storedHash: string): boolean {
  if (storedHash.startsWith("scrypt$")) {
    const parts = storedHash.split("$");
    if (parts.length !== 3) return false;
    const [, salt, expectedHex] = parts;
    const derived = crypto.scryptSync(password, salt, 32);
    const expected = Buffer.from(expectedHex, "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }
  // Legacy local dev fallback hash migration (constant-time)
  const legacy = crypto
    .createHash("sha256")
    .update(`memsubs-local-pw:${password}`)
    .digest("hex");
  const a = Buffer.from(legacy, "utf8");
  const b = Buffer.from(storedHash, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function getBillingCycleDurationDays(cycle: SaaSBillingCycle, customDays?: number): number {
  if (customDays && customDays > 0) return customDays;
  switch (cycle) {
    case "quarterly":
      return 90;
    case "half_yearly":
      return 180;
    case "annual":
      return 365;
    case "monthly":
    default:
      return 30;
  }
}

function normalizeMonthlyAmount(amount: number, cycle?: SaaSBillingCycle): number {
  switch (cycle) {
    case "quarterly":
      return Math.round(amount / 3);
    case "half_yearly":
      return Math.round(amount / 6);
    case "annual":
      return Math.round(amount / 12);
    default:
      return amount;
  }
}

function createSeedLocalAdminStore(): LocalAdminStore {
  const seedBusinesses: AdminBusinessRecord[] = Object.values(DEMO_BUSINESSES).map((b) => {
    const features = getLocalBusinessAttendanceFeatures(b.id, {
      attendanceEnabled: b.attendance_enabled !== false,
      qrAttendanceEnabled: Boolean(b.qr_attendance_enabled),
      manualAttendanceEnabled: b.manual_attendance_enabled !== false,
    });
    const isFitness = b.id === "biz-1";
    const isCoaching = b.id === "biz-2";
    const ownerName = isFitness
      ? "Rohit Verma"
      : isCoaching
        ? "Dr. K. Sharma"
        : "Vikram Rathore";
    const username = isFitness ? "fitness" : isCoaching ? "coaching" : "titan";
    const plan = isFitness ? "Growth" : "Starter";
    const endDate = b.subscription_end_date || "2027-12-31";
    const today = new Date().toISOString().slice(0, 10);
    const subStatus: AdminBusinessRecord["subscription_status"] =
      b.status === "suspended"
        ? "expired"
        : endDate < today
          ? "expired"
          : "active";

    return {
      id: b.id,
      business_code: `WAI-${b.id.toUpperCase()}`,
      name: b.name,
      owner_name: ownerName,
      category: b.category,
      phone: b.phone,
      email: b.email,
      address: b.address,
      logo_url: b.logo_url || "",
      upi_id: b.upi_id,
      upi_name: b.upi_name,
      currency: b.currency || "INR",
      timezone: b.timezone || "Asia/Kolkata",
      account_status: b.status === "suspended" ? "suspended" : "active",
      account_lifecycle_status: b.status === "suspended" ? "suspended" : "active",
      status: b.status,
      subscription_plan: plan,
      subscription_start_date: "2026-01-01",
      subscription_end_date: endDate,
      subscription_status: subStatus,
      attendance_enabled: features.attendanceEnabled,
      qr_attendance_enabled: features.qrAttendanceEnabled,
      manual_attendance_enabled: features.manualAttendanceEnabled,
      membership_pause_enabled: false,
      grace_period_enabled: false,
      leads_management_enabled: true,
      public_enquiry_feature_enabled: true,
      grace_period_enabled_at: null,
      grace_period_days: 3,
      attendance_qr_token: features.attendanceQrToken,
      created_at: b.created_at,
      business_admin: {
        user_id: `demo-${username}`,
        email: b.email,
        full_name: ownerName,
        phone: b.phone,
        username,
      },
    };
  });

  const seedSubs: SaaSSubscription[] = [
    {
      id: "sub-biz-1-initial",
      business_id: "biz-1",
      business_name: "Elite Fitness & CrossFit Gym",
      plan_id: "saas-growth",
      plan_name: "Growth",
      start_date: "2026-01-01",
      current_period_end: "2027-12-31",
      billing_amount: 1999,
      status: "active",
      action_type: "initial",
      created_at: "2026-01-15T10:00:00Z",
    },
    {
      id: "sub-biz-2-initial",
      business_id: "biz-2",
      business_name: "Apex Tuition & Coaching Centre",
      plan_id: "saas-starter",
      plan_name: "Starter",
      start_date: "2026-11-08",
      current_period_end: "2026-12-08",
      billing_amount: 999,
      status: "active",
      action_type: "initial",
      created_at: "2026-11-08T08:30:00Z",
    },
    {
      id: "sub-biz-suspended-initial",
      business_id: "biz-suspended",
      business_name: "Titan Sports & Fitness Academy",
      plan_id: "saas-starter",
      plan_name: "Starter",
      start_date: "2026-09-15",
      current_period_end: "2026-10-15",
      billing_amount: 999,
      status: "expired",
      action_type: "initial",
      created_at: "2026-09-15T10:00:00Z",
    },
  ];

  const seedPayments: SaaSPayment[] = [
    {
      id: "saas-pay-1",
      subscription_id: "sub-biz-1-initial",
      business_id: "biz-1",
      business_name: "Elite Fitness & CrossFit Gym",
      plan_name: "Growth",
      amount: 1999,
      payment_method: "upi",
      reference_no: "UPI-SAAS-9812",
      invoice_number: "INV-2026-001",
      status: "completed",
      paid_at: "2026-10-15T12:00:00Z",
    },
    {
      id: "saas-pay-2",
      subscription_id: "sub-biz-2-initial",
      business_id: "biz-2",
      business_name: "Apex Tuition & Coaching Centre",
      plan_name: "Starter",
      amount: 999,
      payment_method: "bank_transfer",
      reference_no: "NEFT-HDFC-8821",
      invoice_number: "INV-2026-002",
      status: "completed",
      paid_at: "2026-11-08T14:30:00Z",
    },
  ];

  const seedLogs: ActivityLog[] = [
    {
      id: "salog-1",
      business_id: "biz-2",
      user_name: "Platform Super Admin",
      entity_type: "saas",
      entity_id: "saas-pay-2",
      action: "SaaS Payment Recorded",
      description: "Recorded ₹999 from Apex Tuition & Coaching Centre (INV-2026-002)",
      created_at: "2026-11-08T14:30:00Z",
    },
    {
      id: "salog-2",
      business_id: "biz-1",
      user_name: "Platform Super Admin",
      entity_type: "saas",
      entity_id: "saas-pay-1",
      action: "SaaS Payment Recorded",
      description: "Recorded ₹1,999 from Elite Fitness & CrossFit Gym (INV-2026-001)",
      created_at: "2026-10-15T12:00:00Z",
    },
    {
      id: "salog-3",
      business_id: "biz-1",
      user_name: "Platform Super Admin",
      entity_type: "business",
      entity_id: "biz-1",
      action: "Business Onboarded",
      description: "Registered Elite Fitness & CrossFit Gym on Growth plan",
      created_at: "2026-01-15T10:00:00Z",
    },
  ];

  return {
    businesses: seedBusinesses,
    credentials: [],
    saasPlans: DEFAULT_SAAS_PLANS,
    saasSubscriptions: seedSubs,
    saasPayments: seedPayments,
    logs: seedLogs,
    platformSettings: DEFAULT_PLATFORM_SETTINGS,
  };
}

function readLocalAdminStore(): LocalAdminStore {
  const seed = createSeedLocalAdminStore();
  try {
    if (fs.existsSync(LOCAL_ADMIN_FILE)) {
      const raw = fs.readFileSync(LOCAL_ADMIN_FILE, "utf-8");
      const parsed = JSON.parse(raw) as Partial<LocalAdminStore>;
      return {
        businesses:
          Array.isArray(parsed.businesses) && parsed.businesses.length > 0
            ? parsed.businesses.map((business) => ({
                ...business,
                membership_pause_enabled: business.membership_pause_enabled === true,
                grace_period_enabled: business.grace_period_enabled === true,
                leads_management_enabled: business.leads_management_enabled !== false,
                public_enquiry_feature_enabled:
                  business.public_enquiry_feature_enabled !== false,
                grace_period_enabled_at: business.grace_period_enabled_at ?? null,
                grace_period_days: business.grace_period_days ?? 3,
              }))
            : seed.businesses,
        credentials: Array.isArray(parsed.credentials) ? parsed.credentials : [],
        saasPlans:
          Array.isArray(parsed.saasPlans) && parsed.saasPlans.length > 0
            ? parsed.saasPlans
            : seed.saasPlans,
        saasSubscriptions: Array.isArray(parsed.saasSubscriptions)
          ? parsed.saasSubscriptions
          : seed.saasSubscriptions,
        saasPayments: Array.isArray(parsed.saasPayments)
          ? parsed.saasPayments
          : seed.saasPayments,
        logs: Array.isArray(parsed.logs) ? parsed.logs : seed.logs,
        platformSettings: {
          ...DEFAULT_PLATFORM_SETTINGS,
          ...(parsed.platformSettings || {}),
        },
      };
    }
  } catch {
    // Fall back to seed
  }
  return seed;
}

function writeLocalAdminStore(data: LocalAdminStore) {
  try {
    if (!fs.existsSync(LOCAL_DIR)) fs.mkdirSync(LOCAL_DIR, { recursive: true });
    fs.writeFileSync(LOCAL_ADMIN_FILE, JSON.stringify(data, null, 2), "utf-8");
  } catch (err) {
    console.error("Failed to persist local admin store:", err);
  }
}

function readLocalAttendanceUsageByBusiness(): Map<string, { count: number; lastAt: string | null }> {
  const usage = new Map<string, { count: number; lastAt: string | null }>();
  try {
    if (fs.existsSync(LOCAL_ATTENDANCE_FILE)) {
      const raw = fs.readFileSync(LOCAL_ATTENDANCE_FILE, "utf-8");
      const parsed = JSON.parse(raw) as {
        records?: Array<{ business_id: string; created_at: string }>;
      };
      for (const rec of parsed.records ?? []) {
        const prev = usage.get(rec.business_id) || { count: 0, lastAt: null };
        prev.count += 1;
        if (!prev.lastAt || rec.created_at > prev.lastAt) {
          prev.lastAt = rec.created_at;
        }
        usage.set(rec.business_id, prev);
      }
    }
  } catch {
    // Ignore
  }
  return usage;
}

function pushLocalLog(
  store: LocalAdminStore,
  entry: Omit<ActivityLog, "id" | "created_at">
) {
  store.logs.unshift({
    ...entry,
    id: `salog-${crypto.randomUUID()}`,
    created_at: new Date().toISOString(),
  });
  if (store.logs.length > 300) store.logs.length = 300;
}

// ---------------------------------------------------------------------------
// Local credential helper (so businesses onboarded locally can log in)
// ---------------------------------------------------------------------------
export function verifyLocalAdminCreatedAccount(identifier: string, password: string) {
  const store = readLocalAdminStore();
  const norm = identifier.trim().toLowerCase();
  const cred = store.credentials.find(
    (c) =>
      (c.username.toLowerCase() === norm ||
        (c.email && !isInternalAuthEmail(c.email) && c.email.toLowerCase() === norm)) &&
      verifyLocalPasswordHash(password, c.passwordHash)
  );
  if (!cred) return null;
  const biz = store.businesses.find((b) => b.id === cred.businessId);
  if (!biz) return null;

  // Upgrade legacy SHA-256 local hash to salted scrypt on successful login
  if (!cred.passwordHash.startsWith("scrypt$")) {
    cred.passwordHash = hashLocalPassword(password);
  }
  const nowIso = new Date().toISOString();
  cred.lastLoginAt = nowIso;
  biz.business_admin.last_login_at = nowIso;
  writeLocalAdminStore(store);

  return { credential: cred, business: biz };
}

export function getLocalAdminBusinessById(businessId: string): AdminBusinessRecord | null {
  const store = readLocalAdminStore();
  return store.businesses.find((b) => b.id === businessId) || null;
}

export function listLocalAdminBusinesses(): AdminBusinessRecord[] {
  const store = readLocalAdminStore();
  return store.businesses;
}

// ---------------------------------------------------------------------------
// 1. LIST & GET BUSINESSES
// ---------------------------------------------------------------------------
export async function listAdminBusinesses(
  filterBusinessId?: string
): Promise<AdminBusinessRecord[]> {
  if (isMysqlConfigured()) {
    return mysqlListAdminBusinesses(filterBusinessId);
  }
  const admin = createSupabaseAdminClient();
  if (admin) {
    let query = admin.from("businesses").select("*");
    if (filterBusinessId) {
      query = query.eq("id", filterBusinessId).limit(1);
    } else {
      query = query.order("created_at", { ascending: false }).limit(500);
    }
    const { data: businesses, error } = await query;

    if (error || !businesses) {
      return [];
    }
    const ids = businesses.map((b) => b.id);
      const [{ data: profiles }, { data: attRows }, capacityMap] = await Promise.all([
        ids.length
          ? admin
              .from("profiles")
              .select("id,business_id,email,full_name,phone,username")
              .eq("role", "business_admin")
              .in("business_id", ids)
          : Promise.resolve({ data: [] }),
        ids.length
          ? admin
              .from("member_attendance")
              .select("business_id,created_at")
              .in("business_id", ids)
              .order("created_at", { ascending: false })
              .limit(5000)
          : Promise.resolve({ data: [] }),
        getBusinessesCapacityMap(
          businesses.map((b: Record<string, unknown>) => ({
            id: String(b.id),
            subscription_plan: String(b.subscription_plan || ""),
            member_limit_override: parsePositiveCapacityInt(b.member_limit_override),
          }))
        ),
      ]);

      const profileByBiz = new Map(
        (profiles ?? []).map((p: Record<string, unknown>) => [String(p.business_id), p])
      );
      const usageByBiz = new Map<string, { count: number; lastAt: string | null }>();
      for (const row of (attRows ?? []) as Array<{ business_id: string; created_at: string }>) {
        const prev = usageByBiz.get(row.business_id) || { count: 0, lastAt: null };
        prev.count += 1;
        if (!prev.lastAt || row.created_at > prev.lastAt) prev.lastAt = row.created_at;
        usageByBiz.set(row.business_id, prev);
      }

      return businesses.map((b: Record<string, unknown>) => {
        const prof = profileByBiz.get(String(b.id));
        const usage = usageByBiz.get(String(b.id));
        const capacity = capacityMap.get(String(b.id));
        return {
          id: String(b.id),
          business_code: String(b.business_code || `WAI-${String(b.id).slice(0, 8).toUpperCase()}`),
          name: String(b.name || ""),
          owner_name: String(b.owner_name || prof?.full_name || ""),
          category: (b.category as BusinessCategory) || "other",
          phone: String(b.phone || ""),
          email: sanitizePublicEmail(String(b.email || prof?.email || "")),
          address: String(b.address || ""),
          logo_url: String(b.logo_url || ""),
          upi_id: String(b.upi_id || ""),
          upi_name: String(b.upi_name || ""),
          currency: String(b.currency || "INR"),
          timezone: String(b.timezone || "Asia/Kolkata"),
          account_status: b.account_status === "suspended" ? "suspended" : "active",
          account_lifecycle_status:
            b.account_lifecycle_status === "archived"
              ? "archived"
              : b.account_status === "suspended"
                ? "suspended"
                : "active",
          deleted_at: typeof b.deleted_at === "string" ? b.deleted_at : null,
          deleted_by: typeof b.deleted_by === "string" ? b.deleted_by : null,
          deletion_reason: typeof b.deletion_reason === "string" ? b.deletion_reason : null,
          previous_account_status:
            b.previous_account_status === "suspended" || b.previous_account_status === "active"
              ? b.previous_account_status
              : null,
          restored_at: typeof b.restored_at === "string" ? b.restored_at : null,
          restored_by: typeof b.restored_by === "string" ? b.restored_by : null,
          status: (b.status as AdminBusinessRecord["status"]) || "active",
          subscription_plan: String(b.subscription_plan || "Starter"),
          subscription_start_date: String(b.subscription_start_date || ""),
          subscription_end_date: String(b.subscription_end_date || ""),
          subscription_status:
            (b.subscription_status as AdminBusinessRecord["subscription_status"]) || "active",
          attendance_enabled: b.attendance_enabled !== false,
          qr_attendance_enabled: Boolean(b.qr_attendance_enabled),
          manual_attendance_enabled: b.manual_attendance_enabled !== false,
          membership_pause_enabled: b.membership_pause_enabled === true,
          grace_period_enabled: b.grace_period_enabled === true,
          leads_management_enabled: b.leads_management_enabled !== false,
          public_enquiry_feature_enabled: b.public_enquiry_feature_enabled !== false,
          grace_period_enabled_at:
            typeof b.grace_period_enabled_at === "string" ? b.grace_period_enabled_at : null,
          grace_period_days: Number(b.grace_period_days || 3),
          attendance_qr_token: String(b.attendance_qr_token || ""),
          attendance_records_count: usage?.count ?? 0,
          last_attendance_at: usage?.lastAt ?? null,
          member_count: capacity?.member_count ?? null,
          member_limit: capacity?.member_limit ?? null,
          member_limit_override: parsePositiveCapacityInt(b.member_limit_override),
          member_usage_percent: capacity?.usage_percent ?? null,
          member_capacity_remaining: capacity?.remaining ?? null,
          member_capacity_status: capacity?.status ?? "unavailable",
          member_capacity: capacity,
          created_at: String(b.created_at || ""),
          business_admin: {
            user_id: prof?.id ? String(prof.id) : undefined,
            email: sanitizePublicEmail(String(b.email || prof?.email || "")),
            full_name: String(prof?.full_name || b.owner_name || ""),
            phone: String(prof?.phone || b.phone || ""),
            username: String(prof?.username || ""),
            last_login_at: null,
          },
        };
      });
  }

  if (!allowLocalFallback()) return [];

  const store = readLocalAdminStore();
  const targetLocalBusinesses = filterBusinessId
    ? store.businesses.filter((b) => b.id === filterBusinessId)
    : store.businesses;
  const usage = readLocalAttendanceUsageByBusiness();
  const credByBiz = new Map(store.credentials.map((c) => [c.businessId, c]));
  const capacityMap = await getBusinessesCapacityMap(
    targetLocalBusinesses.map((b) => ({
      id: b.id,
      subscription_plan: b.subscription_plan,
      member_limit_override: parsePositiveCapacityInt(b.member_limit_override),
    }))
  );
  return targetLocalBusinesses.map((b) => {
    const features = getLocalBusinessAttendanceFeatures(b.id, {
      attendanceEnabled: b.attendance_enabled,
      qrAttendanceEnabled: b.qr_attendance_enabled,
      manualAttendanceEnabled: b.manual_attendance_enabled,
      attendanceQrToken: b.attendance_qr_token,
    });
    const att = usage.get(b.id);
    const cred = credByBiz.get(b.id);
    const capacity = capacityMap.get(b.id);
    return {
      ...b,
      account_lifecycle_status: b.account_lifecycle_status || (b.account_status === "suspended" ? "suspended" : "active"),
      deleted_at: b.deleted_at ?? null,
      deleted_by: b.deleted_by ?? null,
      deletion_reason: b.deletion_reason ?? null,
      previous_account_status: b.previous_account_status ?? null,
      restored_at: b.restored_at ?? null,
      restored_by: b.restored_by ?? null,
      email: sanitizePublicEmail(b.email),
      attendance_enabled: features.attendanceEnabled,
      qr_attendance_enabled: features.qrAttendanceEnabled,
      manual_attendance_enabled: features.manualAttendanceEnabled,
      membership_pause_enabled: b.membership_pause_enabled === true,
      grace_period_enabled: b.grace_period_enabled === true,
      leads_management_enabled: b.leads_management_enabled !== false,
      public_enquiry_feature_enabled: b.public_enquiry_feature_enabled !== false,
      grace_period_enabled_at: b.grace_period_enabled_at ?? null,
      grace_period_days: b.grace_period_days || 3,
      attendance_qr_token: features.attendanceQrToken,
      attendance_records_count: att?.count ?? 0,
      last_attendance_at: att?.lastAt ?? null,
      member_count: capacity?.member_count ?? null,
      member_limit: capacity?.member_limit ?? null,
      member_limit_override: parsePositiveCapacityInt(b.member_limit_override),
      member_usage_percent: capacity?.usage_percent ?? null,
      member_capacity_remaining: capacity?.remaining ?? null,
      member_capacity_status: capacity?.status ?? "unavailable",
      member_capacity: capacity,
      business_admin: {
        ...b.business_admin,
        email: sanitizePublicEmail(b.business_admin.email),
        last_login_at: b.business_admin.last_login_at ?? cred?.lastLoginAt ?? null,
      },
    };
  });
}

export async function getAdminBusinessDetails(businessId: string) {
  if (isMysqlConfigured()) {
    return mysqlGetAdminBusinessDetails(businessId);
  }
  const businesses = await listAdminBusinesses(businessId);
  const business = businesses[0] || null;
  if (!business) return null;

  const admin = createSupabaseAdminClient();
  if (admin && business.business_admin.user_id) {
    try {
      const { data: userData } = await admin.auth.admin.getUserById(
        business.business_admin.user_id
      );
      if (userData?.user?.last_sign_in_at) {
        business.business_admin.last_login_at = userData.user.last_sign_in_at;
      }
    } catch {
      // Non-fatal: leave last_login_at as null if auth lookup fails
    }
  }

  const [subscriptions, payments, logs] = await Promise.all([
    listAdminSubscriptions(businessId),
    listAdminPayments(businessId),
    listAdminActivityLogs(businessId, 50),
  ]);

  return {
    business,
    subscriptions,
    payments,
    logs,
  };
}

// ---------------------------------------------------------------------------
// 2. CREATE / ONBOARD BUSINESS (Username + Password, Optional Email)
// ---------------------------------------------------------------------------
export async function createAdminBusiness(params: {
  name: string;
  ownerName: string;
  category: BusinessCategory;
  phone: string;
  email?: string;
  address?: string;
  upiId?: string;
  upiName?: string;
  logoUrl?: string;
  plan: string;
  memberLimitOverride?: number | null;
  subscriptionStartDate: string;
  subscriptionEndDate: string;
  accountStatus: "active" | "suspended";
  password: string;
  attendanceEnabled?: boolean;
  qrAttendanceEnabled?: boolean;
  manualAttendanceEnabled?: boolean;
  membershipPauseEnabled?: boolean;
  gracePeriodEnabled?: boolean;
  leadsManagementEnabled?: boolean;
  actorName: string;
}): Promise<
  | { ok: true; business: AdminBusinessRecord }
  | { ok: false; statusCode: number; error: string }
> {
  if (isMysqlConfigured()) {
    return mysqlCreateAdminBusiness(params);
  }
  const name = params.name.trim();
  const ownerName = params.ownerName.trim();
  const mobileValidation = validateIndianMobile10(params.phone || "");
  const email = (params.email || "").trim().toLowerCase();
  const address = (params.address || "").trim();
  const password = params.password;

  if (!name || !ownerName) {
    return {
      ok: false,
      statusCode: 400,
      error: "Business name, owner name, and registered mobile number are required.",
    };
  }
  if (!mobileValidation.ok) {
    return {
      ok: false,
      statusCode: 400,
      error: mobileValidation.error,
    };
  }
  const phone = mobileValidation.digits;
  const username = generateBusinessUsernameFromMobile(phone);
  if (!username) {
    return {
      ok: false,
      statusCode: 400,
      error: "Could not generate a valid username from the registered mobile number.",
    };
  }

  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, statusCode: 400, error: "Please enter a valid contact email or leave it blank." };
  }
  if (password.length < 8) {
    return { ok: false, statusCode: 400, error: "Initial password must be at least 8 characters." };
  }
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(params.subscriptionStartDate) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(params.subscriptionEndDate) ||
    params.subscriptionEndDate < params.subscriptionStartDate
  ) {
    return {
      ok: false,
      statusCode: 400,
      error: "Enter valid subscription start and expiry dates.",
    };
  }

  const businessCode = `WAI-${crypto.randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase()}`;
  const qrToken = `qr_${crypto.randomBytes(16).toString("hex")}`;
  const today = new Date().toISOString().slice(0, 10);
  const subStatus: AdminBusinessRecord["subscription_status"] =
    params.subscriptionEndDate < today ? "expired" : "active";
  const attendanceEnabled = params.attendanceEnabled !== false;
  const qrAttendanceEnabled = Boolean(params.qrAttendanceEnabled);
  const manualAttendanceEnabled = params.manualAttendanceEnabled !== false;
  const memberLimitOverride = parsePositiveCapacityInt(params.memberLimitOverride);
  const logoCheck = validateSafeImageUrl(params.logoUrl);
  if (!logoCheck.ok) {
    return { ok: false, statusCode: 400, error: logoCheck.error };
  }
  const safeLogoUrl = logoCheck.value;

  const admin = createSupabaseAdminClient();
  if (admin) {
    // Check username uniqueness first (case-insensitive, backed by profiles_username_unique)
    const { data: existingProfile } = await admin
      .from("profiles")
      .select("id")
      .ilike("username", username)
      .maybeSingle();
    if (existingProfile) {
      return {
        ok: false,
        statusCode: 409,
        error: `A business admin account with username "${username}" already exists for this mobile number. Duplicate accounts are not allowed.`,
      };
    }

    const { data: business, error: insertError } = await admin
      .from("businesses")
      .insert({
        business_code: businessCode,
        name,
        owner_name: ownerName,
        category: params.category,
        phone,
        email: email || null,
        address: address || null,
        logo_url: safeLogoUrl,
        upi_id: (params.upiId || "").trim(),
        upi_name: (params.upiName || "").trim(),
        status: params.accountStatus,
        account_status: params.accountStatus,
        account_lifecycle_status: params.accountStatus === "suspended" ? "suspended" : "active",
        subscription_plan: params.plan,
        member_limit_override: memberLimitOverride,
        subscription_start_date: params.subscriptionStartDate,
        subscription_end_date: params.subscriptionEndDate,
        subscription_status: subStatus,
        attendance_enabled: attendanceEnabled,
        qr_attendance_enabled: qrAttendanceEnabled,
        manual_attendance_enabled: manualAttendanceEnabled,
        membership_pause_enabled: params.membershipPauseEnabled === true,
        grace_period_enabled: params.gracePeriodEnabled === true,
        leads_management_enabled: params.leadsManagementEnabled === true,
        grace_period_enabled_at: null,
        grace_period_days: 3,
        attendance_qr_token: qrToken,
        currency: "INR",
      })
      .select("*")
      .single();

    if (!insertError && business) {
      const authEmail = usernameToAuthEmail(username);
      const { data: authUser, error: authError } = await admin.auth.admin.createUser({
        email: authEmail,
        password,
        email_confirm: true,
        user_metadata: {
          full_name: ownerName,
          phone,
          username,
        },
      });

      if (authError || !authUser?.user) {
        await admin.from("businesses").delete().eq("id", business.id);
        const isDuplicateAuth =
          authError?.message?.toLowerCase().includes("already") ||
          authError?.message?.toLowerCase().includes("registered");
        return {
          ok: false,
          statusCode: isDuplicateAuth ? 409 : 500,
          error: isDuplicateAuth
            ? `A business admin account with username "${username}" already exists for this mobile number. Duplicate accounts are not allowed.`
            : "Failed to create Business Admin login credentials.",
        };
      }

      const { error: profileError } = await admin.from("profiles").upsert({
        id: authUser.user.id,
        email: authEmail,
        username,
        full_name: ownerName,
        phone,
        role: "business_admin",
        business_id: business.id,
      });

      if (profileError) {
        await admin.auth.admin.deleteUser(authUser.user.id);
        await admin.from("businesses").delete().eq("id", business.id);
        const isUniqueViolation =
          profileError.code === "23505" ||
          profileError.message?.toLowerCase().includes("duplicate") ||
          profileError.message?.toLowerCase().includes("unique");
        return {
          ok: false,
          statusCode: isUniqueViolation ? 409 : 500,
          error: isUniqueViolation
            ? `A business admin account with username "${username}" already exists for this mobile number. Duplicate accounts are not allowed.`
            : "Could not link Business Admin profile to the new business.",
        };
      }

      // Create initial non-destructive SaaS subscription row if plan exists
      const { data: planRow } = await admin
        .from("saas_plans")
        .select("id,price,name")
        .ilike("name", escapeIlikePattern(params.plan))
        .limit(1)
        .maybeSingle();

      if (planRow) {
        await admin.from("saas_subscriptions").insert({
          business_id: business.id,
          saas_plan_id: planRow.id,
          plan_name: planRow.name,
          start_date: params.subscriptionStartDate,
          current_period_end: params.subscriptionEndDate,
          billing_amount: planRow.price,
          status: subStatus,
          action_type: "initial",
        });
      }

      await admin.from("activity_logs").insert({
        business_id: business.id,
        user_name: params.actorName,
        entity_type: "business",
        entity_id: business.id,
        action: "Business Onboarded",
        description: `Onboarded ${name} (${businessCode}) with username ${username} on ${params.plan}`,
      });

      const details = await getAdminBusinessDetails(business.id);
      if (details) {
        await emitSuperAdminNewBusinessNotification({
          businessId: business.id,
          businessName: name,
          planName: details.business.subscription_plan || params.plan,
        }).catch(() => undefined);
        return { ok: true, business: details.business };
      }
      return { ok: false, statusCode: 500, error: "Business was created but could not be loaded." };
    }
    return { ok: false, statusCode: 500, error: insertError?.message || "Could not create business record." };
  }

  if (!allowLocalFallback()) {
    return { ok: false, statusCode: 503, error: "Platform database service is unavailable." };
  }

  // Local dev persisted fallback
  const store = readLocalAdminStore();
  const lowerUsername = username.toLowerCase();
  if (
    store.businesses.some((b) => b.business_admin.username.toLowerCase() === lowerUsername) ||
    store.credentials.some((c) => c.username.toLowerCase() === lowerUsername)
  ) {
    return {
      ok: false,
      statusCode: 409,
      error: `A business admin account with username "${username}" already exists for this mobile number. Duplicate accounts are not allowed.`,
    };
  }

  const newBizId = `biz-${Date.now()}`;
  const nowIso = new Date().toISOString();
  const matchedPlan =
    store.saasPlans.find((p) => p.name.toLowerCase() === params.plan.toLowerCase()) ||
    store.saasPlans[0];

  const newBusiness: AdminBusinessRecord = {
    id: newBizId,
    business_code: businessCode,
    name,
    owner_name: ownerName,
    category: params.category,
    phone,
    email,
    address,
    logo_url: safeLogoUrl || "",
    upi_id: (params.upiId || "").trim(),
    upi_name: (params.upiName || "").trim(),
    currency: "INR",
    timezone: "Asia/Kolkata",
    account_status: params.accountStatus,
    account_lifecycle_status: params.accountStatus === "suspended" ? "suspended" : "active",
    status: params.accountStatus,
    subscription_plan: matchedPlan?.name || params.plan,
    member_limit_override: memberLimitOverride,
    subscription_start_date: params.subscriptionStartDate,
    subscription_end_date: params.subscriptionEndDate,
    subscription_status: subStatus,
    attendance_enabled: attendanceEnabled,
    qr_attendance_enabled: qrAttendanceEnabled,
    manual_attendance_enabled: manualAttendanceEnabled,
    membership_pause_enabled: params.membershipPauseEnabled === true,
    grace_period_enabled: params.gracePeriodEnabled === true,
    leads_management_enabled: params.leadsManagementEnabled === true,
    grace_period_enabled_at: null,
    grace_period_days: 3,
    attendance_qr_token: qrToken,
    attendance_records_count: 0,
    last_attendance_at: null,
    created_at: nowIso,
    business_admin: {
      user_id: `local-${username}`,
      email,
      full_name: ownerName,
      phone,
      username,
      last_login_at: null,
    },
  };

  store.businesses.unshift(newBusiness);
  store.credentials.push({
    businessId: newBizId,
    username,
    email,
    fullName: ownerName,
    passwordHash: hashLocalPassword(password),
    lastLoginAt: null,
  });

  store.saasSubscriptions.unshift({
    id: `sub-${Date.now()}`,
    business_id: newBizId,
    business_name: name,
    plan_id: matchedPlan?.id || "saas-starter",
    plan_name: matchedPlan?.name || params.plan,
    start_date: params.subscriptionStartDate,
    current_period_end: params.subscriptionEndDate,
    billing_amount: matchedPlan?.price || 999,
    status: subStatus,
    action_type: "initial",
    created_at: nowIso,
  });

  pushLocalLog(store, {
    business_id: newBizId,
    user_name: params.actorName,
    entity_type: "business",
    entity_id: newBizId,
    action: "Business Onboarded",
    description: `Onboarded ${name} (${businessCode}) with username ${username} on ${newBusiness.subscription_plan}`,
  });

  updateLocalBusinessAttendanceFeatures(newBizId, {
    attendanceEnabled,
    qrAttendanceEnabled,
    manualAttendanceEnabled,
    attendanceQrToken: qrToken,
  });

  writeLocalAdminStore(store);
  await emitSuperAdminNewBusinessNotification({
    businessId: newBizId,
    businessName: name,
    planName: newBusiness.subscription_plan,
  }).catch(() => undefined);
  return { ok: true, business: newBusiness };
}

// ---------------------------------------------------------------------------
// 3. UPDATE BUSINESS (Details, Owner, Status, Subscription, Feature Flags)
// ---------------------------------------------------------------------------
export async function updateAdminBusiness(params: {
  businessId: string;
  actorName: string;
  updates: {
    name?: string;
    ownerName?: string;
    category?: BusinessCategory;
    phone?: string;
    email?: string;
    address?: string;
    upiId?: string;
    upiName?: string;
    logoUrl?: string;
    accountStatus?: "active" | "suspended";
    plan?: string;
    memberLimitOverride?: number | null;
    subscriptionStartDate?: string;
    subscriptionEndDate?: string;
    attendanceEnabled?: boolean;
    qrAttendanceEnabled?: boolean;
    manualAttendanceEnabled?: boolean;
    membershipPauseEnabled?: boolean;
    gracePeriodEnabled?: boolean;
    leadsManagementEnabled?: boolean;
    publicEnquiryFeatureEnabled?: boolean;
    publicWebsiteEnabled?: boolean;
    publicUsername?: string | null;
    regenerateQrToken?: boolean;
  };
}): Promise<
  | { ok: true; business: AdminBusinessRecord }
  | { ok: false; statusCode: number; error: string }
> {
  if (isMysqlConfigured()) {
    return mysqlUpdateAdminBusiness(params);
  }
  const { businessId, actorName, updates } = params;
  const dbUpdate: Record<string, string | number | boolean | null> = {};
  const changedLabels: string[] = [];

  if (typeof updates.name === "string" && updates.name.trim()) {
    dbUpdate.name = updates.name.trim().slice(0, 140);
    changedLabels.push("business name");
  }
  if (typeof updates.ownerName === "string" && updates.ownerName.trim()) {
    dbUpdate.owner_name = updates.ownerName.trim().slice(0, 120);
    changedLabels.push("owner name");
  }
  if (updates.category) {
    dbUpdate.category = updates.category;
    changedLabels.push("category");
  }
  if (typeof updates.phone === "string" && updates.phone.trim()) {
    dbUpdate.phone = updates.phone.trim().slice(0, 32);
    changedLabels.push("phone");
  }
  if (typeof updates.email === "string") {
    const cleanEmail = updates.email.trim().toLowerCase();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { ok: false, statusCode: 400, error: "Invalid contact email address." };
    }
    dbUpdate.email = cleanEmail || null;
    changedLabels.push("email");
  }
  if (typeof updates.address === "string") {
    dbUpdate.address = updates.address.trim().slice(0, 500);
    changedLabels.push("address");
  }
  if (typeof updates.upiId === "string") {
    dbUpdate.upi_id = updates.upiId.trim().slice(0, 120);
    changedLabels.push("UPI ID");
  }
  if (typeof updates.upiName === "string") {
    dbUpdate.upi_name = updates.upiName.trim().slice(0, 120);
    changedLabels.push("UPI display name");
  }
  if (typeof updates.logoUrl === "string") {
    const logoCheck = validateSafeImageUrl(updates.logoUrl);
    if (!logoCheck.ok) {
      return { ok: false, statusCode: 400, error: logoCheck.error };
    }
    dbUpdate.logo_url = logoCheck.value;
    changedLabels.push("business logo");
  }
  if (updates.accountStatus === "active" || updates.accountStatus === "suspended") {
    dbUpdate.account_status = updates.accountStatus;
    dbUpdate.status = updates.accountStatus;
    changedLabels.push(`account status (${updates.accountStatus})`);
  }
  if (typeof updates.plan === "string" && updates.plan.trim()) {
    dbUpdate.subscription_plan = updates.plan.trim();
    changedLabels.push(`plan (${updates.plan.trim()})`);
  }
  if (updates.memberLimitOverride !== undefined) {
    const parsedOverride =
      updates.memberLimitOverride === null
        ? null
        : parsePositiveCapacityInt(updates.memberLimitOverride);
    if (updates.memberLimitOverride !== null && parsedOverride === null) {
      return {
        ok: false,
        statusCode: 400,
        error: "Member capacity override must be a positive whole number or left blank.",
      };
    }
    dbUpdate.member_limit_override = parsedOverride;
    changedLabels.push(
      parsedOverride === null
        ? "cleared individual capacity override"
        : `capacity override (${parsedOverride})`
    );
  }
  if (
    typeof updates.subscriptionStartDate === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(updates.subscriptionStartDate)
  ) {
    dbUpdate.subscription_start_date = updates.subscriptionStartDate;
    changedLabels.push("subscription start date");
  }
  if (
    typeof updates.subscriptionEndDate === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(updates.subscriptionEndDate)
  ) {
    dbUpdate.subscription_end_date = updates.subscriptionEndDate;
    dbUpdate.subscription_status =
      updates.subscriptionEndDate < new Date().toISOString().slice(0, 10) ? "expired" : "active";
    changedLabels.push("subscription expiry date");
  }
  if (typeof updates.attendanceEnabled === "boolean") {
    dbUpdate.attendance_enabled = updates.attendanceEnabled;
    changedLabels.push(`attendance (${updates.attendanceEnabled ? "enabled" : "disabled"})`);
  }
  if (typeof updates.qrAttendanceEnabled === "boolean") {
    dbUpdate.qr_attendance_enabled = updates.qrAttendanceEnabled;
    changedLabels.push(`QR attendance (${updates.qrAttendanceEnabled ? "enabled" : "disabled"})`);
  }
  if (typeof updates.manualAttendanceEnabled === "boolean") {
    dbUpdate.manual_attendance_enabled = updates.manualAttendanceEnabled;
    changedLabels.push(
      `manual attendance (${updates.manualAttendanceEnabled ? "enabled" : "disabled"})`
    );
  }
  if (typeof updates.membershipPauseEnabled === "boolean") {
    dbUpdate.membership_pause_enabled = updates.membershipPauseEnabled;
    changedLabels.push(`membership pause availability (${updates.membershipPauseEnabled ? "enabled" : "disabled"})`);
  }
  if (typeof updates.gracePeriodEnabled === "boolean") {
    dbUpdate.grace_period_enabled = updates.gracePeriodEnabled;
    changedLabels.push(`grace period availability (${updates.gracePeriodEnabled ? "enabled" : "disabled"})`);
  }
  if (typeof updates.leadsManagementEnabled === "boolean") {
    dbUpdate.leads_management_enabled = updates.leadsManagementEnabled;
    changedLabels.push(`Leads Management (${updates.leadsManagementEnabled ? "enabled" : "disabled"})`);
  }
  if (typeof updates.publicEnquiryFeatureEnabled === "boolean") {
    dbUpdate.public_enquiry_feature_enabled = updates.publicEnquiryFeatureEnabled;
    changedLabels.push(
      `Public Enquiry Form (${updates.publicEnquiryFeatureEnabled ? "enabled" : "disabled"})`
    );
  }
  if (updates.publicUsername !== undefined) {
    dbUpdate.public_username =
      updates.publicUsername === null ? null : updates.publicUsername.trim().toLowerCase();
  }
  if (typeof updates.publicWebsiteEnabled === "boolean") {
    dbUpdate.public_website_enabled = updates.publicWebsiteEnabled;
  }
  if (updates.regenerateQrToken) {
    dbUpdate.attendance_qr_token = `qr_${crypto.randomBytes(16).toString("hex")}`;
    changedLabels.push("regenerated attendance QR token");
  }

  if (Object.keys(dbUpdate).length === 0) {
    return { ok: false, statusCode: 400, error: "No valid changes supplied." };
  }

  const admin = createSupabaseAdminClient();
  if (admin) {
    let previousAccountStatus: string | null = null;
    if (typeof updates.gracePeriodEnabled === "boolean" || updates.accountStatus === "suspended") {
      const { data: current, error: currentError } = await admin
        .from("businesses")
        .select("grace_period_enabled,account_status")
        .eq("id", businessId)
        .maybeSingle();
      if (currentError) {
        return { ok: false, statusCode: 500, error: "Could not verify business settings." };
      }
      if (!current) return { ok: false, statusCode: 404, error: "Business not found." };
      previousAccountStatus = current.account_status ? String(current.account_status) : null;
      if (
        typeof updates.gracePeriodEnabled === "boolean" &&
        (current.grace_period_enabled === true) !== updates.gracePeriodEnabled
      ) {
        dbUpdate.grace_period_enabled_at = updates.gracePeriodEnabled
          ? new Date().toISOString()
          : null;
      }
    }

    const { data, error } = await admin
      .from("businesses")
      .update(dbUpdate)
      .eq("id", businessId)
      .select("*")
      .maybeSingle();

    if (!error && data) {
      if (updates.ownerName || updates.phone) {
        await admin
          .from("profiles")
          .update({
            ...(updates.ownerName ? { full_name: updates.ownerName.trim() } : {}),
            ...(updates.phone ? { phone: updates.phone.trim() } : {}),
          })
          .eq("business_id", businessId)
          .eq("role", "business_admin");
      }

      await admin.from("activity_logs").insert({
        business_id: businessId,
        user_name: actorName,
        entity_type: "business",
        entity_id: businessId,
        action: "Business Updated",
        description: `Updated ${data.name}: ${changedLabels.join(", ")}`,
      });

      const details = await getAdminBusinessDetails(businessId);
      if (details) {
        if (updates.accountStatus === "suspended" && previousAccountStatus !== "suspended") {
          await emitSuperAdminBusinessSuspendedNotification({
            businessId,
            businessName: details.business.name,
          }).catch(() => undefined);
        } else {
          invalidateNotificationSyncCache("super_admin", null);
        }
        return { ok: true, business: details.business };
      }
      return { ok: false, statusCode: 500, error: "Business was updated but could not be reloaded." };
    }
    return {
      ok: false,
      statusCode: error ? 500 : 404,
      error: error ? "Could not update business details." : "Business not found.",
    };
  }

  if (!allowLocalFallback()) {
    return { ok: false, statusCode: 503, error: "Platform database service is unavailable." };
  }

  // Local dev fallback
  const store = readLocalAdminStore();
  const biz = store.businesses.find((b) => b.id === businessId);
  if (!biz) {
    return { ok: false, statusCode: 404, error: "Business not found." };
  }
  const previousLocalAccountStatus = biz.account_status;

  if (typeof dbUpdate.name === "string") biz.name = dbUpdate.name;
  if (typeof dbUpdate.owner_name === "string") {
    biz.owner_name = dbUpdate.owner_name;
    biz.business_admin.full_name = dbUpdate.owner_name;
  }
  if (updates.category) biz.category = updates.category;
  if (typeof dbUpdate.phone === "string") {
    biz.phone = dbUpdate.phone;
    biz.business_admin.phone = dbUpdate.phone;
  }
  if (dbUpdate.email !== undefined) {
    biz.email = typeof dbUpdate.email === "string" ? dbUpdate.email : "";
  }
  if (typeof dbUpdate.address === "string") biz.address = dbUpdate.address;
  if (typeof dbUpdate.upi_id === "string") biz.upi_id = dbUpdate.upi_id;
  if (typeof dbUpdate.upi_name === "string") biz.upi_name = dbUpdate.upi_name;
  if (updates.accountStatus) {
    biz.account_status = updates.accountStatus;
    biz.status = updates.accountStatus;
  }
  if (typeof dbUpdate.subscription_plan === "string") {
    biz.subscription_plan = dbUpdate.subscription_plan;
  }
  if (dbUpdate.member_limit_override !== undefined) {
    biz.member_limit_override =
      typeof dbUpdate.member_limit_override === "number"
        ? dbUpdate.member_limit_override
        : null;
  }
  if (typeof dbUpdate.subscription_start_date === "string") {
    biz.subscription_start_date = dbUpdate.subscription_start_date;
  }
  if (typeof dbUpdate.subscription_end_date === "string") {
    biz.subscription_end_date = dbUpdate.subscription_end_date;
    biz.subscription_status = dbUpdate.subscription_status as AdminBusinessRecord["subscription_status"];
  }

  const nextFeatures = updateLocalBusinessAttendanceFeatures(businessId, {
    attendanceEnabled: updates.attendanceEnabled,
    qrAttendanceEnabled: updates.qrAttendanceEnabled,
    manualAttendanceEnabled: updates.manualAttendanceEnabled,
    regenerateQrToken: updates.regenerateQrToken,
  });

  biz.attendance_enabled = nextFeatures.attendanceEnabled;
  biz.qr_attendance_enabled = nextFeatures.qrAttendanceEnabled;
  biz.manual_attendance_enabled = nextFeatures.manualAttendanceEnabled;
  if (typeof updates.membershipPauseEnabled === "boolean") {
    biz.membership_pause_enabled = updates.membershipPauseEnabled;
  }
  if (typeof updates.gracePeriodEnabled === "boolean") {
    if (biz.grace_period_enabled !== updates.gracePeriodEnabled) {
      biz.grace_period_enabled_at = updates.gracePeriodEnabled
        ? new Date().toISOString()
        : null;
    }
    biz.grace_period_enabled = updates.gracePeriodEnabled;
  }
  if (typeof updates.leadsManagementEnabled === "boolean") {
    biz.leads_management_enabled = updates.leadsManagementEnabled;
  }
  if (typeof updates.publicEnquiryFeatureEnabled === "boolean") {
    biz.public_enquiry_feature_enabled = updates.publicEnquiryFeatureEnabled;
  }
  if (updates.publicUsername !== undefined) {
    if (updates.publicUsername === null || updates.publicUsername.trim() === "") {
      biz.public_username = null;
      changedLabels.push("cleared public username");
    } else {
      const { validatePublicUsername } = await import("@/lib/public-website");
      const check = validatePublicUsername(updates.publicUsername);
      if (!check.valid) {
        return { ok: false, statusCode: 400, error: check.error || "Invalid username." };
      }
      const conflict = store.businesses.find(
        (other) =>
          other.id !== businessId &&
          (other.public_username || "").trim().toLowerCase() === check.username
      );
      if (conflict) {
        return {
          ok: false,
          statusCode: 409,
          error: `Username "${check.username}" is already assigned to ${conflict.name}.`,
        };
      }
      biz.public_username = check.username;
      changedLabels.push(`public username (${check.username})`);
    }
  }
  if (typeof updates.publicWebsiteEnabled === "boolean") {
    if (updates.publicWebsiteEnabled && !biz.public_username) {
      return {
        ok: false,
        statusCode: 400,
        error: "Assign a unique public username before enabling the Public Website feature.",
      };
    }
    biz.public_website_enabled = updates.publicWebsiteEnabled;
    changedLabels.push(`Public Website (${updates.publicWebsiteEnabled ? "enabled" : "disabled"})`);
  }
  biz.attendance_qr_token = nextFeatures.attendanceQrToken;

  pushLocalLog(store, {
    business_id: businessId,
    user_name: actorName,
    entity_type: "business",
    entity_id: businessId,
    action: "Business Updated",
    description: `Updated ${biz.name}: ${changedLabels.join(", ")}`,
  });

  writeLocalAdminStore(store);
  if (updates.accountStatus === "suspended" && previousLocalAccountStatus !== "suspended") {
    await emitSuperAdminBusinessSuspendedNotification({
      businessId,
      businessName: biz.name,
    }).catch(() => undefined);
  } else {
    invalidateNotificationSyncCache("super_admin", null);
  }
  return { ok: true, business: biz };
}

export async function archiveAdminBusiness(params: {
  businessId: string;
  actorName: string;
  actorUserId?: string | null;
  reason: string;
}): Promise<{ ok: true; business: AdminBusinessRecord } | { ok: false; statusCode: number; error: string }> {
  if (isMysqlConfigured()) {
    return mysqlArchiveAdminBusiness(params);
  }
  const reason = params.reason.trim().slice(0, 1000);
  if (!reason) return { ok: false, statusCode: 400, error: "A deletion reason is required." };

  const admin = createSupabaseAdminClient();
  if (admin) {
    const { data: business, error: readError } = await admin
      .from("businesses")
      .select("*")
      .eq("id", params.businessId)
      .maybeSingle();
    if (readError) return { ok: false, statusCode: 500, error: "Could not verify the business." };
    if (!business) return { ok: false, statusCode: 404, error: "Business not found." };
    if (business.account_lifecycle_status === "archived") {
      return { ok: false, statusCode: 409, error: "This business is already archived." };
    }

    const featureSnapshot = {
      attendance_enabled: business.attendance_enabled,
      qr_attendance_enabled: business.qr_attendance_enabled,
      manual_attendance_enabled: business.manual_attendance_enabled,
      membership_pause_enabled: business.membership_pause_enabled,
      grace_period_enabled: business.grace_period_enabled,
      leads_management_enabled: business.leads_management_enabled,
    };
    const deletedAt = new Date().toISOString();
    const { error } = await admin
      .from("businesses")
      .update({
        account_lifecycle_status: "archived",
        deleted_at: deletedAt,
        deleted_by: params.actorName,
        deletion_reason: reason,
        previous_account_status: business.account_status,
        previous_subscription_status: business.subscription_status,
        previous_feature_configuration: featureSnapshot,
      })
      .eq("id", params.businessId)
      .neq("account_lifecycle_status", "archived");
    if (error) return { ok: false, statusCode: 500, error: "Business could not be archived." };

    await admin.from("platform_business_lifecycle_audit").insert({
      business_id: params.businessId,
      business_name: String(business.name || ""),
      action: "soft_delete",
      reason,
      actor_user_id: params.actorUserId || null,
      actor_name: params.actorName,
      permission_used: "business.archive",
      validation_result: { lifecycle_status: "archived" },
      retained_record_summary: { preserved: true },
    });
    const details = await getAdminBusinessDetails(params.businessId);
    if (details) return { ok: true, business: details.business };
    return { ok: false, statusCode: 500, error: "Business was archived but could not be reloaded." };
  }

  if (!allowLocalFallback()) {
    return { ok: false, statusCode: 503, error: "Platform database service is unavailable." };
  }

  const store = readLocalAdminStore();
  const business = store.businesses.find((item) => item.id === params.businessId);
  if (!business) return { ok: false, statusCode: 404, error: "Business not found." };
  if (business.account_lifecycle_status === "archived") {
    return { ok: false, statusCode: 409, error: "This business is already archived." };
  }
  business.account_lifecycle_status = "archived";
  business.deleted_at = new Date().toISOString();
  business.deleted_by = params.actorName;
  business.deletion_reason = reason;
  business.previous_account_status = business.account_status;
  pushLocalLog(store, {
    business_id: business.id,
    user_name: params.actorName,
    entity_type: "business_lifecycle",
    entity_id: business.id,
    action: "Business Archived",
    description: `Archived ${business.name}: ${reason}`,
  });
  writeLocalAdminStore(store);
  return { ok: true, business };
}

export async function restoreAdminBusiness(params: {
  businessId: string;
  actorName: string;
  actorUserId?: string | null;
}): Promise<{ ok: true; business: AdminBusinessRecord } | { ok: false; statusCode: number; error: string }> {
  if (isMysqlConfigured()) {
    return mysqlRestoreAdminBusiness(params);
  }
  const admin = createSupabaseAdminClient();
  if (admin) {
    const { data: business, error: readError } = await admin
      .from("businesses")
      .select("*")
      .eq("id", params.businessId)
      .maybeSingle();
    if (readError) return { ok: false, statusCode: 500, error: "Could not verify the business." };
    if (!business) return { ok: false, statusCode: 404, error: "Business not found." };
    if (business.account_lifecycle_status !== "archived") {
      return { ok: false, statusCode: 409, error: "Only archived businesses can be restored." };
    }
    const previous = business.previous_account_status === "suspended" ? "suspended" : "active";
    const { error } = await admin
      .from("businesses")
      .update({
        account_lifecycle_status: previous,
        account_status: previous,
        status: previous,
        restored_at: new Date().toISOString(),
        restored_by: params.actorName,
      })
      .eq("id", params.businessId)
      .eq("account_lifecycle_status", "archived");
    if (error) return { ok: false, statusCode: 500, error: "Business could not be restored." };
    await admin.from("platform_business_lifecycle_audit").insert({
      business_id: params.businessId,
      business_name: String(business.name || ""),
      action: "restore",
      reason: "Business restored by authorized Super Admin.",
      actor_user_id: params.actorUserId || null,
      actor_name: params.actorName,
      permission_used: "business.restore",
      validation_result: { restored_to: previous },
    });
    const details = await getAdminBusinessDetails(params.businessId);
    if (details) return { ok: true, business: details.business };
    return { ok: false, statusCode: 500, error: "Business was restored but could not be reloaded." };
  }

  if (!allowLocalFallback()) {
    return { ok: false, statusCode: 503, error: "Platform database service is unavailable." };
  }

  const store = readLocalAdminStore();
  const business = store.businesses.find((item) => item.id === params.businessId);
  if (!business) return { ok: false, statusCode: 404, error: "Business not found." };
  if (business.account_lifecycle_status !== "archived") {
    return { ok: false, statusCode: 409, error: "Only archived businesses can be restored." };
  }
  const previous = business.previous_account_status === "suspended" ? "suspended" : "active";
  business.account_lifecycle_status = previous;
  business.account_status = previous;
  business.status = previous;
  business.restored_at = new Date().toISOString();
  business.restored_by = params.actorName;
  pushLocalLog(store, {
    business_id: business.id,
    user_name: params.actorName,
    entity_type: "business_lifecycle",
    entity_id: business.id,
    action: "Business Restored",
    description: `Restored ${business.name} to ${previous}.`,
  });
  writeLocalAdminStore(store);
  return { ok: true, business };
}

// ---------------------------------------------------------------------------
// 4. RESET BUSINESS ADMIN PASSWORD
// ---------------------------------------------------------------------------
export async function resetAdminBusinessPassword(params: {
  businessId: string;
  password: string;
  actorName: string;
}): Promise<{ ok: true; message: string } | { ok: false; statusCode: number; error: string }> {
  if (isMysqlConfigured()) {
    return mysqlResetAdminBusinessPassword(params);
  }
  const { businessId, password, actorName } = params;
  if (password.length < 8) {
    return { ok: false, statusCode: 400, error: "New password must be at least 8 characters." };
  }

  const admin = createSupabaseAdminClient();
  if (admin) {
    const { data: profile } = await admin
      .from("profiles")
      .select("id,username")
      .eq("business_id", businessId)
      .eq("role", "business_admin")
      .maybeSingle();

    if (profile?.id) {
      const { error } = await admin.auth.admin.updateUserById(profile.id, { password });
      if (error) {
        return { ok: false, statusCode: 500, error: error.message || "Could not reset password." };
      }

      await admin.from("activity_logs").insert({
        business_id: businessId,
        user_name: actorName,
        entity_type: "business",
        entity_id: businessId,
        action: "Password Reset",
        description: `Super Admin reset login password for username "${profile.username}"`,
      });

      return {
        ok: true,
        message: `Password updated for username "${profile.username}". Share it securely with the business owner.`,
      };
    }
    return { ok: false, statusCode: 404, error: "Business Admin account not found." };
  }

  if (!allowLocalFallback()) {
    return { ok: false, statusCode: 503, error: "Platform database service is unavailable." };
  }

  // Local dev fallback
  const store = readLocalAdminStore();
  const biz = store.businesses.find((b) => b.id === businessId);
  if (!biz) return { ok: false, statusCode: 404, error: "Business not found." };

  const existingCred = store.credentials.find((c) => c.businessId === businessId);
  if (existingCred) {
    existingCred.passwordHash = hashLocalPassword(password);
  } else {
    store.credentials.push({
      businessId,
      username: biz.business_admin.username,
      email: biz.business_admin.email,
      fullName: biz.owner_name,
      passwordHash: hashLocalPassword(password),
    });
  }

  pushLocalLog(store, {
    business_id: businessId,
    user_name: actorName,
    entity_type: "business",
    entity_id: businessId,
    action: "Password Reset",
    description: `Super Admin reset login password for ${biz.name} (${biz.business_admin.username})`,
  });

  writeLocalAdminStore(store);
  return {
    ok: true,
    message: `Password updated for username "${biz.business_admin.username}". Share it securely with the business owner.`,
  };
}

// ---------------------------------------------------------------------------
// 5. SAAS PAYMENTS (Strictly isolated from member_payments)
// ---------------------------------------------------------------------------
export async function listAdminPayments(businessId?: string): Promise<SaaSPayment[]> {
  if (isMysqlConfigured()) {
    return mysqlListAdminPayments(businessId);
  }
  const admin = createSupabaseAdminClient();
  if (admin) {
    let query = admin
      .from("saas_payments")
      .select("*, businesses(name)")
      .order("paid_at", { ascending: false })
      .limit(500);
    if (businessId) query = query.eq("business_id", businessId);
    const { data, error } = await query;
    if (error || !data) return [];
    return data.map((row: Record<string, unknown>) => {
        const biz = row.businesses as { name?: string } | null;
        return {
          id: String(row.id),
          subscription_id: String(row.subscription_id || ""),
          business_id: String(row.business_id),
          business_name: biz?.name || "Business",
          plan_name: typeof row.plan_name === "string" ? row.plan_name : undefined,
          amount: Number(row.amount || 0),
          payment_method: row.payment_method as SaaSPayment["payment_method"],
          reference_no: String(row.reference_no || ""),
          invoice_number: String(row.invoice_number || ""),
          status: (row.status as SaaSPayment["status"]) || "completed",
          notes: typeof row.notes === "string" ? row.notes : undefined,
          paid_at: String(row.paid_at || ""),
        };
      });
  }

  if (!allowLocalFallback()) return [];

  const store = readLocalAdminStore();
  return store.saasPayments
    .filter((p) => (!businessId ? true : p.business_id === businessId))
    .sort((a, b) => (a.paid_at < b.paid_at ? 1 : -1));
}

export async function recordAdminPayment(params: {
  businessId: string;
  amount: number;
  paymentMethod: SaaSPayment["payment_method"];
  referenceNo?: string;
  status?: SaaSPayment["status"];
  paidAt?: string;
  notes?: string;
  extendDays?: number;
  actorName: string;
}): Promise<{ ok: true; payment: SaaSPayment } | { ok: false; statusCode: number; error: string }> {
  if (isMysqlConfigured()) {
    return mysqlRecordAdminPayment(params);
  }
  if (!params.businessId || params.amount <= 0) {
    return { ok: false, statusCode: 400, error: "Select a valid business and positive amount." };
  }

  const status: SaaSPayment["status"] = params.status || "completed";
  const invoiceNumber = `INV-${new Date().getFullYear()}-${crypto.randomInt(1000, 9999)}`;
  const referenceNo =
    params.referenceNo?.trim() || `SAAS-${Date.now().toString().slice(-6)}`;
  const paidAt = params.paidAt ? new Date(params.paidAt).toISOString() : new Date().toISOString();

  const admin = createSupabaseAdminClient();
  if (admin) {
    const { data: biz } = await admin
      .from("businesses")
      .select("id,name,subscription_plan,subscription_end_date")
      .eq("id", params.businessId)
      .maybeSingle();

    if (biz) {
      let { data: sub } = await admin
        .from("saas_subscriptions")
        .select("id")
        .eq("business_id", biz.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!sub) {
        const { data: planRow } = await admin.from("saas_plans").select("id").limit(1).maybeSingle();
        if (planRow) {
          const created = await admin
            .from("saas_subscriptions")
            .insert({
              business_id: biz.id,
              saas_plan_id: planRow.id,
              plan_name: biz.subscription_plan || "Starter",
              start_date: new Date().toISOString().slice(0, 10),
              current_period_end: biz.subscription_end_date || new Date().toISOString().slice(0, 10),
              billing_amount: params.amount,
              status: "active",
            })
            .select("id")
            .single();
          sub = created.data;
        }
      }

      if (sub) {
        const { data: inserted, error } = await admin
          .from("saas_payments")
          .insert({
            subscription_id: sub.id,
            business_id: biz.id,
            plan_name: biz.subscription_plan || "Starter",
            amount: params.amount,
            payment_method: params.paymentMethod,
            reference_no: referenceNo,
            invoice_number: invoiceNumber,
            status,
            notes: params.notes?.trim() || null,
            paid_at: paidAt,
          })
          .select("*")
          .single();

        if (!error && inserted) {
          await admin.from("activity_logs").insert({
            business_id: biz.id,
            user_name: params.actorName,
            entity_type: "saas",
            entity_id: inserted.id,
            action: status === "completed" ? "SaaS Payment Recorded" : `SaaS Payment (${status})`,
            description: `Recorded ₹${params.amount.toLocaleString("en-IN")} (${invoiceNumber}) for ${biz.name}`,
          });

          await emitSuperAdminSubscriptionPaymentNotification({
            paymentId: inserted.id,
            businessId: biz.id,
            businessName: biz.name,
            amount: Number(inserted.amount),
            status,
            invoiceNumber: inserted.invoice_number,
          }).catch(() => undefined);

          return {
            ok: true,
            payment: {
              id: inserted.id,
              subscription_id: inserted.subscription_id,
              business_id: biz.id,
              business_name: biz.name,
              plan_name: biz.subscription_plan,
              amount: Number(inserted.amount),
              payment_method: inserted.payment_method,
              reference_no: inserted.reference_no,
              invoice_number: inserted.invoice_number,
              status: inserted.status,
              notes: inserted.notes || undefined,
              paid_at: inserted.paid_at,
            },
          };
        }
        return { ok: false, statusCode: 500, error: "Could not record SaaS payment." };
      }
      return { ok: false, statusCode: 500, error: "Could not resolve business subscription for payment." };
    }
    return { ok: false, statusCode: 404, error: "Business not found." };
  }

  if (!allowLocalFallback()) {
    return { ok: false, statusCode: 503, error: "Platform database service is unavailable." };
  }

  // Local dev fallback
  const store = readLocalAdminStore();
  const biz = store.businesses.find((b) => b.id === params.businessId);
  if (!biz) return { ok: false, statusCode: 404, error: "Business not found." };

  const latestSub = store.saasSubscriptions.find((s) => s.business_id === biz.id);
  const payment: SaaSPayment = {
    id: `saas-pay-${crypto.randomUUID()}`,
    subscription_id: latestSub?.id || `sub-${biz.id}`,
    business_id: biz.id,
    business_name: biz.name,
    plan_name: biz.subscription_plan,
    amount: params.amount,
    payment_method: params.paymentMethod,
    reference_no: referenceNo,
    invoice_number: invoiceNumber,
    status,
    notes: params.notes?.trim() || undefined,
    paid_at: paidAt,
  };

  store.saasPayments.unshift(payment);

  if (status === "completed" && params.extendDays && params.extendDays > 0) {
    const baseDate = biz.subscription_end_date
      ? new Date(Math.max(new Date(biz.subscription_end_date).getTime(), Date.now()))
      : new Date();
    baseDate.setDate(baseDate.getDate() + params.extendDays);
    biz.subscription_end_date = baseDate.toISOString().slice(0, 10);
    biz.subscription_status = "active";
    biz.account_status = "active";
    biz.status = "active";
  }

  pushLocalLog(store, {
    business_id: biz.id,
    user_name: params.actorName,
    entity_type: "saas",
    entity_id: payment.id,
    action: status === "completed" ? "SaaS Payment Recorded" : `SaaS Payment (${status})`,
    description: `Recorded ₹${params.amount.toLocaleString("en-IN")} (${invoiceNumber}) for ${biz.name}`,
  });

  writeLocalAdminStore(store);
  await emitSuperAdminSubscriptionPaymentNotification({
    paymentId: payment.id,
    businessId: biz.id,
    businessName: biz.name,
    amount: payment.amount,
    status,
    invoiceNumber: payment.invoice_number,
  }).catch(() => undefined);
  return { ok: true, payment };
}

export async function updateAdminPaymentStatus(params: {
  paymentId: string;
  status: SaaSPayment["status"];
  actorName: string;
}): Promise<{ ok: true; payment: SaaSPayment } | { ok: false; statusCode: number; error: string }> {
  if (isMysqlConfigured()) {
    return mysqlUpdateAdminPaymentStatus(params);
  }
  const admin = createSupabaseAdminClient();
  if (admin) {
    const { data, error } = await admin
      .from("saas_payments")
      .update({ status: params.status })
      .eq("id", params.paymentId)
      .select("*, businesses(name)")
      .maybeSingle();

    if (!error && data) {
      const biz = data.businesses as { name?: string } | null;
      await admin.from("activity_logs").insert({
        business_id: data.business_id,
        user_name: params.actorName,
        entity_type: "saas",
        entity_id: data.id,
        action: `SaaS Payment Marked ${params.status}`,
        description: `Updated invoice ${data.invoice_number} to ${params.status}`,
      });
      await emitSuperAdminSubscriptionPaymentNotification({
        paymentId: data.id,
        businessId: data.business_id,
        businessName: biz?.name || "Business",
        amount: Number(data.amount),
        status: params.status,
        invoiceNumber: data.invoice_number,
      }).catch(() => undefined);
      return {
        ok: true,
        payment: {
          id: data.id,
          subscription_id: data.subscription_id,
          business_id: data.business_id,
          business_name: biz?.name || "Business",
          plan_name: data.plan_name || undefined,
          amount: Number(data.amount),
          payment_method: data.payment_method,
          reference_no: data.reference_no,
          invoice_number: data.invoice_number,
          status: data.status,
          notes: data.notes || undefined,
          paid_at: data.paid_at,
        },
      };
    }
    return {
      ok: false,
      statusCode: error ? 500 : 404,
      error: error ? "Could not update payment status." : "Payment record not found.",
    };
  }

  if (!allowLocalFallback()) {
    return { ok: false, statusCode: 503, error: "Platform database service is unavailable." };
  }

  const store = readLocalAdminStore();
  const pay = store.saasPayments.find((p) => p.id === params.paymentId);
  if (!pay) return { ok: false, statusCode: 404, error: "Payment record not found." };
  pay.status = params.status;
  pushLocalLog(store, {
    business_id: pay.business_id,
    user_name: params.actorName,
    entity_type: "saas",
    entity_id: pay.id,
    action: `SaaS Payment Marked ${params.status}`,
    description: `Updated invoice ${pay.invoice_number} (${pay.business_name}) to ${params.status}`,
  });
  writeLocalAdminStore(store);
  await emitSuperAdminSubscriptionPaymentNotification({
    paymentId: pay.id,
    businessId: pay.business_id,
    businessName: pay.business_name,
    amount: pay.amount,
    status: params.status,
    invoiceNumber: pay.invoice_number,
  }).catch(() => undefined);
  return { ok: true, payment: pay };
}

// ---------------------------------------------------------------------------
// 6. SAAS SUBSCRIPTIONS & NON-DESTRUCTIVE RENEWALS
// ---------------------------------------------------------------------------
export async function listAdminSubscriptions(businessId?: string): Promise<SaaSSubscription[]> {
  if (isMysqlConfigured()) {
    return mysqlListAdminSubscriptions(businessId);
  }
  const admin = createSupabaseAdminClient();
  if (admin) {
    let query = admin
      .from("saas_subscriptions")
      .select("*, businesses(name), saas_plans(name)")
      .order("created_at", { ascending: false })
      .limit(500);
    if (businessId) query = query.eq("business_id", businessId);
    const { data, error } = await query;
    if (error || !data) return [];
    return data.map((row: Record<string, unknown>) => {
        const biz = row.businesses as { name?: string } | null;
        const plan = row.saas_plans as { name?: string } | null;
        return {
          id: String(row.id),
          business_id: String(row.business_id),
          business_name: biz?.name || "Business",
          plan_id: String(row.saas_plan_id || ""),
          plan_name: String(row.plan_name || plan?.name || "Starter"),
          start_date: String(row.start_date || ""),
          current_period_end: String(row.current_period_end || ""),
          billing_amount: Number(row.billing_amount || 0),
          status: (row.status as SaaSSubscription["status"]) || "active",
          action_type:
            (row.action_type as SaaSSubscription["action_type"]) || "initial",
          renewed_into_id: (row.renewed_into_id as string | null) ?? null,
          notes: typeof row.notes === "string" ? row.notes : undefined,
          created_at: String(row.created_at || ""),
        };
      });
  }

  if (!allowLocalFallback()) return [];

  const store = readLocalAdminStore();
  return store.saasSubscriptions
    .filter((s) => (!businessId ? true : s.business_id === businessId))
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
}

export async function processAdminRenewal(params: {
  businessId: string;
  planName: string;
  startDate: string;
  expiryDate: string;
  amount: number;
  paymentMethod?: SaaSPayment["payment_method"];
  referenceNo?: string;
  recordPayment?: boolean;
  actionType: "renewal" | "plan_change";
  notes?: string;
  actorName: string;
}): Promise<
  | { ok: true; subscription: SaaSSubscription; payment: SaaSPayment | null }
  | { ok: false; statusCode: number; error: string }
> {
  if (isMysqlConfigured()) {
    return mysqlProcessAdminRenewal(params);
  }
  if (
    !params.businessId ||
    !/^\d{4}-\d{2}-\d{2}$/.test(params.startDate) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(params.expiryDate) ||
    params.expiryDate < params.startDate
  ) {
    return { ok: false, statusCode: 400, error: "Enter valid start and expiry dates." };
  }

  const today = new Date().toISOString().slice(0, 10);
  const nextSubStatus: SaaSSubscription["status"] =
    params.expiryDate < today ? "expired" : "active";

  const admin = createSupabaseAdminClient();
  if (admin) {
    const { data: biz } = await admin
      .from("businesses")
      .select("id,name")
      .eq("id", params.businessId)
      .maybeSingle();

    if (biz) {
      const { data: planRow } = await admin
        .from("saas_plans")
        .select("id,name,price")
        .ilike("name", escapeIlikePattern(params.planName))
        .limit(1)
        .maybeSingle();

      const { data: prevSub } = await admin
        .from("saas_subscriptions")
        .select("id")
        .eq("business_id", biz.id)
        .in("status", ["active", "trialing", "past_due", "expired"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (planRow) {
        const { data: createdSub, error: subErr } = await admin
          .from("saas_subscriptions")
          .insert({
            business_id: biz.id,
            saas_plan_id: planRow.id,
            plan_name: planRow.name,
            start_date: params.startDate,
            current_period_end: params.expiryDate,
            billing_amount: params.amount,
            status: nextSubStatus,
            action_type: params.actionType,
            notes: params.notes?.trim() || null,
          })
          .select("*")
          .single();

        if (!subErr && createdSub) {
          // Archive previous subscription non-destructively
          if (prevSub?.id) {
            await admin
              .from("saas_subscriptions")
              .update({ status: "renewed", renewed_into_id: createdSub.id })
              .eq("id", prevSub.id);
          }

          await admin
            .from("businesses")
            .update({
              subscription_plan: planRow.name,
              subscription_start_date: params.startDate,
              subscription_end_date: params.expiryDate,
              subscription_status: nextSubStatus,
              account_status: "active",
              status: "active",
            })
            .eq("id", biz.id);

          let createdPayment: SaaSPayment | null = null;
          if (params.recordPayment !== false && params.amount > 0) {
            const invoiceNumber = `INV-${new Date().getFullYear()}-${crypto.randomInt(1000, 9999)}`;
            const ref = params.referenceNo?.trim() || `REN-${Date.now().toString().slice(-6)}`;
            const { data: payRow } = await admin
              .from("saas_payments")
              .insert({
                subscription_id: createdSub.id,
                business_id: biz.id,
                plan_name: planRow.name,
                amount: params.amount,
                payment_method: params.paymentMethod || "upi",
                reference_no: ref,
                invoice_number: invoiceNumber,
                status: "completed",
                notes: params.notes?.trim() || `${params.actionType} payment`,
              })
              .select("*")
              .single();

            if (payRow) {
              createdPayment = {
                id: payRow.id,
                subscription_id: payRow.subscription_id,
                business_id: biz.id,
                business_name: biz.name,
                plan_name: planRow.name,
                amount: Number(payRow.amount),
                payment_method: payRow.payment_method,
                reference_no: payRow.reference_no,
                invoice_number: payRow.invoice_number,
                status: payRow.status,
                notes: payRow.notes || undefined,
                paid_at: payRow.paid_at,
              };
            }
          }

          await admin.from("activity_logs").insert({
            business_id: biz.id,
            user_name: params.actorName,
            entity_type: "saas",
            entity_id: createdSub.id,
            action: params.actionType === "plan_change" ? "SaaS Plan Changed" : "SaaS License Renewed",
            description: `${biz.name}: ${planRow.name} (${params.startDate} to ${params.expiryDate})`,
          });
          if (createdPayment) {
            await emitSuperAdminSubscriptionPaymentNotification({
              paymentId: createdPayment.id,
              businessId: biz.id,
              businessName: biz.name,
              amount: createdPayment.amount,
              status: "completed",
              invoiceNumber: createdPayment.invoice_number,
            }).catch(() => undefined);
          } else {
            invalidateNotificationSyncCache("super_admin", null);
          }

          return {
            ok: true,
            subscription: {
              id: createdSub.id,
              business_id: biz.id,
              business_name: biz.name,
              plan_id: planRow.id,
              plan_name: planRow.name,
              start_date: createdSub.start_date,
              current_period_end: createdSub.current_period_end,
              billing_amount: Number(createdSub.billing_amount),
              status: createdSub.status,
              action_type: createdSub.action_type,
              notes: createdSub.notes || undefined,
              created_at: createdSub.created_at,
            },
            payment: createdPayment,
          };
        }
        return { ok: false, statusCode: 500, error: "Could not process SaaS renewal." };
      }
      return { ok: false, statusCode: 400, error: `SaaS plan "${params.planName}" was not found.` };
    }
    return { ok: false, statusCode: 404, error: "Business not found." };
  }

  if (!allowLocalFallback()) {
    return { ok: false, statusCode: 503, error: "Platform database service is unavailable." };
  }

  // Local dev fallback
  const store = readLocalAdminStore();
  const biz = store.businesses.find((b) => b.id === params.businessId);
  if (!biz) return { ok: false, statusCode: 404, error: "Business not found." };

  const matchedPlan =
    store.saasPlans.find((p) => p.name.toLowerCase() === params.planName.toLowerCase()) ||
    store.saasPlans[0];

  const newSubId = `sub-${crypto.randomUUID()}`;
  const nowIso = new Date().toISOString();

  // Archive latest non-renewed subscription non-destructively
  const prevSub = store.saasSubscriptions.find(
    (s) => s.business_id === biz.id && s.status !== "renewed"
  );
  if (prevSub) {
    prevSub.status = "renewed";
    prevSub.renewed_into_id = newSubId;
  }

  const newSub: SaaSSubscription = {
    id: newSubId,
    business_id: biz.id,
    business_name: biz.name,
    plan_id: matchedPlan?.id || "saas-starter",
    plan_name: matchedPlan?.name || params.planName,
    start_date: params.startDate,
    current_period_end: params.expiryDate,
    billing_amount: params.amount,
    status: nextSubStatus,
    action_type: params.actionType,
    notes: params.notes?.trim() || undefined,
    created_at: nowIso,
  };

  store.saasSubscriptions.unshift(newSub);
  biz.subscription_plan = newSub.plan_name;
  biz.subscription_start_date = params.startDate;
  biz.subscription_end_date = params.expiryDate;
  biz.subscription_status = nextSubStatus === "expired" ? "expired" : "active";
  biz.account_status = "active";
  biz.status = "active";

  let payment: SaaSPayment | null = null;
  if (params.recordPayment !== false && params.amount > 0) {
    const invoiceNumber = `INV-${new Date().getFullYear()}-${crypto.randomInt(1000, 9999)}`;
    payment = {
      id: `saas-pay-${crypto.randomUUID()}`,
      subscription_id: newSubId,
      business_id: biz.id,
      business_name: biz.name,
      plan_name: newSub.plan_name,
      amount: params.amount,
      payment_method: params.paymentMethod || "upi",
      reference_no: params.referenceNo?.trim() || `REN-${Date.now().toString().slice(-6)}`,
      invoice_number: invoiceNumber,
      status: "completed",
      notes: params.notes?.trim() || `${params.actionType} payment`,
      paid_at: nowIso,
    };
    store.saasPayments.unshift(payment);
  }

  pushLocalLog(store, {
    business_id: biz.id,
    user_name: params.actorName,
    entity_type: "saas",
    entity_id: newSubId,
    action: params.actionType === "plan_change" ? "SaaS Plan Changed" : "SaaS License Renewed",
    description: `${biz.name}: ${newSub.plan_name} (${params.startDate} to ${params.expiryDate})`,
  });

  writeLocalAdminStore(store);
  if (payment) {
    await emitSuperAdminSubscriptionPaymentNotification({
      paymentId: payment.id,
      businessId: biz.id,
      businessName: biz.name,
      amount: payment.amount,
      status: "completed",
      invoiceNumber: payment.invoice_number,
    }).catch(() => undefined);
  } else {
    invalidateNotificationSyncCache("super_admin", null);
  }
  return { ok: true, subscription: newSub, payment };
}

// ---------------------------------------------------------------------------
// 7. SAAS PLANS & PLATFORM SETTINGS
// ---------------------------------------------------------------------------
export async function listAdminSaasPlans(): Promise<SaaSPlan[]> {
  if (isMysqlConfigured()) {
    return mysqlListAdminSaasPlans();
  }
  const admin = createSupabaseAdminClient();
  if (admin) {
    const { data, error } = await admin
      .from("saas_plans")
      .select("*")
      .order("price", { ascending: true });
    if (error || !data) return [];
    return data.map((row: Record<string, unknown>) => ({
        id: String(row.id),
        name: String(row.name),
        price: Number(row.price || 0),
        billing_cycle: (row.billing_cycle as SaaSBillingCycle) || "monthly",
        custom_cycle_label:
          typeof row.custom_cycle_label === "string" ? row.custom_cycle_label : undefined,
        duration_days: Number(row.duration_days || 30),
        max_members: normalizePlanMaxMembers(row.max_members),
        is_popular: Boolean(row.is_popular),
        is_active: row.is_active !== false,
        features: Array.isArray(row.features) ? (row.features as string[]) : [],
      }));
  }
  if (!allowLocalFallback()) return [];
  return readLocalAdminStore().saasPlans.map((p) => ({
    ...p,
    max_members: normalizePlanMaxMembers(p.max_members),
  }));
}

export async function saveAdminSaasPlan(params: {
  id?: string;
  name: string;
  price: number;
  billing_cycle: SaaSBillingCycle;
  custom_cycle_label?: string;
  duration_days?: number;
  max_members: number | null;
  is_popular?: boolean;
  is_active?: boolean;
  features: string[];
  actorName: string;
}): Promise<{ ok: true; plan: SaaSPlan } | { ok: false; statusCode: number; error: string }> {
  if (isMysqlConfigured()) {
    return mysqlSaveAdminSaasPlan(params);
  }
  if (!params.name.trim() || params.price <= 0 || params.features.length === 0) {
    return {
      ok: false,
      statusCode: 400,
      error: "Plan name, positive price, and at least one feature are required.",
    };
  }

  const normalizedMaxMembers = normalizePlanMaxMembers(params.max_members);
  const durationDays = getBillingCycleDurationDays(params.billing_cycle, params.duration_days);
  const admin = createSupabaseAdminClient();
  if (admin) {
    const payload = {
      name: params.name.trim(),
      price: params.price,
      billing_cycle: params.billing_cycle,
      custom_cycle_label: params.custom_cycle_label?.trim() || null,
      duration_days: durationDays,
      max_members: normalizedMaxMembers,
      is_popular: Boolean(params.is_popular),
      is_active: params.is_active !== false,
      features: params.features,
    };

    const query = params.id
      ? admin.from("saas_plans").update(payload).eq("id", params.id).select("*").single()
      : admin.from("saas_plans").insert(payload).select("*").single();

    const { data, error } = await query;
    if (!error && data) {
      return {
        ok: true,
        plan: {
          id: data.id,
          name: data.name,
          price: Number(data.price),
          billing_cycle: data.billing_cycle,
          custom_cycle_label: data.custom_cycle_label || undefined,
          duration_days: Number(data.duration_days || 30),
          max_members: normalizePlanMaxMembers(data.max_members),
          is_popular: Boolean(data.is_popular),
          is_active: data.is_active !== false,
          features: Array.isArray(data.features) ? data.features : [],
        },
      };
    }
    return { ok: false, statusCode: 500, error: "Could not save SaaS plan." };
  }

  if (!allowLocalFallback()) {
    return { ok: false, statusCode: 503, error: "Platform database service is unavailable." };
  }

  const store = readLocalAdminStore();
  if (params.id) {
    const existing = store.saasPlans.find((p) => p.id === params.id);
    if (!existing) return { ok: false, statusCode: 404, error: "SaaS plan not found." };
    Object.assign(existing, {
      name: params.name.trim(),
      price: params.price,
      billing_cycle: params.billing_cycle,
      custom_cycle_label: params.custom_cycle_label?.trim() || undefined,
      duration_days: durationDays,
      max_members: normalizedMaxMembers,
      is_popular: Boolean(params.is_popular),
      is_active: params.is_active !== false,
      features: params.features,
    });
    pushLocalLog(store, {
      user_name: params.actorName,
      entity_type: "saas",
      entity_id: existing.id,
      action: "SaaS Plan Updated",
      description: `Updated plan ${existing.name} (₹${existing.price})`,
    });
    writeLocalAdminStore(store);
    return { ok: true, plan: existing };
  }

  const created: SaaSPlan = {
    id: `saas-plan-${Date.now()}`,
    name: params.name.trim(),
    price: params.price,
    billing_cycle: params.billing_cycle,
    custom_cycle_label: params.custom_cycle_label?.trim() || undefined,
    duration_days: durationDays,
    max_members: normalizedMaxMembers,
    is_popular: Boolean(params.is_popular),
    is_active: params.is_active !== false,
    features: params.features,
  };
  store.saasPlans.push(created);
  pushLocalLog(store, {
    user_name: params.actorName,
    entity_type: "saas",
    entity_id: created.id,
    action: "SaaS Plan Created",
    description: `Created plan ${created.name} (₹${created.price})`,
  });
  writeLocalAdminStore(store);
  return { ok: true, plan: created };
}

export async function getAdminPlatformSettings(): Promise<PlatformSettings> {
  if (isMysqlConfigured()) {
    return mysqlGetAdminPlatformSettings();
  }
  const admin = createSupabaseAdminClient();
  if (admin) {
    const { data, error } = await admin
      .from("platform_settings")
      .select("value")
      .eq("key", "general")
      .maybeSingle();
    if (!error && data?.value && typeof data.value === "object") {
      return {
        ...DEFAULT_PLATFORM_SETTINGS,
        ...(data.value as Partial<PlatformSettings>),
      };
    }
    return DEFAULT_PLATFORM_SETTINGS;
  }
  if (!allowLocalFallback()) return DEFAULT_PLATFORM_SETTINGS;
  return readLocalAdminStore().platformSettings;
}

export async function updateAdminPlatformSettings(
  updates: Partial<PlatformSettings>,
  actorName: string
): Promise<PlatformSettings> {
  if (isMysqlConfigured()) {
    return mysqlUpdateAdminPlatformSettings(updates, actorName);
  }
  const current = await getAdminPlatformSettings();
  const next: PlatformSettings = {
    ...current,
    ...updates,
    default_trial_days: Math.max(1, Number(updates.default_trial_days ?? current.default_trial_days)),
    renewal_reminder_days: Math.max(
      1,
      Number(updates.renewal_reminder_days ?? current.renewal_reminder_days)
    ),
    session_timeout_days: Math.max(
      1,
      Number(updates.session_timeout_days ?? current.session_timeout_days)
    ),
  };

  const admin = createSupabaseAdminClient();
  if (admin) {
    const { error } = await admin.from("platform_settings").upsert({
      key: "general",
      value: next,
      updated_at: new Date().toISOString(),
    });
    if (error) {
      throw new Error("Could not update platform settings.");
    }
    return next;
  }

  if (!allowLocalFallback()) {
    throw new Error("Platform database service is unavailable.");
  }

  const store = readLocalAdminStore();
  store.platformSettings = next;
  pushLocalLog(store, {
    user_name: actorName,
    entity_type: "saas",
    entity_id: "platform-settings",
    action: "Platform Settings Updated",
    description: "Updated MemSubs platform configuration",
  });
  writeLocalAdminStore(store);
  return next;
}

export async function listAdminActivityLogs(
  businessId?: string,
  limit = 50
): Promise<ActivityLog[]> {
  if (isMysqlConfigured()) {
    return mysqlListAdminActivityLogs(businessId, limit);
  }
  const admin = createSupabaseAdminClient();
  if (admin) {
    let query = admin
      .from("activity_logs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(limit);
    if (businessId) {
      query = query.eq("business_id", businessId);
    } else {
      query = query.in("entity_type", ["business", "saas"]);
    }
    const { data, error } = await query;
    if (error || !data) return [];
    return data as ActivityLog[];
  }

  if (!allowLocalFallback()) return [];

  const store = readLocalAdminStore();
  return store.logs
    .filter((l) => (!businessId ? true : l.business_id === businessId))
    .slice(0, limit);
}

// ---------------------------------------------------------------------------
// 8. REAL-DATA SUPER ADMIN DASHBOARD OVERVIEW
// ---------------------------------------------------------------------------
export async function getAdminOverview() {
  const [businesses, payments, plans, logs, settings] = await Promise.all([
    listAdminBusinesses(),
    listAdminPayments(),
    listAdminSaasPlans(),
    listAdminActivityLogs(undefined, 10),
    getAdminPlatformSettings(),
  ]);

  const todayMs = Date.now();
  const todayStr = new Date(todayMs).toISOString().slice(0, 10);
  const reminderWindowDays = settings.renewal_reminder_days || 15;

  let activeCount = 0;
  let trialCount = 0;
  let expiredCount = 0;
  let suspendedCount = 0;
  let attendanceEnabledCount = 0;
  let qrAttendanceCount = 0;
  let estimatedMRR = 0;

  const upcomingRenewals: Array<{
    id: string;
    name: string;
    category: string;
    plan: string;
    expiryDate: string;
    daysRemaining: number;
    status: string;
    phone: string;
  }> = [];

  const activePortfolio = businesses.filter((b) => b.account_lifecycle_status !== "archived");

  for (const b of activePortfolio) {
    const isSuspended = b.account_status === "suspended" || b.status === "suspended";
    const isExpired =
      !isSuspended &&
      (b.subscription_status === "expired" ||
        (Boolean(b.subscription_end_date) && b.subscription_end_date < todayStr));
    const isTrial = !isSuspended && !isExpired && (b.status === "trial" || b.subscription_status === "trialing");

    if (isSuspended) suspendedCount++;
    else if (isExpired) expiredCount++;
    else if (isTrial) trialCount++;
    else activeCount++;

    if (b.attendance_enabled) attendanceEnabledCount++;
    if (b.attendance_enabled && b.qr_attendance_enabled) qrAttendanceCount++;

    // Real MRR from active paying businesses normalized by plan cycle
    if (!isSuspended && !isExpired && !isTrial) {
      const matchedPlan = plans.find(
        (p) => p.name.toLowerCase() === b.subscription_plan.toLowerCase()
      );
      if (matchedPlan) {
        estimatedMRR += normalizeMonthlyAmount(matchedPlan.price, matchedPlan.billing_cycle);
      }
    }

    if (b.subscription_end_date) {
      const endMs = new Date(`${b.subscription_end_date}T23:59:59Z`).getTime();
      const daysRemaining = Math.ceil((endMs - todayMs) / (1000 * 60 * 60 * 24));
      if (!isSuspended && daysRemaining <= reminderWindowDays) {
        upcomingRenewals.push({
          id: b.id,
          name: b.name,
          category: b.category,
          plan: b.subscription_plan,
          expiryDate: b.subscription_end_date,
          daysRemaining,
          status: daysRemaining < 0 ? "expired" : "expiring_soon",
          phone: b.phone,
        });
      }
    }
  }

  upcomingRenewals.sort((a, b) => a.daysRemaining - b.daysRemaining);

  const completedPayments = payments.filter((p) => p.status === "completed");
  const pendingPayments = payments.filter((p) => p.status === "pending");
  const totalFeesCollected = completedPayments.reduce((sum, p) => sum + p.amount, 0);
  const pendingFeesAmount = pendingPayments.reduce((sum, p) => sum + p.amount, 0);

  // Build simple revenue trend from real completed payments (latest 6)
  const revenueChart = completedPayments
    .slice()
    .reverse()
    .slice(-6)
    .map((p) => ({
      label: new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" }).format(
        new Date(p.paid_at)
      ),
      value: p.amount,
    }));

  return {
    metrics: {
      totalBusinesses: activePortfolio.length,
      activeBusinesses: activeCount,
      trialBusinesses: trialCount,
      expiredBusinesses: expiredCount,
      suspendedBusinesses: suspendedCount,
      estimatedMRR,
      totalFeesCollected,
      completedInvoicesCount: completedPayments.length,
      pendingPaymentsCount: pendingPayments.length,
      pendingFeesAmount,
      upcomingRenewalsCount: upcomingRenewals.length,
      reminderWindowDays,
      attendanceEnabledCount,
      qrAttendanceCount,
    },
    subscriptionOverview: [
      { label: "Active", value: activeCount, color: "#22C55E" },
      { label: "Trial", value: trialCount, color: "#F59E0B" },
      { label: "Expired", value: expiredCount, color: "#EF4444" },
      { label: "Suspended", value: suspendedCount, color: "#94A3B8" },
    ],
    revenueChart,
    upcomingRenewals: upcomingRenewals.slice(0, 6),
    recentActivity: logs.slice(0, 5),
    sidebarCounts: {
      businesses: activePortfolio.length,
      payments: payments.length,
      renewalsAlert: upcomingRenewals.length,
    },
  };
}
