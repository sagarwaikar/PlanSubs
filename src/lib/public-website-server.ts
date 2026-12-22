import "server-only";

import fs from "node:fs";
import path from "node:path";
import type { Prisma } from "@prisma/client";
import { getPrismaClient, isMysqlConfigured } from "@/lib/db";
import { allowLocalFallback } from "@/lib/security";
import { sanitizeBrandTheme } from "@/lib/brand-themes";
import { getLocalAdminBusinessById, listLocalAdminBusinesses } from "@/lib/admin-server";
import { getLocalBusinessBranding } from "@/lib/business-branding-server";
import {
  getBusinessPublicEnquiryConfig,
  getPublicBusinessBySlug,
  sanitizeEnquiryOptions,
} from "@/lib/public-enquiry-server";
import {
  buildCanonicalPublicUrl,
  isValidWebsiteMediaFilename,
  sanitizePublicWebsiteConfig,
  validatePublicUsername,
  type PublicPageMode,
  type PublicWebsiteConfig,
} from "@/lib/public-website";
import type { BrandThemeConfig, Business } from "@/types";

export interface BusinessPublicWebsiteSettings {
  business_id: string;
  business_name: string;
  logo_url: string;
  public_website_enabled: boolean;
  public_username: string | null;
  public_enquiry_slug: string | null;
  public_url: string;
  legacy_enquiry_url: string | null;
  public_website_published: boolean;
  public_page_mode: PublicPageMode;
  config: PublicWebsiteConfig;
}

export interface PublicWebsiteRenderData {
  id: string;
  business_name: string;
  category: string;
  logo_url: string;
  brand_theme: BrandThemeConfig;
  public_username: string | null;
  public_enquiry_slug: string;
  is_active: boolean;
  public_website_enabled: boolean;
  public_website_published: boolean;
  public_page_mode: PublicPageMode;
  public_enquiry_enabled: boolean;
  leads_management_enabled: boolean;
  public_enquiry_feature_enabled: boolean;
  public_enquiry_options: string[];
  public_phone: string | null;
  config: PublicWebsiteConfig;
  // Merged convenience fields for the template (reusing business defaults)
  tagline: string;
  about: string;
  contact_phone: string;
  whatsapp_number: string;
  contact_email: string;
  address: string;
  google_maps_url: string;
  latitude: number | null;
  longitude: number | null;
  social_links: {
    instagram?: string;
    facebook?: string;
    youtube?: string;
    linkedin?: string;
    pinterest?: string;
    website?: string;
  };
}

export type PublicPageResolution =
  | { kind: "found"; data: PublicWebsiteRenderData }
  | { kind: "redirect"; redirectToUsername: string }
  | { kind: "not_found" };

// ---------------------------------------------------------------------------
// Media directory helper (outside public/, tenant-scoped)
// ---------------------------------------------------------------------------
export function getPublicWebsiteMediaRoot(): string {
  const configured = (process.env.MEMSUBS_UPLOAD_DIR || "").trim();
  const base = configured
    ? path.resolve(configured)
    : path.join(process.cwd(), ".memsubs-local-data");
  return path.join(base, "public-website");
}

export function getBusinessWebsiteMediaDir(businessId: string): string {
  const safeBiz = businessId.replace(/[^a-zA-Z0-9_-]/g, "");
  return path.join(getPublicWebsiteMediaRoot(), safeBiz);
}

export function getWebsiteMediaFilePath(businessId: string, filename: string): string | null {
  if (!isValidWebsiteMediaFilename(filename)) return null;
  const dir = getBusinessWebsiteMediaDir(businessId);
  const resolved = path.resolve(dir, filename);
  if (!resolved.startsWith(path.resolve(dir) + path.sep)) return null;
  return resolved;
}

// ---------------------------------------------------------------------------
// Local dev/demo JSON store (used only when DATABASE_URL is unset)
// ---------------------------------------------------------------------------
interface LocalWebsiteRecord {
  public_website_published: boolean;
  public_page_mode: PublicPageMode;
  config: PublicWebsiteConfig;
}

const LOCAL_DIR = path.join(process.cwd(), ".memsubs-local-data");
const LOCAL_WEBSITE_FILE = path.join(LOCAL_DIR, "public-websites.json");

function readLocalWebsiteStore(): Record<string, LocalWebsiteRecord> {
  try {
    if (fs.existsSync(LOCAL_WEBSITE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LOCAL_WEBSITE_FILE, "utf-8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, LocalWebsiteRecord>;
      }
    }
  } catch {
    // Fallback cleanly
  }
  return {};
}

function writeLocalWebsiteStore(data: Record<string, LocalWebsiteRecord>) {
  try {
    if (!fs.existsSync(LOCAL_DIR)) fs.mkdirSync(LOCAL_DIR, { recursive: true });
    fs.writeFileSync(LOCAL_WEBSITE_FILE, JSON.stringify(data, null, 2), "utf-8");
  } catch (err) {
    console.error("Failed to save local public website store:", err);
  }
}

// ---------------------------------------------------------------------------
// 1. Super Admin Username Availability Check
// ---------------------------------------------------------------------------
export async function checkPublicUsernameAvailability(params: {
  username: string;
  excludeBusinessId?: string;
}): Promise<{
  valid: boolean;
  available: boolean;
  username: string;
  ownerBusinessId?: string;
  ownerBusinessName?: string;
  error?: string;
}> {
  const check = validatePublicUsername(params.username);
  if (!check.valid) {
    return {
      valid: false,
      available: false,
      username: check.username,
      error: check.error,
    };
  }

  const normalized = check.username;

  if (isMysqlConfigured()) {
    const prisma = getPrismaClient();
    if (!prisma) {
      return {
        valid: true,
        available: false,
        username: normalized,
        error: "Database service unavailable.",
      };
    }

    const existing = await prisma.business.findFirst({
      where: {
        publicUsername: normalized,
        ...(params.excludeBusinessId ? { id: { not: params.excludeBusinessId } } : {}),
      },
      select: { id: true, name: true },
    });

    if (existing) {
      return {
        valid: true,
        available: false,
        username: normalized,
        ownerBusinessId: existing.id,
        ownerBusinessName: existing.name,
        error: `Username "${normalized}" is already assigned to ${existing.name}.`,
      };
    }

    return { valid: true, available: true, username: normalized };
  }

  if (!allowLocalFallback()) {
    return {
      valid: true,
      available: false,
      username: normalized,
      error: "Database service unavailable.",
    };
  }

  const allLocal = listLocalAdminBusinesses();
  const conflict = allLocal.find(
    (b) =>
      b.id !== params.excludeBusinessId &&
      (b.public_username || "").trim().toLowerCase() === normalized
  );
  if (conflict) {
    return {
      valid: true,
      available: false,
      username: normalized,
      ownerBusinessId: conflict.id,
      ownerBusinessName: conflict.name,
      error: `Username "${normalized}" is already assigned to ${conflict.name}.`,
    };
  }

  return { valid: true, available: true, username: normalized };
}

// ---------------------------------------------------------------------------
// 2. Business Admin Settings Read / Update (Strictly Tenant-Scoped)
// ---------------------------------------------------------------------------
export async function getBusinessPublicWebsiteSettings(params: {
  businessId: string;
  fallbackBusiness?: Business | null;
  origin?: string;
}): Promise<BusinessPublicWebsiteSettings | null> {
  const { businessId, fallbackBusiness, origin } = params;

  if (isMysqlConfigured()) {
    const prisma = getPrismaClient();
    if (!prisma) return null;

    const biz = await prisma.business.findUnique({
      where: { id: businessId },
      select: {
        id: true,
        name: true,
        logoUrl: true,
        phone: true,
        email: true,
        address: true,
        businessDescription: true,
        instagramUrl: true,
        facebookUrl: true,
        googleBusinessUrl: true,
        publicEnquirySlug: true,
        publicWebsiteEnabled: true,
        publicUsername: true,
        publicWebsitePublished: true,
        publicPageMode: true,
        publicWebsiteConfig: true,
      },
    });
    if (!biz) return null;

    const savedConfig = sanitizePublicWebsiteConfig(biz.publicWebsiteConfig);
    const mergedConfig: PublicWebsiteConfig = {
      ...savedConfig,
      about: savedConfig.about ?? biz.businessDescription ?? "",
      contact_phone: savedConfig.contact_phone ?? biz.phone ?? "",
      whatsapp_number: savedConfig.whatsapp_number ?? biz.phone ?? "",
      contact_email: savedConfig.contact_email ?? biz.email ?? "",
      address: savedConfig.address ?? biz.address ?? "",
      google_maps_url: savedConfig.google_maps_url ?? biz.googleBusinessUrl ?? "",
      social_links: {
        instagram: savedConfig.social_links?.instagram ?? biz.instagramUrl ?? undefined,
        facebook: savedConfig.social_links?.facebook ?? biz.facebookUrl ?? undefined,
        youtube: savedConfig.social_links?.youtube,
        linkedin: savedConfig.social_links?.linkedin,
        pinterest: savedConfig.social_links?.pinterest,
        website: savedConfig.social_links?.website,
      },
    };

    const publicUrl = buildCanonicalPublicUrl({
      publicUsername: biz.publicUsername,
      publicEnquirySlug: biz.publicEnquirySlug,
      origin,
    });
    const legacyUrl = biz.publicEnquirySlug
      ? buildCanonicalPublicUrl({ publicEnquirySlug: biz.publicEnquirySlug, origin })
      : null;

    return {
      business_id: biz.id,
      business_name: biz.name,
      logo_url: biz.logoUrl || "",
      public_website_enabled: biz.publicWebsiteEnabled === true,
      public_username: biz.publicUsername ?? null,
      public_enquiry_slug: biz.publicEnquirySlug ?? null,
      public_url: publicUrl,
      legacy_enquiry_url: legacyUrl,
      public_website_published: biz.publicWebsitePublished === true,
      public_page_mode: biz.publicPageMode === "full_website" ? "full_website" : "enquiry_only",
      config: mergedConfig,
    };
  }

  if (!allowLocalFallback()) return null;

  const adminBiz = getLocalAdminBusinessById(businessId);
  const branding = getLocalBusinessBranding(businessId);
  const enquiryCfg = await getBusinessPublicEnquiryConfig({
    businessId,
    fallbackBusiness,
    origin,
  });
  const localStore = readLocalWebsiteStore();
  const rec = localStore[businessId];
  const savedConfig = sanitizePublicWebsiteConfig(rec?.config);

  const publicUsername = adminBiz?.public_username ?? fallbackBusiness?.public_username ?? null;
  const publicWebsiteEnabled =
    adminBiz?.public_website_enabled ?? fallbackBusiness?.public_website_enabled ?? false;
  const slug = enquiryCfg.public_enquiry_slug || null;

  const mergedConfig: PublicWebsiteConfig = {
    ...savedConfig,
    about: savedConfig.about ?? branding?.business_description ?? fallbackBusiness?.business_description ?? "",
    contact_phone: savedConfig.contact_phone ?? branding?.phone ?? fallbackBusiness?.phone ?? "",
    whatsapp_number: savedConfig.whatsapp_number ?? branding?.phone ?? fallbackBusiness?.phone ?? "",
    contact_email: savedConfig.contact_email ?? adminBiz?.email ?? fallbackBusiness?.email ?? "",
    address: savedConfig.address ?? branding?.address ?? fallbackBusiness?.address ?? "",
    google_maps_url: savedConfig.google_maps_url ?? branding?.google_business_url ?? "",
    social_links: {
      instagram: savedConfig.social_links?.instagram ?? branding?.instagram_url ?? undefined,
      facebook: savedConfig.social_links?.facebook ?? branding?.facebook_url ?? undefined,
      youtube: savedConfig.social_links?.youtube,
      linkedin: savedConfig.social_links?.linkedin,
      pinterest: savedConfig.social_links?.pinterest,
      website: savedConfig.social_links?.website,
    },
  };

  return {
    business_id: businessId,
    business_name: branding?.name || adminBiz?.name || fallbackBusiness?.name || "Business",
    logo_url: branding?.logo_url || fallbackBusiness?.logo_url || "",
    public_website_enabled: Boolean(publicWebsiteEnabled),
    public_username: publicUsername,
    public_enquiry_slug: slug,
    public_url: buildCanonicalPublicUrl({
      publicUsername,
      publicEnquirySlug: slug,
      origin,
    }),
    legacy_enquiry_url: slug
      ? buildCanonicalPublicUrl({ publicEnquirySlug: slug, origin })
      : null,
    public_website_published: rec?.public_website_published === true,
    public_page_mode: rec?.public_page_mode === "full_website" ? "full_website" : "enquiry_only",
    config: mergedConfig,
  };
}

export async function updateBusinessPublicWebsiteSettings(params: {
  businessId: string;
  fallbackBusiness?: Business | null;
  origin?: string;
  updates: {
    public_website_published?: boolean;
    public_page_mode?: PublicPageMode;
    config?: unknown;
  };
}): Promise<
  | { ok: true; settings: BusinessPublicWebsiteSettings }
  | { ok: false; statusCode: number; error: string }
> {
  const { businessId, fallbackBusiness, origin, updates } = params;

  if (isMysqlConfigured()) {
    const prisma = getPrismaClient();
    if (!prisma) {
      return { ok: false, statusCode: 503, error: "Database service unavailable." };
    }

    const existing = await prisma.business.findUnique({
      where: { id: businessId },
      select: {
        id: true,
        publicWebsiteEnabled: true,
        publicWebsiteConfig: true,
      },
    });
    if (!existing) {
      return { ok: false, statusCode: 404, error: "Business workspace not found." };
    }
    if (!existing.publicWebsiteEnabled) {
      return {
        ok: false,
        statusCode: 403,
        error: "Public Website is disabled for this business by the platform administrator.",
      };
    }

    const existingConfig = sanitizePublicWebsiteConfig(existing.publicWebsiteConfig);
    const nextConfig =
      updates.config !== undefined
        ? sanitizePublicWebsiteConfig(updates.config, {
            ...existingConfig,
            // Preserve server-managed alias list so Business Admin cannot tamper with it
            previous_usernames: existingConfig.previous_usernames,
          })
        : existingConfig;
    if (existingConfig.previous_usernames) {
      nextConfig.previous_usernames = existingConfig.previous_usernames;
    }

    const data: Prisma.BusinessUpdateInput = {};
    if (typeof updates.public_website_published === "boolean") {
      data.publicWebsitePublished = updates.public_website_published;
    }
    if (updates.public_page_mode === "full_website" || updates.public_page_mode === "enquiry_only") {
      data.publicPageMode = updates.public_page_mode;
    }
    if (updates.config !== undefined) {
      data.publicWebsiteConfig = nextConfig as unknown as Prisma.InputJsonValue;
    }

    await prisma.business.update({
      where: { id: businessId },
      data,
    });

    const settings = await getBusinessPublicWebsiteSettings({
      businessId,
      fallbackBusiness,
      origin,
    });
    if (!settings) {
      return { ok: false, statusCode: 500, error: "Could not reload Public Website settings." };
    }
    return { ok: true, settings };
  }

  if (!allowLocalFallback()) {
    return { ok: false, statusCode: 503, error: "Database service unavailable." };
  }

  const adminBiz = getLocalAdminBusinessById(businessId);
  const enabled = adminBiz?.public_website_enabled ?? fallbackBusiness?.public_website_enabled ?? false;
  if (!enabled) {
    return {
      ok: false,
      statusCode: 403,
      error: "Public Website is disabled for this business by the platform administrator.",
    };
  }

  const localStore = readLocalWebsiteStore();
  const prev = localStore[businessId] || {
    public_website_published: false,
    public_page_mode: "enquiry_only" as PublicPageMode,
    config: {},
  };
  const existingConfig = sanitizePublicWebsiteConfig(prev.config);
  const nextConfig =
    updates.config !== undefined
      ? sanitizePublicWebsiteConfig(updates.config, existingConfig)
      : existingConfig;
  if (existingConfig.previous_usernames) {
    nextConfig.previous_usernames = existingConfig.previous_usernames;
  }

  localStore[businessId] = {
    public_website_published:
      typeof updates.public_website_published === "boolean"
        ? updates.public_website_published
        : prev.public_website_published,
    public_page_mode:
      updates.public_page_mode === "full_website" || updates.public_page_mode === "enquiry_only"
        ? updates.public_page_mode
        : prev.public_page_mode,
    config: nextConfig,
  };
  writeLocalWebsiteStore(localStore);

  const settings = await getBusinessPublicWebsiteSettings({
    businessId,
    fallbackBusiness,
    origin,
  });
  if (!settings) {
    return { ok: false, statusCode: 500, error: "Could not reload Public Website settings." };
  }
  return { ok: true, settings };
}

// ---------------------------------------------------------------------------
// 3. Public Resolution by Username (Primary) or Legacy /e/[slug]
// ---------------------------------------------------------------------------
function toFiniteNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  const n = typeof val === "number" ? val : Number(val);
  return Number.isFinite(n) ? n : null;
}

async function buildMysqlRenderData(biz: {
  id: string;
  name: string;
  category: string;
  phone: string;
  email: string | null;
  address: string | null;
  businessDescription: string | null;
  logoUrl: string | null;
  brandTheme: unknown;
  instagramUrl: string | null;
  facebookUrl: string | null;
  googleBusinessUrl: string | null;
  publicEnquirySlug: string | null;
  publicEnquiryEnabled: boolean;
  publicPhoneEnabled: boolean;
  publicEnquiryOptions: unknown;
  leadsManagementEnabled: boolean;
  publicEnquiryFeatureEnabled: boolean;
  publicWebsiteEnabled: boolean;
  publicUsername: string | null;
  publicWebsitePublished: boolean;
  publicPageMode: string;
  publicWebsiteConfig: unknown;
  attendanceLatitude: unknown;
  attendanceLongitude: unknown;
  accountStatus: string;
  accountLifecycleStatus: string;
  status: string;
}): Promise<PublicWebsiteRenderData> {
  const isActive =
    biz.accountLifecycleStatus !== "archived" &&
    (biz.accountStatus || biz.status || "active") === "active";
  const enquiryOpen =
    isActive &&
    biz.leadsManagementEnabled !== false &&
    Boolean(biz.publicWebsiteEnabled) &&
    Boolean(biz.publicWebsitePublished);

  let options: string[] = [];
  if (enquiryOpen) {
    options = sanitizeEnquiryOptions(biz.publicEnquiryOptions);
    if (options.length === 0) {
      const prisma = getPrismaClient();
      if (prisma) {
        const plans = await prisma.membershipPlan.findMany({
          where: { businessId: biz.id, isActive: true },
          select: { name: true },
          take: 15,
        });
        options = plans.map((p) => p.name).filter(Boolean);
      }
    }
  }

  const cfg = sanitizePublicWebsiteConfig(biz.publicWebsiteConfig);

  return {
    id: biz.id,
    business_name: biz.name,
    category: biz.category || "other",
    logo_url: biz.logoUrl || "",
    brand_theme: sanitizeBrandTheme(
      biz.brandTheme && typeof biz.brandTheme === "object"
        ? (biz.brandTheme as Partial<BrandThemeConfig>)
        : undefined
    ),
    public_username: biz.publicUsername ?? null,
    public_enquiry_slug: biz.publicEnquirySlug || biz.publicUsername || "",
    is_active: isActive,
    public_website_enabled: biz.publicWebsiteEnabled === true,
    public_website_published: biz.publicWebsitePublished === true,
    public_page_mode: biz.publicPageMode === "full_website" ? "full_website" : "enquiry_only",
    public_enquiry_enabled: Boolean(biz.publicEnquiryEnabled),
    leads_management_enabled: biz.leadsManagementEnabled !== false,
    public_enquiry_feature_enabled: biz.publicEnquiryFeatureEnabled !== false,
    public_enquiry_options: options,
    public_phone: biz.publicPhoneEnabled && biz.phone ? biz.phone : null,
    config: cfg,
    tagline: cfg.tagline || "",
    about: cfg.about || biz.businessDescription || "",
    contact_phone: cfg.contact_phone || (biz.publicPhoneEnabled ? biz.phone : "") || "",
    whatsapp_number: cfg.whatsapp_number || "",
    contact_email: cfg.contact_email || "",
    address: cfg.address || biz.address || "",
    google_maps_url: cfg.google_maps_url || biz.googleBusinessUrl || "",
    latitude: toFiniteNumber(biz.attendanceLatitude),
    longitude: toFiniteNumber(biz.attendanceLongitude),
    social_links: {
      instagram: cfg.social_links?.instagram || biz.instagramUrl || undefined,
      facebook: cfg.social_links?.facebook || biz.facebookUrl || undefined,
      youtube: cfg.social_links?.youtube || undefined,
      linkedin: cfg.social_links?.linkedin || undefined,
      pinterest: cfg.social_links?.pinterest || undefined,
      website: cfg.social_links?.website || undefined,
    },
  };
}

const MYSQL_PUBLIC_WEBSITE_SELECT = {
  id: true,
  name: true,
  category: true,
  phone: true,
  email: true,
  address: true,
  businessDescription: true,
  logoUrl: true,
  brandTheme: true,
  instagramUrl: true,
  facebookUrl: true,
  googleBusinessUrl: true,
  publicEnquirySlug: true,
  publicEnquiryEnabled: true,
  publicPhoneEnabled: true,
  publicEnquiryOptions: true,
  leadsManagementEnabled: true,
  publicEnquiryFeatureEnabled: true,
  publicWebsiteEnabled: true,
  publicUsername: true,
  publicWebsitePublished: true,
  publicPageMode: true,
  publicWebsiteConfig: true,
  attendanceLatitude: true,
  attendanceLongitude: true,
  accountStatus: true,
  accountLifecycleStatus: true,
  status: true,
} as const;

export async function resolvePublicPageByUsername(
  rawUsername: string
): Promise<PublicPageResolution> {
  const check = validatePublicUsername(rawUsername);
  if (!check.valid) return { kind: "not_found" };
  const username = check.username;

  if (isMysqlConfigured()) {
    const prisma = getPrismaClient();
    if (!prisma) return { kind: "not_found" };

    const direct = await prisma.business.findUnique({
      where: { publicUsername: username },
      select: MYSQL_PUBLIC_WEBSITE_SELECT,
    });
    if (direct) {
      return { kind: "found", data: await buildMysqlRenderData(direct) };
    }

    // Check previous_usernames alias for safe redirect (never redirect to another business)
    const candidates = await prisma.business.findMany({
      where: {
        publicUsername: { not: null },
        accountLifecycleStatus: { not: "archived" },
      },
      select: { publicUsername: true, publicWebsiteConfig: true },
      take: 500,
    });
    for (const c of candidates) {
      if (!c.publicUsername) continue;
      const cfg = sanitizePublicWebsiteConfig(c.publicWebsiteConfig);
      if (cfg.previous_usernames?.includes(username)) {
        return { kind: "redirect", redirectToUsername: c.publicUsername };
      }
    }

    return { kind: "not_found" };
  }

  if (!allowLocalFallback()) return { kind: "not_found" };

  const allLocal = listLocalAdminBusinesses();
  const matched = allLocal.find(
    (b) => (b.public_username || "").trim().toLowerCase() === username
  );
  if (matched) {
    const settings = await getBusinessPublicWebsiteSettings({ businessId: matched.id });
    const enquiryProfile = settings?.public_enquiry_slug
      ? await getPublicBusinessBySlug(settings.public_enquiry_slug)
      : null;
    if (!settings) return { kind: "not_found" };
    const cfg = settings.config;
    return {
      kind: "found",
      data: {
        id: matched.id,
        business_name: settings.business_name,
        category: matched.category || "other",
        logo_url: settings.logo_url,
        brand_theme: sanitizeBrandTheme(enquiryProfile?.brand_theme),
        public_username: matched.public_username ?? null,
        public_enquiry_slug: settings.public_enquiry_slug || matched.public_username || "",
        is_active:
          matched.account_status === "active" && matched.account_lifecycle_status !== "archived",
        public_website_enabled: matched.public_website_enabled === true,
        public_website_published: settings.public_website_published,
        public_page_mode: settings.public_page_mode,
        public_enquiry_enabled: enquiryProfile?.public_enquiry_enabled ?? true,
        leads_management_enabled: matched.leads_management_enabled !== false,
        public_enquiry_feature_enabled: matched.public_enquiry_feature_enabled !== false,
        public_enquiry_options: enquiryProfile?.public_enquiry_options ?? [],
        public_phone: enquiryProfile?.phone ?? null,
        config: cfg,
        tagline: cfg.tagline || "",
        about: cfg.about || "",
        contact_phone: cfg.contact_phone || "",
        whatsapp_number: cfg.whatsapp_number || "",
        contact_email: cfg.contact_email || "",
        address: cfg.address || "",
        google_maps_url: cfg.google_maps_url || "",
        latitude: null,
        longitude: null,
        social_links: cfg.social_links || {},
      },
    };
  }

  // Check local previous_usernames alias
  const localWebsites = readLocalWebsiteStore();
  for (const b of allLocal) {
    if (!b.public_username) continue;
    const cfg = sanitizePublicWebsiteConfig(localWebsites[b.id]?.config);
    if (cfg.previous_usernames?.includes(username)) {
      return { kind: "redirect", redirectToUsername: b.public_username };
    }
  }

  return { kind: "not_found" };
}

export async function resolvePublicPageBySlug(
  rawSlug: string
): Promise<PublicWebsiteRenderData | null> {
  const slug = rawSlug.toLowerCase().trim();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return null;

  if (isMysqlConfigured()) {
    const prisma = getPrismaClient();
    if (!prisma) return null;

    const biz = await prisma.business.findUnique({
      where: { publicEnquirySlug: slug },
      select: MYSQL_PUBLIC_WEBSITE_SELECT,
    });
    if (!biz) return null;
    return buildMysqlRenderData(biz);
  }

  if (!allowLocalFallback()) return null;

  const enquiryProfile = await getPublicBusinessBySlug(slug);
  if (!enquiryProfile) return null;

  const settings = await getBusinessPublicWebsiteSettings({ businessId: enquiryProfile.id });
  const adminBiz = getLocalAdminBusinessById(enquiryProfile.id);
  const cfg = settings?.config || {};

  return {
    id: enquiryProfile.id,
    business_name: enquiryProfile.name,
    category: enquiryProfile.category,
    logo_url: enquiryProfile.logo_url,
    brand_theme: sanitizeBrandTheme(enquiryProfile.brand_theme),
    public_username: adminBiz?.public_username ?? null,
    public_enquiry_slug: enquiryProfile.slug,
    is_active: enquiryProfile.is_active,
    public_website_enabled: adminBiz?.public_website_enabled === true,
    public_website_published: settings?.public_website_published === true,
    public_page_mode: settings?.public_page_mode ?? "enquiry_only",
    public_enquiry_enabled: enquiryProfile.public_enquiry_enabled,
    leads_management_enabled: enquiryProfile.leads_management_enabled,
    public_enquiry_feature_enabled: enquiryProfile.public_enquiry_feature_enabled,
    public_enquiry_options: enquiryProfile.public_enquiry_options,
    public_phone: enquiryProfile.phone,
    config: cfg,
    tagline: cfg.tagline || "",
    about: cfg.about || enquiryProfile.business_description || "",
    contact_phone: cfg.contact_phone || enquiryProfile.phone || "",
    whatsapp_number: cfg.whatsapp_number || "",
    contact_email: cfg.contact_email || "",
    address: cfg.address || "",
    google_maps_url: cfg.google_maps_url || enquiryProfile.google_business_url || "",
    latitude: null,
    longitude: null,
    social_links: {
      instagram: cfg.social_links?.instagram || enquiryProfile.instagram_url || undefined,
      facebook: cfg.social_links?.facebook || enquiryProfile.facebook_url || undefined,
      youtube: cfg.social_links?.youtube || undefined,
      linkedin: cfg.social_links?.linkedin || undefined,
      pinterest: cfg.social_links?.pinterest || undefined,
      website: cfg.social_links?.website || undefined,
    },
  };
}
