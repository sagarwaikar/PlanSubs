import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ get: () => undefined })),
}));

import {
  deserializeSession,
  isDevAdminCredentials,
  isDevAuthEnabled,
  serializeSession,
} from "@/lib/dev-auth";

describe("Signed Session Security (HMAC-SHA256, Expiration & Production Fail-Closed)", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    (process.env as Record<string, string | undefined>).NODE_ENV = "development";
    process.env.MEMSUBS_SESSION_SECRET = "a".repeat(64);
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("serializes and verifies valid non-expired session tokens", () => {
    const token = serializeSession(
      {
        userId: "user-1",
        username: "W8600872507",
        email: "owner@example.com",
        fullName: "Gym Owner",
        role: "business_admin",
        businessId: "biz-1",
      },
      3600
    );
    const parsed = deserializeSession(token);
    expect(parsed).not.toBeNull();
    expect(parsed?.role).toBe("business_admin");
    expect(parsed?.businessId).toBe("biz-1");
    expect(typeof parsed?.exp).toBe("number");
    expect(typeof parsed?.iat).toBe("number");
  });

  it("rejects tampered payloads and forged signatures", () => {
    const token = serializeSession(
      {
        userId: "user-1",
        username: "W8600872507",
        email: "owner@example.com",
        fullName: "Gym Owner",
        role: "business_admin",
        businessId: "biz-1",
      },
      3600
    );
    const [, sig] = token.split(".");
    const forgedPayload = Buffer.from(
      JSON.stringify({
        userId: "user-1",
        role: "super_admin",
        exp: Math.floor(Date.now() / 1000) + 3600,
      })
    ).toString("base64url");
    expect(deserializeSession(`${forgedPayload}.${sig}`)).toBeNull();
    expect(deserializeSession("unsigned-cookie-value")).toBeNull();
  });

  it("rejects expired tokens even with a valid signature", () => {
    const expiredToken = serializeSession({
      userId: "user-1",
      username: "W8600872507",
      email: "owner@example.com",
      fullName: "Gym Owner",
      role: "business_admin",
      businessId: "biz-1",
      iat: Math.floor(Date.now() / 1000) - 7200,
      exp: Math.floor(Date.now() / 1000) - 60,
    });
    expect(deserializeSession(expiredToken)).toBeNull();
  });

  it("fails closed in production if MEMSUBS_SESSION_SECRET is missing (never uses SUPABASE_SERVICE_ROLE_KEY)", () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    delete process.env.MEMSUBS_SESSION_SECRET;
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-secret-value-should-never-sign";

    expect(() =>
      serializeSession({
        userId: "user-1",
        username: "admin",
        email: "admin@memsubs.plansubs.com",
        fullName: "Admin",
        role: "super_admin",
      })
    ).toThrow(/MEMSUBS_SESSION_SECRET/);
  });

  it("disables dev/demo auth in production when Supabase is configured even if flag is set", () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://demo.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
    process.env.MEMSUBS_ENABLE_DEMO_AUTH = "true";

    expect(isDevAuthEnabled()).toBe(false);
  });

  it("rejects hardcoded weak admin123 password when MEMSUBS_DEV_ADMIN_PASSWORD is set", () => {
    process.env.MEMSUBS_DEV_ADMIN_USERNAME = "admin";
    process.env.MEMSUBS_DEV_ADMIN_PASSWORD = "SuperStrongLocalPassword!99";

    expect(isDevAdminCredentials("admin", "admin123")).toBe(false);
    expect(isDevAdminCredentials("admin", "admin")).toBe(false);
    expect(isDevAdminCredentials("admin", "SuperStrongLocalPassword!99")).toBe(true);
  });
});
