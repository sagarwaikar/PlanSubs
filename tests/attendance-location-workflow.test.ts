import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ get: () => undefined })),
}));

import nextConfig from "../next.config";
import {
  appendLocalLocationAudit,
  getLocalBusinessBranding,
  saveLocalBusinessBranding,
} from "@/lib/business-branding-server";
import { updateLocalBusinessAttendanceFeatures } from "@/lib/business-features-server";
import { submitQrAttendanceCheckIn } from "@/lib/attendance-server";

const LOCAL_DIR = path.join(process.cwd(), ".memsubs-local-data");
const FILES_TO_BACKUP = [
  "business-branding.json",
  "business-features.json",
  "attendance.json",
  "location-audit.json",
];

describe("Workstream B — Attendance Location Configuration & Strict GPS Check-In", () => {
  const backups = new Map<string, string | null>();
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    (process.env as Record<string, string | undefined>).NODE_ENV = "development";

    for (const f of FILES_TO_BACKUP) {
      const full = path.join(LOCAL_DIR, f);
      backups.set(f, fs.existsSync(full) ? fs.readFileSync(full, "utf-8") : null);
    }
    const attFile = path.join(LOCAL_DIR, "attendance.json");
    if (fs.existsSync(attFile)) {
      fs.unlinkSync(attFile);
    }
  });

  afterEach(() => {
    for (const f of FILES_TO_BACKUP) {
      const full = path.join(LOCAL_DIR, f);
      const prev = backups.get(f);
      if (prev === null || prev === undefined) {
        if (fs.existsSync(full)) fs.unlinkSync(full);
      } else {
        fs.mkdirSync(LOCAL_DIR, { recursive: true });
        fs.writeFileSync(full, prev, "utf-8");
      }
    }
    process.env = originalEnv;
  });

  it("permits same-origin geolocation in Permissions-Policy header", async () => {
    const headerRules = await nextConfig.headers?.();
    const globalRule = headerRules?.find((r) => r.source === "/(.*)");
    const permPolicy = globalRule?.headers.find((h) => h.key === "Permissions-Policy");
    expect(permPolicy?.value).toContain("geolocation=(self)");
  });

  it("persists saved business location coordinates across reads and records location audit", () => {
    saveLocalBusinessBranding("biz-1", {
      attendance_latitude: 12.971599,
      attendance_longitude: 77.594563,
      attendance_location_accuracy_m: 12,
      attendance_location_address: "MG Road, Bengaluru",
      attendance_location_updated_at: "2026-12-11T12:00:00.000Z",
    });

    appendLocalLocationAudit({
      business_id: "biz-1",
      actor_name: "Rohit Verma",
      previous_latitude: null,
      previous_longitude: null,
      new_latitude: 12.971599,
      new_longitude: 77.594563,
    });

    const loaded = getLocalBusinessBranding("biz-1");
    expect(loaded?.attendance_latitude).toBe(12.971599);
    expect(loaded?.attendance_longitude).toBe(77.594563);
    expect(loaded?.attendance_location_accuracy_m).toBe(12);
    expect(loaded?.attendance_location_address).toBe("MG Road, Bengaluru");
  });

  it("preserves saved attendance GPS coordinates when unrelated profile fields are updated and vice versa", () => {
    saveLocalBusinessBranding("biz-1", {
      address: "2nd Floor, Karve Nagar Main Road, Pune 411052",
      attendance_latitude: 18.4896,
      attendance_longitude: 73.8165,
      attendance_location_accuracy_m: 10,
      attendance_location_address: "Karve Nagar, Pune",
    });

    // Simulate PATCH /api/business/profile updating only address (passing undefined for omitted location keys)
    saveLocalBusinessBranding("biz-1", {
      address: "3rd Floor, Karve Nagar Main Road, Pune 411052",
      attendance_latitude: undefined,
      attendance_longitude: undefined,
      attendance_location_accuracy_m: undefined,
      attendance_location_address: undefined,
    });

    const afterProfileSave = getLocalBusinessBranding("biz-1");
    expect(afterProfileSave?.address).toBe("3rd Floor, Karve Nagar Main Road, Pune 411052");
    expect(afterProfileSave?.attendance_latitude).toBe(18.4896);
    expect(afterProfileSave?.attendance_longitude).toBe(73.8165);
    expect(afterProfileSave?.attendance_location_address).toBe("Karve Nagar, Pune");

    // Simulate PATCH /api/business/profile updating only location (passing undefined for omitted address)
    saveLocalBusinessBranding("biz-1", {
      address: undefined,
      attendance_latitude: 18.4899,
      attendance_longitude: 73.8169,
    });

    const afterLocationSave = getLocalBusinessBranding("biz-1");
    expect(afterLocationSave?.address).toBe("3rd Floor, Karve Nagar Main Road, Pune 411052");
    expect(afterLocationSave?.attendance_latitude).toBe(18.4899);
    expect(afterLocationSave?.attendance_longitude).toBe(73.8169);
  });

  it("enforces GPS configuration, 100m accuracy, 100m radius, PIN, tenant isolation, and duplicate protection on QR check-in", async () => {
    const features = updateLocalBusinessAttendanceFeatures("biz-1", {
      attendanceEnabled: true,
      qrAttendanceEnabled: true,
    });
    const qrToken = features.attendanceQrToken;

    // Missing business location blocks check-in
    saveLocalBusinessBranding("biz-1", {
      attendance_latitude: null,
      attendance_longitude: null,
    });
    const noLocation = await submitQrAttendanceCheckIn({
      qrToken,
      phone: "9876500001",
      pin: "0001",
      ipAddress: "127.0.0.10",
      latitude: 12.9716,
      longitude: 77.5946,
      accuracy: 10,
    });
    expect(noLocation.ok).toBe(false);
    if (!noLocation.ok) {
      expect(noLocation.error).toContain("Business location has not been configured");
    }

    // Configure business location
    saveLocalBusinessBranding("biz-1", {
      attendance_latitude: 12.9716,
      attendance_longitude: 77.5946,
      attendance_location_updated_at: new Date().toISOString(),
    });

    // Reject invalid QR
    const badQr = await submitQrAttendanceCheckIn({
      qrToken: "qr_invalid_token_123456",
      phone: "9876500001",
      pin: "0001",
      ipAddress: "127.0.0.11",
      latitude: 12.9716,
      longitude: 77.5946,
      accuracy: 10,
    });
    expect(badQr.ok).toBe(false);
    if (!badQr.ok) expect(badQr.statusCode).toBe(404);

    // Reject accuracy > 100 m
    const poorAccuracy = await submitQrAttendanceCheckIn({
      qrToken,
      phone: "9876500001",
      pin: "0001",
      ipAddress: "127.0.0.12",
      latitude: 12.9716,
      longitude: 77.5946,
      accuracy: 150,
    });
    expect(poorAccuracy.ok).toBe(false);
    if (!poorAccuracy.ok) expect(poorAccuracy.error).toContain("accuracy is insufficient");

    // Reject member outside 100 m
    const outsideRadius = await submitQrAttendanceCheckIn({
      qrToken,
      phone: "9876500001",
      pin: "0001",
      ipAddress: "127.0.0.13",
      latitude: 12.975,
      longitude: 77.5946,
      accuracy: 10,
    });
    expect(outsideRadius.ok).toBe(false);
    if (!outsideRadius.ok) expect(outsideRadius.error).toContain("outside the business attendance area");

    // Reject incorrect PIN
    const wrongPin = await submitQrAttendanceCheckIn({
      qrToken,
      phone: "9876500001",
      pin: "9999",
      ipAddress: "127.0.0.14",
      latitude: 12.9716,
      longitude: 77.5946,
      accuracy: 10,
    });
    expect(wrongPin.ok).toBe(false);
    if (!wrongPin.ok) expect(wrongPin.statusCode).toBe(401);

    // Reject wrong business member (biz-2 member attempting biz-1 QR)
    const wrongBiz = await submitQrAttendanceCheckIn({
      qrToken,
      phone: "9823000011",
      pin: "0011",
      ipAddress: "127.0.0.15",
      latitude: 12.9716,
      longitude: 77.5946,
      accuracy: 10,
    });
    expect(wrongBiz.ok).toBe(false);
    if (!wrongBiz.ok) expect(wrongBiz.statusCode).toBe(401);

    // Succeed inside 100 m with <= 100 m indoor accuracy and valid PIN
    const success = await submitQrAttendanceCheckIn({
      qrToken,
      phone: "9876500001",
      pin: "0001",
      ipAddress: "127.0.0.16",
      latitude: 12.9717,
      longitude: 77.5947,
      accuracy: 65,
    });
    expect(success.ok).toBe(true);

    // Prevent duplicate attendance same day
    const duplicate = await submitQrAttendanceCheckIn({
      qrToken,
      phone: "9876500001",
      pin: "0001",
      ipAddress: "127.0.0.17",
      latitude: 12.9716,
      longitude: 77.5946,
      accuracy: 10,
    });
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) {
      expect(duplicate.statusCode).toBe(409);
      expect(duplicate.alreadyCheckedIn).toBe(true);
    }
  });
});
