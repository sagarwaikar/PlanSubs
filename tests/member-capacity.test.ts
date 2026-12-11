import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ get: () => undefined })),
}));

import {
  buildMemberCapacitySummary,
  checkCanAddMembers,
  countBusinessMembersFromList,
  resolveEffectiveMemberLimit,
} from "@/lib/member-capacity";
import {
  countLocalBusinessMembers,
  getBusinessesCapacityMap,
  getSingleBusinessCapacitySummary,
  registerLocalMember,
  setLocalMemberLifecycle,
  withBusinessCapacityLock,
} from "@/lib/member-capacity-server";
import {
  createAdminBusiness,
  listAdminBusinesses,
  saveAdminSaasPlan,
  updateAdminBusiness,
} from "@/lib/admin-server";
import type { Member } from "@/types";

const LOCAL_DIR = path.join(process.cwd(), ".waikora-local-data");
const FILES_TO_BACKUP = [
  "admin-store.json",
  "local-member-registry.json",
  "business-features.json",
];

describe("Workstream A — Central Member Count & Capacity Tracking", () => {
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

  it("1-5. counts zero, active, mixed statuses, excludes archived, and includes restored members without duplicates", () => {
    const emptyList: Array<Pick<Member, "id" | "business_id" | "lifecycle_status">> = [];
    expect(countBusinessMembersFromList(emptyList, "biz-x")).toBe(0);

    const mixed: Array<Pick<Member, "id" | "business_id" | "lifecycle_status" | "status">> = [
      { id: "m1", business_id: "biz-x", lifecycle_status: "active", status: "active" },
      { id: "m2", business_id: "biz-x", lifecycle_status: "active", status: "upcoming" },
      { id: "m3", business_id: "biz-x", lifecycle_status: "active", status: "expired" },
      { id: "m4", business_id: "biz-x", lifecycle_status: "active", status: "inactive" },
      { id: "m5", business_id: "biz-x", lifecycle_status: "active", status: "paused" },
      { id: "m6", business_id: "biz-x", lifecycle_status: "archived", status: "active" },
      { id: "m1", business_id: "biz-x", lifecycle_status: "active", status: "active" }, // duplicate ID ignored
      { id: "m7", business_id: "biz-other", lifecycle_status: "active", status: "active" }, // other business excluded
    ];
    expect(countBusinessMembersFromList(mixed, "biz-x")).toBe(5);
    expect(countBusinessMembersFromList(mixed, "biz-other")).toBe(1);

    // Server local registry: archive & restore update count accurately
    const bizId = "biz-test-lifecycle";
    registerLocalMember(bizId, "mem-a");
    registerLocalMember(bizId, "mem-b");
    expect(countLocalBusinessMembers(bizId)).toBe(2);

    setLocalMemberLifecycle(bizId, "mem-a", "archived");
    expect(countLocalBusinessMembers(bizId)).toBe(1);

    setLocalMemberLifecycle(bizId, "mem-a", "active");
    expect(countLocalBusinessMembers(bizId)).toBe(2);
  });

  it("6-9. isolates counts across businesses and applies override -> package -> unlimited precedence", async () => {
    // Package with Unlimited capacity
    const planRes = await saveAdminSaasPlan({
      name: "Enterprise Unlimited",
      price: 4999,
      billing_cycle: "monthly",
      max_members: null,
      features: ["Unlimited Members"],
      actorName: "Super Admin",
    });
    expect(planRes.ok).toBe(true);

    // Precedence check
    expect(resolveEffectiveMemberLimit({ overrideLimit: 250, planMaxMembers: 100 })).toEqual({
      memberLimit: 250,
      isUnlimited: false,
      limitSource: "override",
      planLimit: 100,
      overrideLimit: 250,
    });
    expect(resolveEffectiveMemberLimit({ overrideLimit: null, planMaxMembers: 100 })).toEqual({
      memberLimit: 100,
      isUnlimited: false,
      limitSource: "plan",
      planLimit: 100,
      overrideLimit: null,
    });
    expect(resolveEffectiveMemberLimit({ overrideLimit: null, planMaxMembers: null })).toEqual({
      memberLimit: null,
      isUnlimited: true,
      limitSource: "unlimited",
      planLimit: null,
      overrideLimit: null,
    });

    const summaryUnlimited = buildMemberCapacitySummary({
      memberCount: 350,
      planMaxMembers: null,
    });
    expect(summaryUnlimited.is_unlimited).toBe(true);
    expect(summaryUnlimited.status).toBe("unlimited");
    expect(summaryUnlimited.can_add_members).toBe(true);
  });

  it("10-13. enforces 80% warning, 90% upgrade reminder, and 100% creation blocking", () => {
    const at80 = buildMemberCapacitySummary({ memberCount: 80, planMaxMembers: 100 });
    expect(at80.status).toBe("warning_80");
    expect(at80.usage_percent).toBe(80);
    expect(at80.remaining).toBe(20);
    expect(at80.can_add_members).toBe(true);

    const at90 = buildMemberCapacitySummary({ memberCount: 90, planMaxMembers: 100 });
    expect(at90.status).toBe("upgrade_90");
    expect(at90.can_add_members).toBe(true);

    const at725 = buildMemberCapacitySummary({ memberCount: 145, planMaxMembers: 200 });
    expect(at725.usage_percent).toBe(72.5);
    expect(at725.remaining).toBe(55);
    expect(at725.status).toBe("ok");

    const at100 = buildMemberCapacitySummary({ memberCount: 100, planMaxMembers: 100 });
    expect(at100.status).toBe("limit_reached");
    expect(at100.can_add_members).toBe(false);
    expect(checkCanAddMembers(at100, 1).allowed).toBe(false);

    const above100 = buildMemberCapacitySummary({ memberCount: 105, planMaxMembers: 100 });
    expect(above100.status).toBe("exceeded");
    expect(above100.can_add_members).toBe(false);
    expect(checkCanAddMembers(above100, 1).allowed).toBe(false);
  });

  it("14-16. prevents simultaneous creation race, leaves count unchanged on failure, and matches Super Admin & Business Admin counts", async () => {
    const createdBiz = await createAdminBusiness({
      name: "Capacity Test Studio",
      ownerName: "Test Owner",
      category: "gym",
      phone: "9876512345",
      plan: "Starter",
      memberLimitOverride: 2,
      subscriptionStartDate: "2026-12-01",
      subscriptionEndDate: "2027-12-01",
      accountStatus: "active",
      password: "Password123!",
      actorName: "Super Admin",
    });
    expect(createdBiz.ok).toBe(true);
    if (!createdBiz.ok) return;
    const bizId = createdBiz.business.id;

    // Simulate 5 simultaneous member creation requests racing for 2 slots
    const attempts = await Promise.all(
      [1, 2, 3, 4, 5].map((i) =>
        withBusinessCapacityLock(bizId, async () => {
          const cap = await getSingleBusinessCapacitySummary(bizId);
          const check = checkCanAddMembers(cap, 1);
          if (!check.allowed) return false;
          registerLocalMember(bizId, `race-mem-${i}`);
          return true;
        })
      )
    );

    const succeeded = attempts.filter(Boolean).length;
    expect(succeeded).toBe(2);
    expect(countLocalBusinessMembers(bizId)).toBe(2);

    // Failed attempt does not change count
    const capAtLimit = await getSingleBusinessCapacitySummary(bizId);
    expect(checkCanAddMembers(capAtLimit, 1).allowed).toBe(false);
    expect(countLocalBusinessMembers(bizId)).toBe(2);

    // Super Admin listing & Business Admin central summary agree 100%
    const adminList = await listAdminBusinesses();
    const adminRow = adminList.find((b) => b.id === bizId);
    expect(adminRow?.member_count).toBe(capAtLimit.member_count);
    expect(adminRow?.member_limit).toBe(capAtLimit.member_limit);
    expect(adminRow?.member_capacity?.status).toBe("limit_reached");

    // Updating override expands capacity dynamically without touching member count
    await updateAdminBusiness({
      businessId: bizId,
      actorName: "Super Admin",
      updates: { memberLimitOverride: 10 },
    });
    const updatedMap = await getBusinessesCapacityMap([
      { id: bizId, subscription_plan: "Starter", member_limit_override: 10 },
    ]);
    expect(updatedMap.get(bizId)?.member_count).toBe(2);
    expect(updatedMap.get(bizId)?.member_limit).toBe(10);
    expect(updatedMap.get(bizId)?.remaining).toBe(8);
  });
});
