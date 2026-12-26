import "server-only";

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface BusinessAttendanceFeatureState {
  attendanceEnabled: boolean;
  qrAttendanceEnabled: boolean;
  manualAttendanceEnabled: boolean;
  attendanceQrToken: string;
}

interface LocalBusinessFeaturesData {
  businesses: Record<string, BusinessAttendanceFeatureState>;
  // Legacy key support
  attendanceEnabled?: Record<string, boolean>;
}

const LOCAL_DIR = path.join(process.cwd(), ".memsubs-local-data");
const LOCAL_FILE = path.join(LOCAL_DIR, "business-features.json");

const DETERMINISTIC_SEED_TOKENS: Record<string, string> = {
  "biz-1": "qr_elitefit_9a4c7e2f81b6d03a5e",
  "biz-2": "qr_apexcoach_4d8b2f1c73e9a502c1",
  "biz-suspended": "qr_titansport_7f1e3a9c52b4d86e0a",
};

function generateOpaqueQrToken(): string {
  return `qr_${crypto.randomBytes(16).toString("hex")}`;
}

function readLocalFeatures(): LocalBusinessFeaturesData {
  try {
    if (fs.existsSync(LOCAL_FILE)) {
      const raw = fs.readFileSync(LOCAL_FILE, "utf-8");
      const parsed = JSON.parse(raw) as Partial<LocalBusinessFeaturesData>;
      const businesses: Record<string, BusinessAttendanceFeatureState> =
        parsed.businesses && typeof parsed.businesses === "object"
          ? { ...parsed.businesses }
          : {};

      // Migrate legacy attendanceEnabled map non-destructively
      if (parsed.attendanceEnabled && typeof parsed.attendanceEnabled === "object") {
        for (const [bizId, enabled] of Object.entries(parsed.attendanceEnabled)) {
          if (!businesses[bizId] && typeof enabled === "boolean") {
            businesses[bizId] = {
              attendanceEnabled: enabled,
              qrAttendanceEnabled: false,
              manualAttendanceEnabled: true,
              attendanceQrToken: DETERMINISTIC_SEED_TOKENS[bizId] || generateOpaqueQrToken(),
            };
          }
        }
      }
      return { businesses };
    }
  } catch {
    // Fall back cleanly
  }
  return { businesses: {} };
}

function writeLocalFeatures(data: LocalBusinessFeaturesData) {
  try {
    if (!fs.existsSync(LOCAL_DIR)) fs.mkdirSync(LOCAL_DIR, { recursive: true });
    fs.writeFileSync(LOCAL_FILE, JSON.stringify({ businesses: data.businesses }, null, 2), "utf-8");
  } catch (err) {
    console.error("Failed to persist local business features:", err);
  }
}

export function getLocalBusinessAttendanceFeatures(
  businessId: string,
  defaults?: Partial<BusinessAttendanceFeatureState>
): BusinessAttendanceFeatureState {
  const data = readLocalFeatures();
  const existing = data.businesses[businessId];
  if (existing) {
    return {
      attendanceEnabled: existing.attendanceEnabled !== false,
      qrAttendanceEnabled: Boolean(existing.qrAttendanceEnabled),
      manualAttendanceEnabled: existing.manualAttendanceEnabled !== false,
      attendanceQrToken:
        existing.attendanceQrToken ||
        DETERMINISTIC_SEED_TOKENS[businessId] ||
        generateOpaqueQrToken(),
    };
  }

  const initial: BusinessAttendanceFeatureState = {
    attendanceEnabled: defaults?.attendanceEnabled !== false,
    qrAttendanceEnabled: Boolean(defaults?.qrAttendanceEnabled ?? false),
    manualAttendanceEnabled: defaults?.manualAttendanceEnabled !== false,
    attendanceQrToken:
      defaults?.attendanceQrToken ||
      DETERMINISTIC_SEED_TOKENS[businessId] ||
      generateOpaqueQrToken(),
  };

  data.businesses[businessId] = initial;
  writeLocalFeatures(data);
  return initial;
}

export function updateLocalBusinessAttendanceFeatures(
  businessId: string,
  updates: Partial<BusinessAttendanceFeatureState> & { regenerateQrToken?: boolean }
): BusinessAttendanceFeatureState {
  const current = getLocalBusinessAttendanceFeatures(businessId);
  const next: BusinessAttendanceFeatureState = {
    attendanceEnabled:
      typeof updates.attendanceEnabled === "boolean"
        ? updates.attendanceEnabled
        : current.attendanceEnabled,
    qrAttendanceEnabled:
      typeof updates.qrAttendanceEnabled === "boolean"
        ? updates.qrAttendanceEnabled
        : current.qrAttendanceEnabled,
    manualAttendanceEnabled:
      typeof updates.manualAttendanceEnabled === "boolean"
        ? updates.manualAttendanceEnabled
        : current.manualAttendanceEnabled,
    attendanceQrToken: updates.regenerateQrToken
      ? generateOpaqueQrToken()
      : updates.attendanceQrToken || current.attendanceQrToken,
  };

  const data = readLocalFeatures();
  data.businesses[businessId] = next;
  writeLocalFeatures(data);
  return next;
}

export function findLocalBusinessIdByQrToken(token: string): string | null {
  const clean = token.trim();
  if (!clean) return null;

  // Ensure known seed tokens are checked
  for (const [bizId, seedTok] of Object.entries(DETERMINISTIC_SEED_TOKENS)) {
    const state = getLocalBusinessAttendanceFeatures(bizId);
    if (state.attendanceQrToken === clean) return bizId;
    if (seedTok === clean && state.attendanceQrToken === seedTok) return bizId;
  }

  const data = readLocalFeatures();
  for (const [bizId, cfg] of Object.entries(data.businesses)) {
    if (cfg.attendanceQrToken === clean) return bizId;
  }
  return null;
}

// Backwards-compatible helpers
export function getLocalAttendanceEnabled(businessId: string, defaultValue = true): boolean {
  return getLocalBusinessAttendanceFeatures(businessId, { attendanceEnabled: defaultValue })
    .attendanceEnabled;
}

export function setLocalAttendanceEnabled(businessId: string, enabled: boolean) {
  updateLocalBusinessAttendanceFeatures(businessId, { attendanceEnabled: enabled });
}
