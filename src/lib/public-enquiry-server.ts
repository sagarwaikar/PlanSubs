import "server-only";

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { isMysqlConfigured } from "@/lib/db";
import {
  mysqlGetBusinessPublicEnquiryConfig,
  mysqlGetPublicBusinessBySlug,
  mysqlListBusinessLeads,
  mysqlSubmitPublicEnquiryServer,
  mysqlUpdateBusinessLead,
  mysqlUpdateBusinessPublicEnquiryConfig,
} from "@/lib/mysql-leads-server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { DEMO_BUSINESSES } from "@/lib/dev-auth";
import { getLocalBusinessBranding } from "@/lib/business-branding-server";
import { sanitizeBrandTheme } from "@/lib/brand-themes";
import { allowLocalFallback, hashRateLimitKey } from "@/lib/security";
import { getLocalAdminBusinessById } from "@/lib/admin-server";
import { emitBusinessNewLeadNotification } from "@/lib/notifications-server";
import type { BrandThemeConfig, Business, Lead } from "@/types";

export const RESERVED_PUBLIC_SLUGS = new Set([
  "admin",
  "api",
  "app",
  "assets",
  "auth",
  "account-status",
  "billing",
  "business",
  "dashboard",
  "e",
  "enquiry",
  "forgot-password",
  "help",
  "home",
  "leads",
  "login",
  "logout",
  "members",
  "pricing",
  "privacy",
  "public",
  "register",
  "reset-password",
  "settings",
  "signin",
  "signup",
  "static",
  "super-admin",
  "support",
  "terms",
  "memsubs",
  "www",
]);

const DEFAULT_OPTIONS_BY_CATEGORY: Record<string, string[]> = {
  gym: ["Monthly Gym Access", "Quarterly Transformation", "Personal Training", "Free Trial Pass"],
  coaching: ["Monthly Batch", "Crash Course", "1-on-1 Coaching", "Demo Class"],
  library: ["Full-Day Seat", "Half-Day Shift", "Reserved Desk"],
  yoga: ["Morning Yoga Batch", "Evening Yoga Batch", "Beginner Trial Session"],
  dance: ["Regular Batch", "Weekend Workshop", "Trial Class"],
  sports: ["Beginner Coaching", "Intermediate Batch", "Academy Trial"],
  other: ["Monthly Membership", "Quarterly Membership", "Free Consultation"],
};

export interface PublicBusinessProfile {
  id: string;
  slug: string;
  name: string;
  category: string;
  logo_url: string;
  instagram_url?: string;
  facebook_url?: string;
  google_business_url?: string;
  brand_theme?: BrandThemeConfig;
  business_description: string;
  phone: string | null; // null unless public_phone_enabled is true
  public_enquiry_enabled: boolean;
  leads_management_enabled: boolean;
  public_enquiry_feature_enabled: boolean;
  public_enquiry_options: string[];
  is_active: boolean;
}

export interface BusinessPublicEnquiryConfig {
  public_enquiry_slug: string;
  public_enquiry_enabled: boolean;
  public_phone_enabled: boolean;
  business_description: string;
  public_enquiry_options: string[];
  business_name: string;
  logo_url: string;
  phone: string;
  enquiry_url: string;
  total_enquiries: number;
}

export function slugifyBusinessName(name: string): string {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);

  if (!base || base.length < 3 || RESERVED_PUBLIC_SLUGS.has(base)) {
    return `${base || "business"}-enquiry`;
  }
  return base;
}

export function validatePublicSlug(rawSlug: unknown): {
  valid: boolean;
  slug: string;
  error?: string;
} {
  if (typeof rawSlug !== "string") {
    return { valid: false, slug: "", error: "Please enter a valid URL slug." };
  }
  const slug = rawSlug.toLowerCase().trim();
  if (slug.length < 3 || slug.length > 60) {
    return {
      valid: false,
      slug,
      error: "Slug must be between 3 and 60 characters long.",
    };
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    return {
      valid: false,
      slug,
      error: "Slug can only contain lowercase letters, numbers, and single hyphens.",
    };
  }
  if (RESERVED_PUBLIC_SLUGS.has(slug)) {
    return {
      valid: false,
      slug,
      error: `"${slug}" is a reserved URL name. Please choose another slug.`,
    };
  }
  return { valid: true, slug };
}

export function sanitizeEnquiryOptions(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const val = item.trim().replace(/\s+/g, " ").slice(0, 80);
    if (!val) continue;
    const key = val.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(val);
    if (cleaned.length >= 20) break;
  }
  return cleaned;
}

export function buildPublicEnquiryUrl(slug: string, origin?: string): string {
  const base =
    origin ||
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    "";
  return base ? `${base.replace(/\/$/, "")}/e/${slug}` : `/e/${slug}`;
}

// ---------------------------------------------------------------------------
// Local dev/demo persisted store (used only when Supabase env vars are absent)
// Strictly tenant-isolated by business_id; never exposes one business to another.
// ---------------------------------------------------------------------------
interface LocalBusinessRecord {
  id: string;
  name: string;
  category: string;
  phone: string;
  logo_url: string;
  business_description: string;
  account_status: "active" | "suspended";
  public_enquiry_slug: string;
  public_enquiry_enabled: boolean;
  public_phone_enabled: boolean;
  public_enquiry_options: string[];
}

interface LocalSubmissionRecord {
  id: string;
  business_id: string;
  lead_id: string;
  full_name: string;
  phone: string;
  interested_service: string | null;
  message: string | null;
  submitted_at: string;
}

interface LocalPublicEnquiryStore {
  businesses: Record<string, LocalBusinessRecord>;
  leads: Lead[];
  submissions: LocalSubmissionRecord[];
  rateLimits: Record<string, number[]>; // rateKey -> array of epoch ms timestamps
}

const LOCAL_DIR = path.join(process.cwd(), ".memsubs-local-data");
const LOCAL_FILE = path.join(LOCAL_DIR, "public-enquiries.json");

function createSeedLocalBusinesses(): Record<string, LocalBusinessRecord> {
  const map: Record<string, LocalBusinessRecord> = {};
  const usedSlugs = new Set<string>();

  for (const biz of Object.values(DEMO_BUSINESSES)) {
    let candidate = slugifyBusinessName(biz.name);
    let idx = 2;
    while (usedSlugs.has(candidate)) {
      candidate = `${slugifyBusinessName(biz.name)}-${idx++}`;
    }
    usedSlugs.add(candidate);

    map[biz.id] = {
      id: biz.id,
      name: biz.name,
      category: biz.category,
      phone: biz.phone,
      logo_url: biz.logo_url || "",
      business_description: biz.business_description || "",
      account_status: biz.status === "suspended" ? "suspended" : "active",
      public_enquiry_slug: candidate,
      public_enquiry_enabled: true,
      public_phone_enabled: true,
      public_enquiry_options:
        DEFAULT_OPTIONS_BY_CATEGORY[biz.category] || DEFAULT_OPTIONS_BY_CATEGORY.other,
    };
  }
  return map;
}

function readLocalStore(): LocalPublicEnquiryStore {
  const seeded = createSeedLocalBusinesses();
  try {
    if (fs.existsSync(LOCAL_FILE)) {
      const raw = fs.readFileSync(LOCAL_FILE, "utf-8");
      const parsed = JSON.parse(raw) as Partial<LocalPublicEnquiryStore>;
      return {
        businesses: { ...seeded, ...(parsed.businesses || {}) },
        leads: Array.isArray(parsed.leads) ? parsed.leads : [],
        submissions: Array.isArray(parsed.submissions) ? parsed.submissions : [],
        rateLimits:
          parsed.rateLimits && typeof parsed.rateLimits === "object" ? parsed.rateLimits : {},
      };
    }
  } catch {
    // Fall back cleanly
  }
  return {
    businesses: seeded,
    leads: [],
    submissions: [],
    rateLimits: {},
  };
}

function writeLocalStore(data: LocalPublicEnquiryStore) {
  try {
    if (!fs.existsSync(LOCAL_DIR)) fs.mkdirSync(LOCAL_DIR, { recursive: true });
    fs.writeFileSync(LOCAL_FILE, JSON.stringify(data, null, 2), "utf-8");
  } catch (err) {
    console.error("Failed to save local public enquiries store:", err);
  }
}

function ensureLocalBusiness(
  store: LocalPublicEnquiryStore,
  businessId: string,
  fallback?: Business | null
): LocalBusinessRecord {
  if (store.businesses[businessId]) {
    return store.businesses[businessId];
  }
  const existingSlugs = new Set(Object.values(store.businesses).map((b) => b.public_enquiry_slug));
  const baseName = fallback?.name || "Business";
  let candidate = slugifyBusinessName(baseName);
  let i = 2;
  while (existingSlugs.has(candidate)) {
    candidate = `${slugifyBusinessName(baseName)}-${i++}`;
  }

  const created: LocalBusinessRecord = {
    id: businessId,
    name: baseName,
    category: fallback?.category || "other",
    phone: fallback?.phone || "",
    logo_url: fallback?.logo_url || "",
    business_description: fallback?.business_description || "",
    account_status: fallback?.status === "suspended" ? "suspended" : "active",
    public_enquiry_slug: candidate,
    public_enquiry_enabled: true,
    public_phone_enabled: Boolean(fallback?.phone),
    public_enquiry_options:
      DEFAULT_OPTIONS_BY_CATEGORY[fallback?.category || "other"] ||
      DEFAULT_OPTIONS_BY_CATEGORY.other,
  };
  store.businesses[businessId] = created;
  writeLocalStore(store);
  return created;
}

// ---------------------------------------------------------------------------
// 1. PUBLIC READ (Unauthenticated, safe public fields ONLY)
// ---------------------------------------------------------------------------
export async function getPublicBusinessBySlug(
  rawSlug: string
): Promise<PublicBusinessProfile | null> {
  if (isMysqlConfigured()) {
    return mysqlGetPublicBusinessBySlug(rawSlug);
  }
  const slug = rawSlug.toLowerCase().trim();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return null;

  const admin = createSupabaseAdminClient();
  if (admin) {
    const { data, error } = await admin
      .from("businesses")
      .select(
        "id,name,category,business_description,logo_url,instagram_url,facebook_url,google_business_url,brand_theme,phone,public_phone_enabled,public_enquiry_enabled,public_enquiry_options,public_enquiry_slug,leads_management_enabled,public_enquiry_feature_enabled,account_status,account_lifecycle_status,status"
      )
      .eq("public_enquiry_slug", slug)
      .maybeSingle();

    if (error || !data) return null;

    const isActive =
      data.account_lifecycle_status !== "archived" &&
      (data.account_status || data.status || "active") === "active";
    const enquiryEnabled = Boolean(data.public_enquiry_enabled);
    const leadsEnabled = data.leads_management_enabled !== false;
    const publicEnquiryFeatureEnabled = data.public_enquiry_feature_enabled !== false;
    const isOpen = isActive && enquiryEnabled && leadsEnabled && publicEnquiryFeatureEnabled;

    let finalOptions: string[] = [];
    if (isOpen) {
      finalOptions = sanitizeEnquiryOptions(data.public_enquiry_options);
      if (finalOptions.length === 0) {
        const { data: plans } = await admin
          .from("membership_plans")
          .select("name")
          .eq("business_id", data.id)
          .eq("is_active", true)
          .limit(15);
        finalOptions = (plans ?? []).map((p: { name: string }) => p.name).filter(Boolean);
      }
    }

    return {
      id: data.id,
      slug: data.public_enquiry_slug,
      name: data.name,
      category: data.category || "other",
      logo_url: isOpen ? data.logo_url || "" : "",
      instagram_url: isOpen ? data.instagram_url || "" : "",
      facebook_url: isOpen ? data.facebook_url || "" : "",
      google_business_url: isOpen ? data.google_business_url || "" : "",
      brand_theme: sanitizeBrandTheme(data.brand_theme),
      business_description: isOpen ? data.business_description || "" : "",
      phone: isOpen && data.public_phone_enabled && data.phone ? data.phone : null,
      public_enquiry_enabled: enquiryEnabled,
      leads_management_enabled: leadsEnabled,
      public_enquiry_feature_enabled: publicEnquiryFeatureEnabled,
      public_enquiry_options: finalOptions,
      is_active: isActive,
    };
  }

  if (!allowLocalFallback()) return null;

  // Local dev/demo mode
  const store = readLocalStore();
  const biz = Object.values(store.businesses).find((b) => b.public_enquiry_slug === slug);
  if (!biz) return null;
  const localBranding = getLocalBusinessBranding(biz.id);

  const adminBiz = getLocalAdminBusinessById(biz.id);
  const leadsEnabled = adminBiz?.leads_management_enabled !== false;
  const publicEnquiryFeatureEnabled = adminBiz?.public_enquiry_feature_enabled !== false;
  const enquiryEnabled = Boolean(biz.public_enquiry_enabled);
  const isActive =
    biz.account_status === "active" && adminBiz?.account_lifecycle_status !== "archived";
  const isOpen = isActive && enquiryEnabled && leadsEnabled && publicEnquiryFeatureEnabled;
  return {
    id: biz.id,
    slug: biz.public_enquiry_slug,
    name: localBranding?.name || biz.name,
    category: biz.category,
    logo_url: isOpen ? localBranding?.logo_url ?? biz.logo_url ?? "" : "",
    instagram_url: isOpen ? localBranding?.instagram_url || "" : "",
    facebook_url: isOpen ? localBranding?.facebook_url || "" : "",
    google_business_url: isOpen ? localBranding?.google_business_url || "" : "",
    brand_theme: sanitizeBrandTheme(localBranding?.brand_theme),
    business_description: isOpen
      ? localBranding?.business_description ?? biz.business_description ?? ""
      : "",
    phone:
      isOpen && biz.public_phone_enabled && (localBranding?.phone || biz.phone)
        ? localBranding?.phone || biz.phone
        : null,
    public_enquiry_enabled: enquiryEnabled,
    leads_management_enabled: leadsEnabled,
    public_enquiry_feature_enabled: publicEnquiryFeatureEnabled,
    public_enquiry_options: isOpen ? biz.public_enquiry_options || [] : [],
    is_active: isActive,
  };
}

// ---------------------------------------------------------------------------
// 2. PUBLIC ENQUIRY SUBMISSION (Unauthenticated, strictly validated & isolated)
// ---------------------------------------------------------------------------
export async function submitPublicEnquiryServer(params: {
  slug: string;
  username?: string;
  fullName: string;
  phone: string;
  email?: string;
  interestedIn?: string;
  message?: string;
  clientIp: string;
}): Promise<
  | { ok: true; leadId: string; wasDuplicate: boolean }
  | { ok: false; statusCode: number; error: string }
> {
  if (isMysqlConfigured()) {
    return mysqlSubmitPublicEnquiryServer(params);
  }
  const username = (params.username || "").toLowerCase().trim();
  const slug = params.slug.toLowerCase().trim();
  const lookupKey = username || slug;
  const fullName = params.fullName.trim().replace(/\s+/g, " ");
  const phone = params.phone.trim();
  const rawEmail = (params.email || "").trim().toLowerCase().slice(0, 160);
  const interestedIn = (params.interestedIn || "").trim().slice(0, 120);
  const message = (params.message || "").trim().slice(0, 1000);
  const phoneDigits = phone.replace(/\D/g, "");

  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(lookupKey)) {
    return { ok: false, statusCode: 404, error: "This enquiry form is unavailable." };
  }
  if (fullName.length < 2 || fullName.length > 100) {
    return { ok: false, statusCode: 400, error: "Please enter a valid full name (2–100 characters)." };
  }
  if (
    phone.length > 25 ||
    !/^[+\d\s().-]+$/.test(phone) ||
    phoneDigits.length < 7 ||
    phoneDigits.length > 15
  ) {
    return { ok: false, statusCode: 400, error: "Please enter a valid mobile number." };
  }
  let validatedEmail: string | undefined;
  if (rawEmail) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      return { ok: false, statusCode: 400, error: "Please enter a valid email address." };
    }
    validatedEmail = rawEmail;
  }

  const admin = createSupabaseAdminClient();
  if (admin) {
    const { data: business, error: businessError } = await admin
      .from("businesses")
      .select("id,account_status,account_lifecycle_status,status,public_enquiry_enabled,leads_management_enabled,public_enquiry_feature_enabled")
      .eq("public_enquiry_slug", slug)
      .maybeSingle();

    if (businessError) {
      return {
        ok: false,
        statusCode: 503,
        error: "Enquiry submission is temporarily unavailable. Please try again shortly.",
      };
    }

    if (
      !business ||
      !business.public_enquiry_enabled ||
      business.leads_management_enabled === false ||
      business.public_enquiry_feature_enabled === false ||
      business.account_lifecycle_status === "archived" ||
      (business.account_status || business.status || "active") !== "active"
    ) {
      return {
        ok: false,
        statusCode: 404,
        error: "This enquiry form is currently closed or unavailable.",
      };
    }

    const rateKey = hashRateLimitKey(`enquiry:${params.clientIp}`);
    const { data: allowed, error: rateError } = await admin.rpc(
      "consume_public_enquiry_rate_limit",
      { p_rate_key: rateKey }
    );
    if (rateError) {
      return {
        ok: false,
        statusCode: 503,
        error: "Enquiry submission is temporarily unavailable.",
      };
    }
      if (!allowed) {
        return {
          ok: false,
          statusCode: 429,
          error: "Too many enquiries submitted recently. Please try again in a few minutes.",
        };
      }

      const { data: rpcResult, error: rpcError } = await admin.rpc("submit_public_enquiry", {
        p_slug: slug,
        p_full_name: fullName,
        p_phone: phone,
        p_email: "",
        p_interested_service: interestedIn,
        p_message: message,
        p_consent_at: new Date().toISOString(),
      });

      if (rpcError) {
        return {
          ok: false,
          statusCode: 404,
          error: "This enquiry form is unavailable or the enquiry could not be saved.",
        };
      }

      const row = Array.isArray(rpcResult) ? rpcResult[0] : rpcResult;
      const leadId = String(row?.lead_id || "");
      const wasDuplicate = Boolean(row?.was_duplicate);
      if (!wasDuplicate && leadId) {
        const { data: bizRow } = await admin
          .from("businesses")
          .select("id")
          .eq("public_enquiry_slug", slug)
          .maybeSingle();
        if (bizRow?.id) {
          await emitBusinessNewLeadNotification({
            businessId: String(bizRow.id),
            leadId,
            leadName: fullName,
            interestedService: interestedIn || null,
            wasDuplicate: false,
          }).catch(() => undefined);
        }
      }
      return {
        ok: true,
        leadId,
        wasDuplicate,
      };
  }

  if (!allowLocalFallback()) {
    return {
      ok: false,
      statusCode: 503,
      error: "Enquiry service is currently unavailable.",
    };
  }

  // Local dev/demo mode
  const store = readLocalStore();
  let business = Object.values(store.businesses).find((b) => b.public_enquiry_slug === slug);
  if (!business && username) {
    const { listLocalAdminBusinesses } = await import("@/lib/admin-server");
    const matchedAdmin = listLocalAdminBusinesses().find(
      (b) => (b.public_username || "").trim().toLowerCase() === username
    );
    if (matchedAdmin) {
      business = ensureLocalBusiness(store, matchedAdmin.id);
    }
  }
  const adminBiz = getLocalAdminBusinessById(business?.id || "");
  let isWebsiteOpen = false;
  if (username && business && adminBiz?.public_website_enabled === true) {
    const { getBusinessPublicWebsiteSettings } = await import("@/lib/public-website-server");
    const webSettings = await getBusinessPublicWebsiteSettings({ businessId: business.id });
    isWebsiteOpen = Boolean(webSettings?.public_website_published);
    const efCfg = webSettings?.config.enquiry_form || {};
    if (efCfg.interested_in_enabled !== false && interestedIn && (efCfg.interested_in_options?.length ?? 0) > 0) {
      const matchedOpt = efCfg.interested_in_options!.find(
        (opt) => opt.toLowerCase() === interestedIn.toLowerCase()
      );
      if (!matchedOpt) {
        return {
          ok: false,
          statusCode: 400,
          error: "Please select a valid option from the Interested In dropdown.",
        };
      }
    }
  }
  if (
    !business ||
    business.account_status !== "active" ||
    adminBiz?.leads_management_enabled === false ||
    (username
      ? !isWebsiteOpen
      : !isWebsiteOpen &&
        (!business.public_enquiry_enabled || adminBiz?.public_enquiry_feature_enabled === false))
  ) {
    return {
      ok: false,
      statusCode: 404,
      error: "This enquiry form is currently closed or unavailable.",
    };
  }

  // Rate limit: max 8 submissions per IP per 10 minutes
  const now = Date.now();
  const windowStart = now - 10 * 60 * 1000;
  const rateKey = crypto.createHash("sha256").update(`local:${params.clientIp}`).digest("hex");
  const recentHits = (store.rateLimits[rateKey] || []).filter((ts) => ts > windowStart);
  if (recentHits.length >= 8) {
    return {
      ok: false,
      statusCode: 429,
      error: "Too many enquiries submitted recently. Please try again in a few minutes.",
    };
  }
  recentHits.push(now);
  store.rateLimits[rateKey] = recentHits;

  const nowIso = new Date(now).toISOString();

  // Check for existing lead with same normalized mobile number in THIS business ONLY
  const existingLead = store.leads.find(
    (lead) =>
      lead.business_id === business.id &&
      lead.phone.replace(/\D/g, "") === phoneDigits
  );

  if (existingLead) {
    // Guard against accidental double-click submissions within 60 seconds
    const recentDupSubmission = store.submissions.find(
      (s) =>
        s.business_id === business.id &&
        s.lead_id === existingLead.id &&
        now - new Date(s.submitted_at).getTime() < 60_000
    );

    if (!recentDupSubmission) {
      store.submissions.unshift({
        id: `sub-${crypto.randomUUID()}`,
        business_id: business.id,
        lead_id: existingLead.id,
        full_name: fullName,
        phone,
        interested_service: interestedIn || null,
        message: message || null,
        submitted_at: nowIso,
      });

      // Preserve existing status, follow-up date, and notes; append repeat enquiry entry
      const dateLabel = new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      }).format(new Date(now));

      const parts = [`[Repeat Public Enquiry ${dateLabel}]`];
      if (interestedIn) parts.push(`Interested in: ${interestedIn}.`);
      if (message) parts.push(message);
      const repeatLine = parts.join(" ");

      existingLead.latest_enquiry_at = nowIso;
      if (interestedIn) existingLead.interested_service = interestedIn;
      existingLead.notes = existingLead.notes
        ? `${existingLead.notes}\n${repeatLine}`
        : repeatLine;
    }

    writeLocalStore(store);
    return { ok: true, leadId: existingLead.id, wasDuplicate: true };
  }

  // Create new lead directly in Leads store under this business_id
  const newLead: Lead = {
    id: `lead-pub-${crypto.randomUUID()}`,
    business_id: business.id,
    full_name: fullName,
    phone,
    email: validatedEmail,
    source: username ? "public_website" : "public_enquiry_form",
    status: "new",
    interested_service: interestedIn || undefined,
    latest_enquiry_at: nowIso,
    notes: message || undefined,
    created_at: nowIso,
  };

  store.leads.unshift(newLead);
  store.submissions.unshift({
    id: `sub-${crypto.randomUUID()}`,
    business_id: business.id,
    lead_id: newLead.id,
    full_name: fullName,
    phone,
    interested_service: interestedIn || null,
    message: message || null,
    submitted_at: nowIso,
  });

  writeLocalStore(store);
  await emitBusinessNewLeadNotification({
    businessId: business.id,
    leadId: newLead.id,
    leadName: fullName,
    interestedService: interestedIn || null,
    wasDuplicate: false,
  }).catch(() => undefined);
  return { ok: true, leadId: newLead.id, wasDuplicate: false };
}

// ---------------------------------------------------------------------------
// 3. BUSINESS ADMIN SETTINGS (Authenticated, strictly tenant-scoped)
// ---------------------------------------------------------------------------
export async function getBusinessPublicEnquiryConfig(params: {
  businessId: string;
  fallbackBusiness?: Business | null;
  origin?: string;
}): Promise<BusinessPublicEnquiryConfig> {
  if (isMysqlConfigured()) {
    const config = await mysqlGetBusinessPublicEnquiryConfig(params);
    if (config) return config;
  }
  const { businessId, fallbackBusiness, origin } = params;
  const admin = createSupabaseAdminClient();

  if (admin) {
    const { data: business, error } = await admin
      .from("businesses")
      .select(
        "name,logo_url,phone,business_description,public_enquiry_slug,public_enquiry_enabled,public_phone_enabled,public_enquiry_options"
      )
      .eq("id", businessId)
      .maybeSingle();

    if (!error && business?.public_enquiry_slug) {
      const { count } = await admin
        .from("public_enquiry_submissions")
        .select("id", { count: "exact", head: true })
        .eq("business_id", businessId);

      return {
        public_enquiry_slug: business.public_enquiry_slug,
        public_enquiry_enabled: Boolean(business.public_enquiry_enabled),
        public_phone_enabled: Boolean(business.public_phone_enabled),
        business_description: business.business_description || "",
        public_enquiry_options: sanitizeEnquiryOptions(business.public_enquiry_options),
        business_name: business.name || fallbackBusiness?.name || "",
        logo_url: business.logo_url || "",
        phone: business.phone || "",
        enquiry_url: buildPublicEnquiryUrl(business.public_enquiry_slug, origin),
        total_enquiries: count ?? 0,
      };
    }
  }

  const store = readLocalStore();
  const biz = ensureLocalBusiness(store, businessId, fallbackBusiness);
  const totalEnquiries = store.submissions.filter((s) => s.business_id === businessId).length;

  return {
    public_enquiry_slug: biz.public_enquiry_slug,
    public_enquiry_enabled: biz.public_enquiry_enabled,
    public_phone_enabled: biz.public_phone_enabled,
    business_description: biz.business_description,
    public_enquiry_options: biz.public_enquiry_options,
    business_name: biz.name,
    logo_url: biz.logo_url,
    phone: biz.phone,
    enquiry_url: buildPublicEnquiryUrl(biz.public_enquiry_slug, origin),
    total_enquiries: totalEnquiries,
  };
}

export async function updateBusinessPublicEnquiryConfig(params: {
  businessId: string;
  fallbackBusiness?: Business | null;
  origin?: string;
  updates: {
    public_enquiry_enabled?: boolean;
    public_phone_enabled?: boolean;
    public_enquiry_slug?: string;
    business_description?: string;
    public_enquiry_options?: string[];
  };
}): Promise<
  | { ok: true; config: BusinessPublicEnquiryConfig }
  | { ok: false; statusCode: number; error: string }
> {
  const { businessId, fallbackBusiness, origin, updates } = params;

  let validatedSlug: string | undefined;
  if (updates.public_enquiry_slug !== undefined) {
    const check = validatePublicSlug(updates.public_enquiry_slug);
    if (!check.valid) {
      return { ok: false, statusCode: 400, error: check.error || "Invalid slug." };
    }
    validatedSlug = check.slug;
  }

  const cleanDescription =
    updates.business_description !== undefined
      ? updates.business_description.trim().slice(0, 600)
      : undefined;
  const cleanOptions =
    updates.public_enquiry_options !== undefined
      ? sanitizeEnquiryOptions(updates.public_enquiry_options)
      : undefined;

  if (isMysqlConfigured()) {
    return mysqlUpdateBusinessPublicEnquiryConfig({
      businessId,
      fallbackBusiness,
      origin,
      updates: {
        public_enquiry_enabled: updates.public_enquiry_enabled,
        public_phone_enabled: updates.public_phone_enabled,
        validatedSlug,
        business_description: cleanDescription,
        public_enquiry_options: cleanOptions,
      },
    });
  }

  const admin = createSupabaseAdminClient();
  if (admin) {
    if (validatedSlug) {
      const { data: conflict } = await admin
        .from("businesses")
        .select("id")
        .eq("public_enquiry_slug", validatedSlug)
        .neq("id", businessId)
        .maybeSingle();
      if (conflict) {
        return {
          ok: false,
          statusCode: 409,
          error: `The URL slug "${validatedSlug}" is already in use by another business.`,
        };
      }
    }

    const dbUpdate: Record<string, unknown> = {};
    if (typeof updates.public_enquiry_enabled === "boolean") {
      dbUpdate.public_enquiry_enabled = updates.public_enquiry_enabled;
    }
    if (typeof updates.public_phone_enabled === "boolean") {
      dbUpdate.public_phone_enabled = updates.public_phone_enabled;
    }
    if (validatedSlug !== undefined) {
      dbUpdate.public_enquiry_slug = validatedSlug;
    }
    if (cleanDescription !== undefined) {
      dbUpdate.business_description = cleanDescription;
    }
    if (cleanOptions !== undefined) {
      dbUpdate.public_enquiry_options = cleanOptions;
    }

    const { error } = await admin.from("businesses").update(dbUpdate).eq("id", businessId);
    if (!error) {
      const config = await getBusinessPublicEnquiryConfig({
        businessId,
        fallbackBusiness,
        origin,
      });
      return { ok: true, config };
    }
  }

  // Local dev/demo mode
  const store = readLocalStore();
  const biz = ensureLocalBusiness(store, businessId, fallbackBusiness);

  if (validatedSlug && validatedSlug !== biz.public_enquiry_slug) {
    const conflict = Object.values(store.businesses).find(
      (b) => b.id !== businessId && b.public_enquiry_slug === validatedSlug
    );
    if (conflict) {
      return {
        ok: false,
        statusCode: 409,
        error: `The URL slug "${validatedSlug}" is already in use by another business.`,
      };
    }
    biz.public_enquiry_slug = validatedSlug;
  }

  if (typeof updates.public_enquiry_enabled === "boolean") {
    biz.public_enquiry_enabled = updates.public_enquiry_enabled;
  }
  if (typeof updates.public_phone_enabled === "boolean") {
    biz.public_phone_enabled = updates.public_phone_enabled;
  }
  if (cleanDescription !== undefined) {
    biz.business_description = cleanDescription;
  }
  if (cleanOptions !== undefined) {
    biz.public_enquiry_options = cleanOptions;
  }

  store.businesses[businessId] = biz;
  writeLocalStore(store);

  const config = await getBusinessPublicEnquiryConfig({ businessId, fallbackBusiness, origin });
  return { ok: true, config };
}

export function syncBusinessBrandingToLocalPublicEnquiry(
  businessId: string,
  updates: { name?: string; logo_url?: string; business_description?: string; phone?: string },
  fallbackBusiness?: Business | null
) {
  const store = readLocalStore();
  const biz = ensureLocalBusiness(store, businessId, fallbackBusiness);
  if (typeof updates.name === "string" && updates.name.trim()) {
    biz.name = updates.name.trim();
  }
  if (typeof updates.logo_url === "string") {
    biz.logo_url = updates.logo_url;
  }
  if (typeof updates.business_description === "string") {
    biz.business_description = updates.business_description;
  }
  if (typeof updates.phone === "string") {
    biz.phone = updates.phone;
  }
  // Never silently alter biz.public_enquiry_slug when business name changes!
  store.businesses[businessId] = biz;
  writeLocalStore(store);
}

// ---------------------------------------------------------------------------
// 4. BUSINESS LEADS INTEGRATION (Authenticated, strictly tenant-scoped)
// ---------------------------------------------------------------------------
export async function listBusinessPublicEnquiryLeads(businessId: string): Promise<Lead[]> {
  if (isMysqlConfigured()) {
    return mysqlListBusinessLeads(businessId, { publicOnly: true });
  }
  const admin = createSupabaseAdminClient();
  if (admin) {
    const { data, error } = await admin
      .from("leads")
      .select(
        "id,business_id,full_name,phone,email,source,status,interested_plan_id,interested_service,latest_enquiry_at,next_followup_date,converted_member_id,notes,created_at"
      )
      .eq("business_id", businessId)
      .eq("source", "public_enquiry_form")
      .order("created_at", { ascending: false })
      .limit(1000);

    if (!error && data) {
      return data as Lead[];
    }
  }

  const store = readLocalStore();
  return store.leads
    .filter((lead) => lead.business_id === businessId)
    .sort((a, b) => ((a.latest_enquiry_at || a.created_at) < (b.latest_enquiry_at || b.created_at) ? 1 : -1));
}

export async function updateBusinessPublicEnquiryLead(params: {
  businessId: string;
  leadId: string;
  updates: {
    status?: Lead["status"];
    next_followup_date?: string | null;
    notes?: string | null;
    converted_member_id?: string | null;
  };
}): Promise<Lead | null> {
  if (isMysqlConfigured()) {
    const res = await mysqlUpdateBusinessLead(params);
    return res.ok ? res.lead : null;
  }
  const { businessId, leadId, updates } = params;
  const admin = createSupabaseAdminClient();

  if (admin) {
    const dbUpdate: Record<string, string | null> = {};
    if (updates.status) dbUpdate.status = updates.status;
    if (updates.next_followup_date !== undefined) {
      dbUpdate.next_followup_date = updates.next_followup_date || null;
    }
    if (updates.notes !== undefined) {
      dbUpdate.notes = updates.notes ? updates.notes.slice(0, 2000) : null;
    }
    if (updates.converted_member_id !== undefined) {
      dbUpdate.converted_member_id = updates.converted_member_id || null;
    }

    const { data, error } = await admin
      .from("leads")
      .update(dbUpdate)
      .eq("id", leadId)
      .eq("business_id", businessId)
      .select(
        "id,business_id,full_name,phone,email,source,status,interested_plan_id,interested_service,latest_enquiry_at,next_followup_date,converted_member_id,notes,created_at"
      )
      .maybeSingle();

    if (!error && data) {
      return data as Lead;
    }
  }

  const store = readLocalStore();
  const lead = store.leads.find((l) => l.id === leadId && l.business_id === businessId);
  if (!lead) return null;

  if (updates.status) lead.status = updates.status;
  if (updates.next_followup_date !== undefined) {
    lead.next_followup_date = updates.next_followup_date || undefined;
  }
  if (updates.notes !== undefined) {
    lead.notes = updates.notes ? updates.notes.slice(0, 2000) : undefined;
  }
  if (updates.converted_member_id !== undefined) {
    lead.converted_member_id = updates.converted_member_id || undefined;
  }
  writeLocalStore(store);
  return lead;
}
