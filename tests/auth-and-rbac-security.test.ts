import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

let cookieJar: Record<string, string | undefined> = {};

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) => {
      const value = cookieJar[name];
      return value !== undefined ? { name, value } : undefined;
    },
  })),
}));

import {
  AUTH_SESSION_COOKIE,
  DEMO_ACCOUNTS,
  DEV_AUTH_COOKIE,
  serializeSession,
} from "@/lib/dev-auth";
import { APP_SESSION_COOKIE } from "@/lib/mysql-auth-server";
import { proxy } from "@/proxy";

function sameOriginHeaders(extra?: Record<string, string>) {
  return {
    origin: "http://localhost:3000",
    host: "localhost:3000",
    "content-type": "application/json",
    ...(extra || {}),
  };
}

function makeSignedCookie(role: "super_admin" | "business_admin", ttlSeconds = 3600) {
  return serializeSession(
    role === "super_admin"
      ? {
          userId: "demo-admin",
          username: "admin",
          email: "admin@memsubs.plansubs.com",
          fullName: "Platform Super Admin",
          role: "super_admin",
          accountStatus: "active",
        }
      : {
          userId: "demo-elitefit",
          username: "elitefit",
          email: "owner@elitefit.test",
          fullName: "Elite Business Admin",
          role: "business_admin",
          businessId: "biz-1",
          accountStatus: "active",
          subscriptionEndDate: "2027-12-31",
        },
    ttlSeconds
  );
}

describe("Authentication, Session Expiry, Protected Routes & Super Admin RBAC", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    cookieJar = {};
    process.env = { ...originalEnv };
    (process.env as Record<string, string | undefined>).NODE_ENV = "development";
    process.env.MEMSUBS_SESSION_SECRET = "s".repeat(64);
    process.env.MEMSUBS_DEV_ADMIN_USERNAME = "testadmin";
    process.env.MEMSUBS_DEV_ADMIN_PASSWORD = "TestAdmin#Password2026";
    delete process.env.DATABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  });

  afterEach(() => {
    process.env = originalEnv;
    cookieJar = {};
  });

  describe("1. Login, Wrong Password & Logout", () => {
    it("rejects empty credentials with 400 and no session cookie", async () => {
      const { POST } = await import("@/app/api/auth/login/route");
      const req = new NextRequest("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: sameOriginHeaders(),
        body: JSON.stringify({ username: "", password: "" }),
      });
      const res = await POST(req);
      expect(res.status).toBe(400);
      expect(res.cookies.get(AUTH_SESSION_COOKIE)?.value ?? "").toBe("");
    });

    it("rejects wrong password with 401 and sets no session cookie", async () => {
      const { POST } = await import("@/app/api/auth/login/route");
      const req = new NextRequest("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: sameOriginHeaders(),
        body: JSON.stringify({
          username: "testadmin",
          password: "WrongPassword#999",
        }),
      });
      const res = await POST(req);
      expect(res.status).toBe(401);
      expect(res.cookies.get(AUTH_SESSION_COOKIE)?.value ?? "").toBe("");
    });

    it("logs in Super Admin with valid credentials and sets HttpOnly session cookie", async () => {
      const adminAccount = DEMO_ACCOUNTS.find((a) => a.role === "super_admin");
      expect(adminAccount).toBeDefined();
      const { POST } = await import("@/app/api/auth/login/route");
      const req = new NextRequest("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: sameOriginHeaders(),
        body: JSON.stringify({
          username: adminAccount!.username,
          password: "TestAdmin#Password2026",
          rememberMe: false,
        }),
      });
      const res = await POST(req);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.role).toBe("super_admin");
      const cookie = res.cookies.get(AUTH_SESSION_COOKIE);
      expect(cookie?.value).toBeTruthy();
      expect(cookie?.httpOnly).toBe(true);
    });

    it("logs in Business Admin with valid demo credentials", async () => {
      const bizAccount = DEMO_ACCOUNTS.find(
        (a) => a.role === "business_admin" && a.accountStatus === "active"
      );
      expect(bizAccount).toBeDefined();
      const { POST } = await import("@/app/api/auth/login/route");
      const req = new NextRequest("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: sameOriginHeaders(),
        body: JSON.stringify({
          username: bizAccount!.username,
          password: bizAccount!.passwords[0],
        }),
      });
      const res = await POST(req);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.role).toBe("business_admin");
      expect(res.cookies.get(AUTH_SESSION_COOKIE)?.httpOnly).toBe(true);
    });

    it("clears all auth cookies on POST /api/auth/logout", async () => {
      const { POST } = await import("@/app/api/auth/logout/route");
      const req = new NextRequest("http://localhost:3000/api/auth/logout", {
        method: "POST",
        headers: sameOriginHeaders(),
      });
      const res = await POST(req);
      expect(res.status).toBe(200);
      expect(res.cookies.get(AUTH_SESSION_COOKIE)?.maxAge).toBe(0);
      expect(res.cookies.get(APP_SESSION_COOKIE)?.maxAge).toBe(0);
      expect(res.cookies.get(DEV_AUTH_COOKIE)?.maxAge).toBe(0);
      expect(res.cookies.get("memsubs-remember")?.maxAge).toBe(0);
    });
  });

  describe("2. Protected Routes & Session Expiry via proxy()", () => {
    it("redirects unauthenticated requests on all protected routes to /login", async () => {
      const protectedPaths = [
        "/super-admin",
        "/super-admin/businesses",
        "/super-admin/payments",
        "/super-admin/renewals",
        "/super-admin/settings",
        "/business",
        "/business/members",
        "/business/leads",
        "/business/renewals-payments",
        "/business/settings",
        "/account-status",
      ];

      for (const path of protectedPaths) {
        const req = new NextRequest(`http://localhost:3000${path}`);
        const res = await proxy(req);
        expect(res.status).toBe(307);
        const location = res.headers.get("location") || "";
        expect(location).toContain("/login");
        expect(location).toContain(`next=${encodeURIComponent(path)}`);
      }
    });

    it("redirects expired and tampered session cookies to /login", async () => {
      const expiredToken = serializeSession({
        userId: "demo-elitefit",
        username: "elitefit",
        email: "owner@elitefit.test",
        fullName: "Elite Business Admin",
        role: "business_admin",
        businessId: "biz-1",
        iat: Math.floor(Date.now() / 1000) - 7200,
        exp: Math.floor(Date.now() / 1000) - 30,
      });

      const expiredReq = new NextRequest("http://localhost:3000/business", {
        headers: { cookie: `${AUTH_SESSION_COOKIE}=${expiredToken}` },
      });
      const expiredRes = await proxy(expiredReq);
      expect(expiredRes.status).toBe(307);
      expect(expiredRes.headers.get("location")).toContain("/login");

      // Tamper role from business_admin to super_admin without valid signature
      const validToken = makeSignedCookie("business_admin");
      const [, sig] = validToken.split(".");
      const forgedPayload = Buffer.from(
        JSON.stringify({
          userId: "demo-elitefit",
          role: "super_admin",
          exp: Math.floor(Date.now() / 1000) + 3600,
        })
      ).toString("base64url");

      const tamperedReq = new NextRequest("http://localhost:3000/super-admin", {
        headers: { cookie: `${AUTH_SESSION_COOKIE}=${forgedPayload}.${sig}` },
      });
      const tamperedRes = await proxy(tamperedReq);
      expect(tamperedRes.status).toBe(307);
      expect(tamperedRes.headers.get("location")).toContain("/login");
    });

    it("blocks Business Admin from every Super Admin page and redirects to /business", async () => {
      const bizCookie = makeSignedCookie("business_admin");
      const superAdminPages = [
        "/super-admin",
        "/super-admin/businesses",
        "/super-admin/businesses/new",
        "/super-admin/businesses/biz-1",
        "/super-admin/businesses/biz-1/edit",
        "/super-admin/payments",
        "/super-admin/renewals",
        "/super-admin/settings",
      ];

      for (const path of superAdminPages) {
        const req = new NextRequest(`http://localhost:3000${path}`, {
          headers: { cookie: `${AUTH_SESSION_COOKIE}=${bizCookie}` },
        });
        const res = await proxy(req);
        expect(res.status).toBe(307);
        expect(res.headers.get("location")).toBe("http://localhost:3000/business");
      }
    });

    it("redirects Super Admin away from /business to /super-admin", async () => {
      const adminCookie = makeSignedCookie("super_admin");
      const req = new NextRequest("http://localhost:3000/business", {
        headers: { cookie: `${AUTH_SESSION_COOKIE}=${adminCookie}` },
      });
      const res = await proxy(req);
      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toBe("http://localhost:3000/super-admin");
    });
  });

  describe("3. Every Super Admin API Route Rejects Unauthenticated (401) & Business Admin (403)", () => {
    type EndpointSpec = {
      name: string;
      invoke: () => Promise<Response>;
    };

    async function getAllSuperAdminEndpoints(): Promise<EndpointSpec[]> {
      const overview = await import("@/app/api/admin/overview/route");
      const businesses = await import("@/app/api/admin/businesses/route");
      const businessById = await import("@/app/api/admin/businesses/[id]/route");
      const archive = await import("@/app/api/admin/businesses/[id]/archive/route");
      const restore = await import("@/app/api/admin/businesses/[id]/restore/route");
      const resetPw = await import("@/app/api/admin/businesses/[id]/reset-password/route");
      const members = await import("@/app/api/admin/businesses/[id]/members/route");
      const payments = await import("@/app/api/admin/payments/route");
      const renewals = await import("@/app/api/admin/renewals/route");
      const saasPlans = await import("@/app/api/admin/saas-plans/route");
      const settings = await import("@/app/api/admin/settings/route");
      const exportsGen = await import("@/app/api/admin/exports/generate/route");
      const exportsHist = await import("@/app/api/admin/exports/history/route");

      const idCtx = { params: Promise.resolve({ id: "biz-1" }) };

      return [
        { name: "GET /api/admin/overview", invoke: () => overview.GET() },
        {
          name: "GET /api/admin/businesses",
          invoke: () => businesses.GET(),
        },
        {
          name: "POST /api/admin/businesses",
          invoke: () =>
            businesses.POST(
              new NextRequest("http://localhost:3000/api/admin/businesses", {
                method: "POST",
                headers: sameOriginHeaders(),
                body: JSON.stringify({ name: "Unauthorized Biz" }),
              })
            ),
        },
        {
          name: "GET /api/admin/businesses/[id]",
          invoke: () =>
            businessById.GET(
              new NextRequest("http://localhost:3000/api/admin/businesses/biz-1"),
              idCtx
            ),
        },
        {
          name: "PATCH /api/admin/businesses/[id]",
          invoke: () =>
            businessById.PATCH(
              new NextRequest("http://localhost:3000/api/admin/businesses/biz-1", {
                method: "PATCH",
                headers: sameOriginHeaders(),
                body: JSON.stringify({ name: "Hacked" }),
              }),
              idCtx
            ),
        },
        {
          name: "POST /api/admin/businesses/[id]/archive",
          invoke: () =>
            archive.POST(
              new NextRequest("http://localhost:3000/api/admin/businesses/biz-1/archive", {
                method: "POST",
                headers: sameOriginHeaders(),
                body: JSON.stringify({ reason: "test" }),
              }),
              idCtx
            ),
        },
        {
          name: "POST /api/admin/businesses/[id]/restore",
          invoke: () =>
            restore.POST(
              new NextRequest("http://localhost:3000/api/admin/businesses/biz-1/restore", {
                method: "POST",
                headers: sameOriginHeaders(),
                body: JSON.stringify({}),
              }),
              idCtx
            ),
        },
        {
          name: "POST /api/admin/businesses/[id]/reset-password",
          invoke: () =>
            resetPw.POST(
              new NextRequest("http://localhost:3000/api/admin/businesses/biz-1/reset-password", {
                method: "POST",
                headers: sameOriginHeaders(),
                body: JSON.stringify({ newPassword: "NewPassword#2026" }),
              }),
              idCtx
            ),
        },
        {
          name: "GET /api/admin/businesses/[id]/members",
          invoke: () =>
            members.GET(
              new NextRequest("http://localhost:3000/api/admin/businesses/biz-1/members"),
              idCtx
            ),
        },
        {
          name: "DELETE /api/admin/businesses/[id]/members",
          invoke: () =>
            members.DELETE(
              new NextRequest("http://localhost:3000/api/admin/businesses/biz-1/members", {
                method: "DELETE",
                headers: sameOriginHeaders(),
                body: JSON.stringify({ memberIds: ["m-1"] }),
              }),
              idCtx
            ),
        },
        {
          name: "GET /api/admin/payments",
          invoke: () => payments.GET(new NextRequest("http://localhost:3000/api/admin/payments")),
        },
        {
          name: "POST /api/admin/payments",
          invoke: () =>
            payments.POST(
              new NextRequest("http://localhost:3000/api/admin/payments", {
                method: "POST",
                headers: sameOriginHeaders(),
                body: JSON.stringify({ businessId: "biz-1", amount: 1000 }),
              })
            ),
        },
        {
          name: "PATCH /api/admin/payments",
          invoke: () =>
            payments.PATCH(
              new NextRequest("http://localhost:3000/api/admin/payments", {
                method: "PATCH",
                headers: sameOriginHeaders(),
                body: JSON.stringify({ paymentId: "p-1", status: "completed" }),
              })
            ),
        },
        {
          name: "GET /api/admin/renewals",
          invoke: () => renewals.GET(new NextRequest("http://localhost:3000/api/admin/renewals")),
        },
        {
          name: "POST /api/admin/renewals",
          invoke: () =>
            renewals.POST(
              new NextRequest("http://localhost:3000/api/admin/renewals", {
                method: "POST",
                headers: sameOriginHeaders(),
                body: JSON.stringify({ businessId: "biz-1" }),
              })
            ),
        },
        { name: "GET /api/admin/saas-plans", invoke: () => saasPlans.GET() },
        {
          name: "POST /api/admin/saas-plans",
          invoke: () =>
            saasPlans.POST(
              new NextRequest("http://localhost:3000/api/admin/saas-plans", {
                method: "POST",
                headers: sameOriginHeaders(),
                body: JSON.stringify({ name: "Rogue Plan", price: 0 }),
              })
            ),
        },
        {
          name: "PATCH /api/admin/saas-plans",
          invoke: () =>
            saasPlans.PATCH(
              new NextRequest("http://localhost:3000/api/admin/saas-plans", {
                method: "PATCH",
                headers: sameOriginHeaders(),
                body: JSON.stringify({ id: "plan-1", name: "Rogue Plan", price: 0 }),
              })
            ),
        },
        { name: "GET /api/admin/settings", invoke: () => settings.GET() },
        {
          name: "PATCH /api/admin/settings",
          invoke: () =>
            settings.PATCH(
              new NextRequest("http://localhost:3000/api/admin/settings", {
                method: "PATCH",
                headers: sameOriginHeaders(),
                body: JSON.stringify({ platform_name: "Hijacked" }),
              })
            ),
        },
        {
          name: "POST /api/admin/exports/generate",
          invoke: () =>
            exportsGen.POST(
              new NextRequest("http://localhost:3000/api/admin/exports/generate", {
                method: "POST",
                headers: sameOriginHeaders(),
                body: JSON.stringify({ module: "businesses", format: "csv" }),
              })
            ),
        },
        {
          name: "GET /api/admin/exports/history",
          invoke: () => exportsHist.GET(),
        },
      ];
    }

    it("returns 401 Unauthorized on all 22 Super Admin API handlers when unauthenticated", async () => {
      cookieJar = {};
      const endpoints = await getAllSuperAdminEndpoints();
      expect(endpoints).toHaveLength(22);

      for (const ep of endpoints) {
        const res = await ep.invoke();
        expect(res.status, `${ep.name} should return 401 when unauthenticated`).toBe(401);
      }
    }, 15_000);

    it("returns 403 Forbidden on all 22 Super Admin API handlers when signed in as Business Admin", async () => {
      cookieJar = { [AUTH_SESSION_COOKIE]: makeSignedCookie("business_admin") };
      const endpoints = await getAllSuperAdminEndpoints();
      expect(endpoints).toHaveLength(22);

      for (const ep of endpoints) {
        const res = await ep.invoke();
        expect(res.status, `${ep.name} should return 403 for business_admin`).toBe(403);
      }
    });
  });
});
