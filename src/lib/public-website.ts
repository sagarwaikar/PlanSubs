export type PublicPageMode = "enquiry_only" | "full_website";

export interface PublicWebsiteServiceItem {
  id: string;
  name: string;
  description: string;
}

export interface PublicWebsiteGalleryItem {
  id: string;
  filename: string;
  caption?: string;
  uploaded_at: string;
}

export interface PublicWebsiteSocialLinks {
  instagram?: string;
  facebook?: string;
  youtube?: string;
  linkedin?: string;
  pinterest?: string;
  website?: string;
}

export interface PublicWebsiteEnquiryFormConfig {
  heading?: string;
  description?: string;
  submit_label?: string;
  email_enabled?: boolean;
  interested_in_enabled?: boolean;
  interested_in_options?: string[];
  message_enabled?: boolean;
}

export const DEFAULT_ENQUIRY_FORM_CONFIG: Required<PublicWebsiteEnquiryFormConfig> = {
  heading: "Send an Enquiry",
  description: "",
  submit_label: "Submit Enquiry",
  email_enabled: false,
  interested_in_enabled: true,
  interested_in_options: [],
  message_enabled: true,
};

export interface PublicWebsiteConfig {
  tagline?: string;
  about?: string;
  cover_image_filename?: string | null;
  services?: PublicWebsiteServiceItem[];
  gallery?: PublicWebsiteGalleryItem[];
  contact_phone?: string;
  whatsapp_number?: string;
  contact_email?: string;
  address?: string;
  google_maps_url?: string;
  social_links?: PublicWebsiteSocialLinks;
  enquiry_form?: PublicWebsiteEnquiryFormConfig;
  previous_usernames?: string[];
}

export const MAX_WEBSITE_SERVICES = 20;
export const MAX_WEBSITE_GALLERY_ITEMS = 12;
export const MAX_ENQUIRY_OPTIONS = 25;

export const RESERVED_PUBLIC_USERNAMES = new Set([
  "a",
  "account-status",
  "admin",
  "api",
  "app",
  "assets",
  "auth",
  "billing",
  "business",
  "contact",
  "dashboard",
  "docs",
  "e",
  "enquiry",
  "favicon.ico",
  "forgot-password",
  "help",
  "home",
  "leads",
  "login",
  "logout",
  "members",
  "memsubs",
  "next",
  "pricing",
  "privacy",
  "public",
  "register",
  "reset-password",
  "robots.txt",
  "settings",
  "signin",
  "signup",
  "sitemap.xml",
  "static",
  "super-admin",
  "support",
  "terms",
  "www",
  "_next",
]);

export function validatePublicUsername(raw: unknown): {
  valid: boolean;
  username: string;
  error?: string;
} {
  if (typeof raw !== "string") {
    return { valid: false, username: "", error: "Please enter a valid username." };
  }
  const trimmed = raw.trim();
  if (trimmed.includes("@")) {
    return {
      valid: false,
      username: "",
      error: "Username must not contain the @ symbol.",
    };
  }
  if (/\s/.test(trimmed)) {
    return {
      valid: false,
      username: "",
      error: "Username cannot contain spaces. Use hyphens instead.",
    };
  }
  const username = trimmed.toLowerCase();
  if (username.length < 3 || username.length > 50) {
    return {
      valid: false,
      username,
      error: "Username must be between 3 and 50 characters.",
    };
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(username)) {
    return {
      valid: false,
      username,
      error: "Username may only contain lowercase letters, numbers, and single hyphens.",
    };
  }
  if (RESERVED_PUBLIC_USERNAMES.has(username)) {
    return {
      valid: false,
      username,
      error: `"${username}" is a reserved system route. Please choose another username.`,
    };
  }
  return { valid: true, username };
}

export function validateSafeExternalUrl(raw: unknown): {
  valid: boolean;
  url: string;
  error?: string;
} {
  if (raw === undefined || raw === null || raw === "") {
    return { valid: true, url: "" };
  }
  if (typeof raw !== "string") {
    return { valid: false, url: "", error: "Invalid URL value." };
  }
  const trimmed = raw.trim();
  if (!trimmed) return { valid: true, url: "" };
  if (trimmed.length > 500) {
    return { valid: false, url: "", error: "URL must be 500 characters or fewer." };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return { valid: false, url: "", error: "Only http:// and https:// URLs are allowed." };
    }
    return { valid: true, url: parsed.toString() };
  } catch {
    return { valid: false, url: "", error: "Please enter a valid URL starting with https://." };
  }
}

export function isValidWebsiteMediaFilename(filename: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$/i.test(
    filename.trim()
  );
}

export function buildPublicWebsiteMediaUrl(businessId: string, filename: string): string {
  return `/api/public/website-media/${encodeURIComponent(businessId)}/${encodeURIComponent(filename)}`;
}

export function buildCanonicalPublicUrl(params: {
  publicUsername?: string | null;
  publicEnquirySlug?: string | null;
  origin?: string;
}): string {
  const base = (
    params.origin ||
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    ""
  )
    .trim()
    .replace(/\/+$/, "");

  const username = (params.publicUsername || "").trim().toLowerCase();
  if (username) {
    return base ? `${base}/${username}` : `/${username}`;
  }
  const slug = (params.publicEnquirySlug || "").trim().toLowerCase();
  if (slug) {
    return base ? `${base}/e/${slug}` : `/e/${slug}`;
  }
  return base || "/";
}

export function sanitizePublicWebsiteConfig(
  raw: unknown,
  existing?: PublicWebsiteConfig | null
): PublicWebsiteConfig {
  const src =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const base: PublicWebsiteConfig = existing ? { ...existing } : {};

  if (typeof src.tagline === "string") {
    base.tagline = src.tagline.trim().slice(0, 140);
  }
  if (typeof src.about === "string") {
    base.about = src.about.replace(/\r\n/g, "\n").trim().slice(0, 2500);
  }
  if (src.cover_image_filename === null) {
    base.cover_image_filename = null;
  } else if (
    typeof src.cover_image_filename === "string" &&
    isValidWebsiteMediaFilename(src.cover_image_filename)
  ) {
    base.cover_image_filename = src.cover_image_filename.trim();
  }

  if (Array.isArray(src.services)) {
    const cleanedServices: PublicWebsiteServiceItem[] = [];
    for (const item of src.services) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const name = typeof rec.name === "string" ? rec.name.trim().slice(0, 100) : "";
      if (!name) continue;
      const description =
        typeof rec.description === "string"
          ? rec.description.replace(/\r\n/g, "\n").trim().slice(0, 500)
          : "";
      const id =
        typeof rec.id === "string" && rec.id.trim()
          ? rec.id.trim().slice(0, 64)
          : `svc-${cleanedServices.length + 1}`;
      cleanedServices.push({ id, name, description });
      if (cleanedServices.length >= MAX_WEBSITE_SERVICES) break;
    }
    base.services = cleanedServices;
  }

  if (Array.isArray(src.gallery)) {
    const cleanedGallery: PublicWebsiteGalleryItem[] = [];
    for (const item of src.gallery) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const filename = typeof rec.filename === "string" ? rec.filename.trim() : "";
      if (!isValidWebsiteMediaFilename(filename)) continue;
      const caption = typeof rec.caption === "string" ? rec.caption.trim().slice(0, 140) : "";
      const id =
        typeof rec.id === "string" && rec.id.trim()
          ? rec.id.trim().slice(0, 64)
          : `img-${cleanedGallery.length + 1}`;
      const uploadedAt =
        typeof rec.uploaded_at === "string" && rec.uploaded_at.trim()
          ? rec.uploaded_at.trim()
          : new Date().toISOString();
      cleanedGallery.push({
        id,
        filename,
        caption: caption || undefined,
        uploaded_at: uploadedAt,
      });
      if (cleanedGallery.length >= MAX_WEBSITE_GALLERY_ITEMS) break;
    }
    base.gallery = cleanedGallery;
  }

  if (typeof src.contact_phone === "string") {
    base.contact_phone = src.contact_phone.trim().slice(0, 32);
  }
  if (typeof src.whatsapp_number === "string") {
    base.whatsapp_number = src.whatsapp_number.trim().slice(0, 32);
  }
  if (typeof src.contact_email === "string") {
    const email = src.contact_email.trim().toLowerCase().slice(0, 160);
    base.contact_email = !email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : base.contact_email;
  }
  if (typeof src.address === "string") {
    base.address = src.address.replace(/\r\n/g, "\n").trim().slice(0, 500);
  }
  if (typeof src.google_maps_url === "string") {
    const check = validateSafeExternalUrl(src.google_maps_url);
    if (check.valid) {
      base.google_maps_url = check.url;
    }
  }

  if (src.social_links && typeof src.social_links === "object" && !Array.isArray(src.social_links)) {
    const socialIn = src.social_links as Record<string, unknown>;
    const nextSocial: PublicWebsiteSocialLinks = { ...(base.social_links || {}) };
    const keys: Array<keyof PublicWebsiteSocialLinks> = [
      "instagram",
      "facebook",
      "youtube",
      "linkedin",
      "pinterest",
      "website",
    ];
    for (const key of keys) {
      if (key in socialIn) {
        const check = validateSafeExternalUrl(socialIn[key]);
        if (check.valid) {
          nextSocial[key] = check.url || undefined;
        }
      }
    }
    base.social_links = nextSocial;
  }

  if (src.enquiry_form && typeof src.enquiry_form === "object" && !Array.isArray(src.enquiry_form)) {
    const ef = src.enquiry_form as Record<string, unknown>;
    const prevEf = base.enquiry_form || {};
    const nextEf: PublicWebsiteEnquiryFormConfig = { ...prevEf };

    if (typeof ef.heading === "string") {
      nextEf.heading = ef.heading.trim().slice(0, 100) || DEFAULT_ENQUIRY_FORM_CONFIG.heading;
    }
    if (typeof ef.description === "string") {
      nextEf.description = ef.description.replace(/\r\n/g, "\n").trim().slice(0, 300);
    }
    if (typeof ef.submit_label === "string") {
      nextEf.submit_label =
        ef.submit_label.trim().slice(0, 40) || DEFAULT_ENQUIRY_FORM_CONFIG.submit_label;
    }
    if (typeof ef.email_enabled === "boolean") {
      nextEf.email_enabled = ef.email_enabled;
    }
    if (typeof ef.interested_in_enabled === "boolean") {
      nextEf.interested_in_enabled = ef.interested_in_enabled;
    }
    if (typeof ef.message_enabled === "boolean") {
      nextEf.message_enabled = ef.message_enabled;
    }
    if (Array.isArray(ef.interested_in_options)) {
      const seen = new Set<string>();
      const cleaned: string[] = [];
      for (const item of ef.interested_in_options) {
        if (typeof item !== "string") continue;
        const val = item.trim().replace(/\s+/g, " ").slice(0, 80);
        if (!val) continue;
        const key = val.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        cleaned.push(val);
        if (cleaned.length >= MAX_ENQUIRY_OPTIONS) break;
      }
      nextEf.interested_in_options = cleaned;
    }
    base.enquiry_form = nextEf;
  }

  if (Array.isArray(src.previous_usernames)) {
    base.previous_usernames = Array.from(
      new Set(
        src.previous_usernames
          .filter((item): item is string => typeof item === "string")
          .map((item) => item.trim().toLowerCase())
          .filter((item) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item))
      )
    ).slice(0, 15);
  }

  return base;
}
