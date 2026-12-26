import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ get: () => undefined })),
}));

const LOCAL_DIR = path.join(process.cwd(), ".memsubs-local-data");
const FILES_TO_BACKUP = ["admin-store.json", "local-member-registry.json", "business-branding.json"];
const backups = new Map<string, string | null>();

function snapshotLocalFiles() {
  for (const name of FILES_TO_BACKUP) {
    const file = path.join(LOCAL_DIR, name);
    backups.set(name, fs.existsSync(file) ? fs.readFileSync(file, "utf-8") : null);
  }
}

function restoreLocalFiles() {
  for (const [name, content] of backups.entries()) {
    const file = path.join(LOCAL_DIR, name);
    if (content === null) {
      if (fs.existsSync(file)) fs.unlinkSync(file);
    } else {
      if (!fs.existsSync(LOCAL_DIR)) fs.mkdirSync(LOCAL_DIR, { recursive: true });
      fs.writeFileSync(file, content, "utf-8");
    }
  }
}

describe("Phase A API Security & Restore Capacity Hardening", () => {
  beforeEach(() => {
    vi.resetModules();
    snapshotLocalFiles();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    restoreLocalFiles();
  });

  it("blocks restoring an archived member when business is at 100% capacity and allows when under capacity", async () => {
    const { createAdminBusiness } = await import("@/lib/admin-server");
    const { registerLocalMember, setLocalMemberLifecycle, countLocalBusinessMembers } = await import(
      "@/lib/member-capacity-server"
    );

    const created = await createAdminBusiness({
      name: "Restore Guard Gym",
      ownerName: "Owner",
      category: "gym",
      phone: "9876500111",
      plan: "Starter",
      memberLimitOverride: 1,
      subscriptionStartDate: "2026-12-01",
      subscriptionEndDate: "2027-12-01",
      accountStatus: "active",
      password: "Password123!",
      actorName: "Super Admin",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const bizId = created.business.id;

    registerLocalMember(bizId, "mem-a");
    registerLocalMember(bizId, "mem-b");
    setLocalMemberLifecycle(bizId, "mem-b", "archived");
    expect(countLocalBusinessMembers(bizId)).toBe(1);

    vi.doMock("@/lib/supabase/auth", () => ({
      requireApiRole: vi.fn(async () => ({
        context: {
          userId: "u-1",
          email: "owner@gym.test",
          fullName: "Owner",
          role: "business_admin",
          businessId: bizId,
          businessName: "Restore Guard Gym",
          accountStatus: "active",
          accountLifecycleStatus: "active",
          subscriptionStatus: "active",
          subscriptionStartDate: "2026-12-01",
          subscriptionEndDate: "2027-12-01",
          business: {
            id: bizId,
            name: "Restore Guard Gym",
            current_plan_name: "Starter",
            member_limit_override: 1,
          },
        },
        response: null,
      })),
    }));

    const { POST: restorePost } = await import("@/app/api/business/members/[id]/restore/route");
    const reqBlocked = new NextRequest(`http://localhost:3000/api/business/members/mem-b/restore`, {
      method: "POST",
      headers: { host: "localhost:3000", origin: "http://localhost:3000" },
    });
    const resBlocked = await restorePost(reqBlocked, {
      params: Promise.resolve({ id: "mem-b" }),
    } as never);
    expect(resBlocked.status).toBe(403);
    const bodyBlocked = await resBlocked.json();
    expect(bodyBlocked.code).toBe("MEMBER_CAPACITY_REACHED");
    expect(countLocalBusinessMembers(bizId)).toBe(1);

    // Archive mem-a with an empty POST body (verifies empty-body tolerance on archive route)
    const { POST: archivePost } = await import("@/app/api/business/members/[id]/archive/route");
    const reqArchive = new NextRequest(`http://localhost:3000/api/business/members/mem-a/archive`, {
      method: "POST",
      headers: { host: "localhost:3000", origin: "http://localhost:3000" },
    });
    const resArchive = await archivePost(reqArchive, {
      params: Promise.resolve({ id: "mem-a" }),
    } as never);
    expect(resArchive.status).toBe(200);
    expect(countLocalBusinessMembers(bizId)).toBe(0);

    // Now restoring mem-b should succeed because 1 slot is free
    const reqAllowed = new NextRequest(`http://localhost:3000/api/business/members/mem-b/restore`, {
      method: "POST",
      headers: { host: "localhost:3000", origin: "http://localhost:3000" },
    });
    const resAllowed = await restorePost(reqAllowed, {
      params: Promise.resolve({ id: "mem-b" }),
    } as never);
    expect(resAllowed.status).toBe(200);
    expect(countLocalBusinessMembers(bizId)).toBe(1);
  });

  it("enforces same-origin CSRF checks and private no-store headers on profile & enquiry endpoints", async () => {
    vi.doMock("@/lib/supabase/auth", () => ({
      requireApiRole: vi.fn(async () => ({
        context: {
          userId: "u-1",
          email: "owner@gym.test",
          fullName: "Owner",
          role: "business_admin",
          businessId: "biz-1",
          businessName: "Studio",
          accountStatus: "active",
          accountLifecycleStatus: "active",
          subscriptionStatus: "active",
          subscriptionStartDate: "2026-01-01",
          subscriptionEndDate: "2027-12-31",
          business: {
            id: "biz-1",
            name: "Studio",
            category: "gym",
            phone: "9999999999",
            upi_id: "gym@upi",
            upi_name: "Studio",
            currency: "INR",
            leads_management_enabled: true,
            created_at: "2026-01-01T00:00:00Z",
          },
        },
        response: null,
      })),
    }));

    const { GET: profileGet, PATCH: profilePatch } = await import(
      "@/app/api/business/profile/route"
    );
    const { PATCH: enquiryPatch } = await import("@/app/api/business/public-enquiry/route");

    const getRes = await profileGet();
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get("Cache-Control")).toBe("private, no-store, max-age=0");

    const crossOriginProfile = new NextRequest("http://localhost:3000/api/business/profile", {
      method: "PATCH",
      headers: {
        host: "localhost:3000",
        origin: "https://evil.example",
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "Hacked" }),
    });
    const profileCsrfRes = await profilePatch(crossOriginProfile);
    expect(profileCsrfRes.status).toBe(403);

    const crossOriginEnquiry = new NextRequest("http://localhost:3000/api/business/public-enquiry", {
      method: "PATCH",
      headers: {
        host: "localhost:3000",
        origin: "https://evil.example",
        "content-type": "application/json",
      },
      body: JSON.stringify({ public_enquiry_enabled: false }),
    });
    const enquiryCsrfRes = await enquiryPatch(crossOriginEnquiry);
    expect(enquiryCsrfRes.status).toBe(403);
  });
});
