import "server-only";

import fs from "node:fs";
import path from "node:path";
import { sanitizeBrandTheme } from "@/lib/brand-themes";
import type { BrandThemeConfig, MembershipPauseSettings } from "@/types";

export interface LocalBusinessBrandingRecord {
  name?: string;
  logo_url?: string;
  instagram_url?: string;
  facebook_url?: string;
  google_business_url?: string;
  phone?: string;
  address?: string;
  upi_id?: string;
  upi_name?: string;
  upi_qr_url?: string;
  attendance_latitude?: number | null;
  attendance_longitude?: number | null;
  attendance_location_accuracy_m?: number | null;
  attendance_location_updated_at?: string;
  attendance_location_address?: string | null;
  business_description?: string;
  timezone?: string;
  brand_theme?: BrandThemeConfig;
  membership_pause_settings?: MembershipPauseSettings;
  grace_period_days?: number;
}

const LOCAL_DIR = path.join(process.cwd(), ".memsubs-local-data");
const LOCAL_FILE = path.join(LOCAL_DIR, "business-branding.json");
const LOCAL_LOCATION_AUDIT_FILE = path.join(LOCAL_DIR, "location-audit.json");

export interface LocalLocationAuditEntry {
  id: string;
  business_id: string;
  actor_user_id?: string | null;
  actor_name: string;
  previous_latitude: number | null;
  previous_longitude: number | null;
  new_latitude: number;
  new_longitude: number;
  created_at: string;
}

export function appendLocalLocationAudit(entry: Omit<LocalLocationAuditEntry, "id" | "created_at">) {
  try {
    if (!fs.existsSync(LOCAL_DIR)) fs.mkdirSync(LOCAL_DIR, { recursive: true });
    let list: LocalLocationAuditEntry[] = [];
    if (fs.existsSync(LOCAL_LOCATION_AUDIT_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LOCAL_LOCATION_AUDIT_FILE, "utf-8"));
      if (Array.isArray(parsed)) list = parsed as LocalLocationAuditEntry[];
    }
    list.unshift({
      ...entry,
      id: `locaudit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      created_at: new Date().toISOString(),
    });
    fs.writeFileSync(LOCAL_LOCATION_AUDIT_FILE, JSON.stringify(list.slice(0, 500), null, 2), "utf-8");
  } catch (err) {
    console.error("Failed to persist local location audit:", err);
  }
}

function readBrandingFile(): Record<string, LocalBusinessBrandingRecord> {
  try {
    if (fs.existsSync(LOCAL_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LOCAL_FILE, "utf-8"));
      if (parsed && typeof parsed === "object") {
        return parsed as Record<string, LocalBusinessBrandingRecord>;
      }
    }
  } catch {
    // Fall back to empty map
  }
  return {};
}

function writeBrandingFile(data: Record<string, LocalBusinessBrandingRecord>) {
  try {
    if (!fs.existsSync(LOCAL_DIR)) fs.mkdirSync(LOCAL_DIR, { recursive: true });
    fs.writeFileSync(LOCAL_FILE, JSON.stringify(data, null, 2), "utf-8");
  } catch (err) {
    console.error("Failed to write local business branding:", err);
  }
}

export function getLocalBusinessBranding(businessId: string): LocalBusinessBrandingRecord | null {
  const all = readBrandingFile();
  const rec = all[businessId];
  if (!rec) return null;
  return {
    ...rec,
    brand_theme: rec.brand_theme ? sanitizeBrandTheme(rec.brand_theme) : undefined,
  };
}

export function saveLocalBusinessBranding(
  businessId: string,
  updates: Partial<LocalBusinessBrandingRecord>
): LocalBusinessBrandingRecord {
  const all = readBrandingFile();
  const current = all[businessId] || {};
  const definedUpdates: Partial<LocalBusinessBrandingRecord> = {};
  for (const [key, value] of Object.entries(updates) as [
    keyof LocalBusinessBrandingRecord,
    LocalBusinessBrandingRecord[keyof LocalBusinessBrandingRecord],
  ][]) {
    if (value !== undefined) {
      (definedUpdates as Record<string, unknown>)[key] = value;
    }
  }
  const next: LocalBusinessBrandingRecord = {
    ...current,
    ...definedUpdates,
    brand_theme: definedUpdates.brand_theme
      ? sanitizeBrandTheme(definedUpdates.brand_theme)
      : current.brand_theme,
  };
  all[businessId] = next;
  writeBrandingFile(all);
  return next;
}
