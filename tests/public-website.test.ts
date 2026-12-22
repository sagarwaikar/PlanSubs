import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

import {
  RESERVED_PUBLIC_USERNAMES,
  sanitizePublicWebsiteConfig,
  validatePublicUsername,
  validateSafeExternalUrl,
} from "@/lib/public-website";

let mockRole: "super_admin" | "business_admin" | null = "business_admin";
let mockPublicWebsiteEnabled = false;

const mockUpdateSettings = vi.fn(async (params: { businessId: string; updates: Record<string, unknown> }) => ({
  ok: true as const,
  settings: {
    business_id: params.businessId,
    business_name: "Demo Studio",
    logo_url: "",
    public_website_enabled: true,
    public_username: "demostudio",
    public_enquiry_slug: "demo-studio",
    public_url: "http://localhost:3000/demostudio",
    legacy_enquiry_url: "http://localhost:3000/e/demo-studio",
    public_website_published: Boolean(params.updates.public_website_published),
    public_page_mode: params.updates.public_page_mode || "enquiry_only",
    config: sanitizePublicWebsiteConfig(params.updates.config),
  },
}));

const mockGetSettings = vi.fn(async ({ businessId }: { businessId: string }) => ({
  business_id: businessId,
  business_name: "Demo Studio",
  logo_url: "",
  public_website_enabled: mockPublicWebsiteEnabled,
  public_username: "demostudio",
  public_enquiry_slug: "demo-studio",
  public_url: "http://localhost:3000/demostudio",
  legacy_enquiry_url: "http://localhost:3000/e/demo-studio",
  public_website_published: false,
  public_page_mode: "enquiry_only" as const,
  config: {},
}));

const mockCheckUsername = vi.fn(async ({ username }: { username: string }) => {
  const check = validatePublicUsername(username);
  if (!check.valid) return { valid: false, available: false, username: check.username, error: check.error };
  if (check.username === "taken-biz") {
    return {
      valid: true,
      available: false,
      username: check.username,
      ownerBusinessId: "biz-2",
      ownerBusinessName: "Taken Business",
      error: 'Username "taken-biz" is already assigned to Taken Business.',
    };
  }
  return { valid: true, available: true, username: check.username };
});

vi.mock("@/lib/supabase/auth", () => ({
  requireApiRole: vi.fn(async (required: "super_admin" | "business_admin") => {
    if (!mockRole) {
      return { context: null, response: new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }) };
    }
    if (mockRole !== required) {
      return { context: null, response: new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 }) };
    }
    return {
      context: {
        userId: "user-1",
        role: mockRole,
        businessId: mockRole === "business_admin" ? "biz-1" : null,
        business:
          mockRole === "business_admin"
            ? {
                id: "biz-1",
                name: "Demo Studio",
                public_website_enabled: mockPublicWebsiteEnabled,
                public_username: "demostudio",
              }
            : null,
      },
      response: null,
    };
  }),
}));

vi.mock("@/lib/public-website-server", () => ({
  getBusinessPublicWebsiteSettings: (...args: unknown[]) =>
    (mockGetSettings as (...a: unknown[]) => Promise<unknown>)(...args),
  updateBusinessPublicWebsiteSettings: (...args: unknown[]) =>
    (mockUpdateSettings as (...a: unknown[]) => Promise<unknown>)(...args),
  checkPublicUsernameAvailability: (...args: unknown[]) =>
    (mockCheckUsername as (...a: unknown[]) => Promise<unknown>)(...args),
}));

describe("Public Website & Super Admin-Controlled Username", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRole = "business_admin";
    mockPublicWebsiteEnabled = false;
  });

  it("validates public usernames and rejects @, spaces, and reserved system routes", () => {
    expect(validatePublicUsername("elitefitness")).toEqual({ valid: true, username: "elitefitness" });
    expect(validatePublicUsername("pune-library")).toEqual({ valid: true, username: "pune-library" });
    expect(validatePublicUsername("dancewithme")).toEqual({ valid: true, username: "dancewithme" });

    expect(validatePublicUsername("@elitefitness").valid).toBe(false);
    expect(validatePublicUsername("elite fitness").valid).toBe(false);
    expect(validatePublicUsername("ab").valid).toBe(false);

    for (const reserved of [
      "admin",
      "login",
      "logout",
      "dashboard",
      "settings",
      "api",
      "support",
      "register",
      "pricing",
      "docs",
      "assets",
      "business",
      "super-admin",
      "e",
      "a",
    ]) {
      expect(RESERVED_PUBLIC_USERNAMES.has(reserved)).toBe(true);
      expect(validatePublicUsername(reserved).valid).toBe(false);
    }
  });

  it("sanitizes external URLs against XSS/javascript protocols and strips invalid filenames", () => {
    expect(validateSafeExternalUrl("https://instagram.com/memsubs").valid).toBe(true);
    expect(validateSafeExternalUrl("javascript:alert(1)").valid).toBe(false);
    expect(validateSafeExternalUrl("data:text/html,<script>alert(1)</script>").valid).toBe(false);

    const cfg = sanitizePublicWebsiteConfig({
      tagline: "Welcome to our studio",
      about: "Line 1\r\nLine 2",
      cover_image_filename: "../secret.png",
      services: [{ id: "1", name: "Reading Room", description: "Quiet study space" }],
      gallery: [
        { id: "g1", filename: "../bad.jpg" },
        { id: "g2", filename: "550e8400-e29b-41d4-a716-446655440000.jpg", caption: "Main hall" },
      ],
      social_links: {
        instagram: "https://instagram.com/demo",
        website: "javascript:alert(1)",
      },
    });

    expect(cfg.cover_image_filename).toBeUndefined();
    expect(cfg.about).toBe("Line 1\nLine 2");
    expect(cfg.services).toHaveLength(1);
    expect(cfg.gallery).toHaveLength(1);
    expect(cfg.gallery?.[0].filename).toBe("550e8400-e29b-41d4-a716-446655440000.jpg");
    expect(cfg.social_links?.instagram).toBe("https://instagram.com/demo");
    expect(cfg.social_links?.website).toBeUndefined();
  });

  it("blocks Business Admin from accessing or overriding Public Website when disabled by Super Admin", async () => {
    const { GET, PATCH } = await import("@/app/api/business/public-website/route");
    mockPublicWebsiteEnabled = false;

    const getRes = await GET(new NextRequest("http://localhost:3000/api/business/public-website"));
    expect(getRes.status).toBe(403);

    const patchRes = await PATCH(
      new NextRequest("http://localhost:3000/api/business/public-website", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ public_website_published: true }),
      })
    );
    expect(patchRes.status).toBe(403);
  });

  it("blocks Business Admin from modifying public_username or public_website_enabled, while allowing draft saves", async () => {
    const { PATCH } = await import("@/app/api/business/public-website/route");
    mockPublicWebsiteEnabled = true;

    const usernameAttempt = await PATCH(
      new NextRequest("http://localhost:3000/api/business/public-website", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ public_username: "hacked-name" }),
      })
    );
    expect(usernameAttempt.status).toBe(403);

    const flagAttempt = await PATCH(
      new NextRequest("http://localhost:3000/api/business/public-website", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ public_website_enabled: true }),
      })
    );
    expect(flagAttempt.status).toBe(403);

    // Valid draft save (unpublished) without publishing
    const draftRes = await PATCH(
      new NextRequest("http://localhost:3000/api/business/public-website", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({
          public_website_published: false,
          config: { tagline: "Modern Study Hub" },
        }),
      })
    );
    expect(draftRes.status).toBe(200);
    const json = (await draftRes.json()) as { public_website_published: boolean };
    expect(json.public_website_published).toBe(false);
  });

  it("enforces Super Admin-only username availability check and reports duplicate owners", async () => {
    const { GET } = await import("@/app/api/admin/businesses/check-username/route");

    mockRole = "business_admin";
    const forbiddenRes = await GET(
      new NextRequest("http://localhost:3000/api/admin/businesses/check-username?username=elitefitness")
    );
    expect(forbiddenRes.status).toBe(403);

    mockRole = "super_admin";
    const takenRes = await GET(
      new NextRequest("http://localhost:3000/api/admin/businesses/check-username?username=taken-biz")
    );
    expect(takenRes.status).toBe(200);
    const takenJson = (await takenRes.json()) as { available: boolean; ownerBusinessName?: string };
    expect(takenJson.available).toBe(false);
    expect(takenJson.ownerBusinessName).toBe("Taken Business");

    const okRes = await GET(
      new NextRequest("http://localhost:3000/api/admin/businesses/check-username?username=pune-library")
    );
    expect(okRes.status).toBe(200);
    const okJson = (await okRes.json()) as { available: boolean; username: string };
    expect(okJson.available).toBe(true);
    expect(okJson.username).toBe("pune-library");
  });

  it("sanitizes business-specific enquiry form configs independently for Gym, Library, and Dance Class without duplicates or hardcoded options", () => {
    const gymCfg = sanitizePublicWebsiteConfig({
      enquiry_form: {
        heading: "Book a Free Trial",
        submit_label: "Request Callback",
        email_enabled: true,
        interested_in_enabled: true,
        interested_in_options: [
          "Monthly Gym Access",
          "Personal Training",
          "personal training", // duplicate ignored
          "   ", // empty ignored
        ],
        message_enabled: true,
      },
    });
    const libraryCfg = sanitizePublicWebsiteConfig({
      enquiry_form: {
        email_enabled: false,
        interested_in_enabled: true,
        interested_in_options: ["Reading Room", "Study Space"],
        message_enabled: false,
      },
    });
    const danceCfg = sanitizePublicWebsiteConfig({
      enquiry_form: {
        interested_in_enabled: false,
        interested_in_options: ["Kids Dance", "Weekend Batch"],
      },
    });

    expect(gymCfg.enquiry_form?.heading).toBe("Book a Free Trial");
    expect(gymCfg.enquiry_form?.submit_label).toBe("Request Callback");
    expect(gymCfg.enquiry_form?.email_enabled).toBe(true);
    expect(gymCfg.enquiry_form?.interested_in_options).toEqual([
      "Monthly Gym Access",
      "Personal Training",
    ]);

    expect(libraryCfg.enquiry_form?.email_enabled).toBe(false);
    expect(libraryCfg.enquiry_form?.message_enabled).toBe(false);
    expect(libraryCfg.enquiry_form?.interested_in_options).toEqual([
      "Reading Room",
      "Study Space",
    ]);

    expect(danceCfg.enquiry_form?.interested_in_enabled).toBe(false);
    expect(danceCfg.enquiry_form?.interested_in_options).toEqual([
      "Kids Dance",
      "Weekend Batch",
    ]);
  });
});
