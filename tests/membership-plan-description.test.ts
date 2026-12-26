import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

interface MockPlanRow {
  id: string;
  businessId: string;
  name: string;
  durationDays: number;
  price: number;
  gracePeriodDays: number;
  description: string | null;
  isActive: boolean;
  createdAt: Date;
}

const mockPlans = new Map<string, MockPlanRow>();

const mockPrisma = {
  membershipPlan: {
    findFirst: vi.fn(async ({ where }: { where: { id: string; businessId: string } }) => {
      const row = mockPlans.get(where.id);
      if (!row || row.businessId !== where.businessId) return null;
      return { ...row };
    }),
    create: vi.fn(async ({ data }: { data: Omit<MockPlanRow, "createdAt"> }) => {
      const row: MockPlanRow = { ...data, createdAt: new Date("2026-12-22T00:00:00.000Z") };
      mockPlans.set(row.id, row);
      return { ...row };
    }),
    update: vi.fn(
      async ({ where, data }: { where: { id: string }; data: Partial<MockPlanRow> }) => {
        const row = mockPlans.get(where.id);
        if (!row) throw new Error("Not found");
        Object.assign(row, data);
        return { ...row };
      }
    ),
  },
  activityLog: {
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => data),
  },
  $transaction: vi.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(mockPrisma)),
};

vi.mock("@/lib/db", () => ({
  isMysqlConfigured: vi.fn(() => true),
  getPrismaClient: vi.fn(() => mockPrisma),
}));

vi.mock("@/lib/supabase/auth", () => ({
  requireApiRole: vi.fn(async () => ({
    context: {
      userId: "user-biz-1",
      businessId: "biz-1",
      fullName: "Centre Owner",
      email: "owner@example.com",
      role: "business_admin",
    },
    response: null,
  })),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: vi.fn(() => null),
}));

describe("Membership Plan Multiline Description Support", () => {
  const originalDbUrl = process.env.DATABASE_URL;

  beforeEach(() => {
    vi.clearAllMocks();
    mockPlans.clear();
    process.env.DATABASE_URL = "mysql://user:pass@127.0.0.1:3306/memsubs_test";
  });

  afterEach(() => {
    if (originalDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalDbUrl;
  });

  it("creates and updates plans with multiline bullet points and paragraphs while preserving line breaks", async () => {
    const { POST } = await import("@/app/api/business/plans/route");
    const multilineDesc =
      "Includes:\r\n• Full access during operating hours\r\n- Personal locker & desk\r\n\r\nTerms:\r\nNon-transferable pass.";

    const createReq = new NextRequest("http://localhost:3000/api/business/plans", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        host: "localhost:3000",
        origin: "http://localhost:3000",
      },
      body: JSON.stringify({
        name: "Quarterly Standard",
        duration_days: 90,
        price: 4500,
        description: multilineDesc,
      }),
    });

    const createRes = await POST(createReq);
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { ok: boolean; plan: { id: string; description?: string } };
    expect(created.ok).toBe(true);
    expect(created.plan.description).toBe(
      "Includes:\n• Full access during operating hours\n- Personal locker & desk\n\nTerms:\nNon-transferable pass."
    );

    // Edit plan to clear description to empty string
    const clearReq = new NextRequest("http://localhost:3000/api/business/plans", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        host: "localhost:3000",
        origin: "http://localhost:3000",
      },
      body: JSON.stringify({
        id: created.plan.id,
        name: "Quarterly Standard",
        duration_days: 90,
        price: 4500,
        description: "   \n  ",
      }),
    });

    const clearRes = await POST(clearReq);
    expect(clearRes.status).toBe(200);
    const cleared = (await clearRes.json()) as { ok: boolean; plan: { description?: string } };
    expect(cleared.ok).toBe(true);
    expect(cleared.plan.description).toBeUndefined();
  });

  it("enforces the 1,000-character maximum length cleanly", async () => {
    const { POST } = await import("@/app/api/business/plans/route");

    const ok1000 = "A".repeat(1000);
    const okRes = await POST(
      new NextRequest("http://localhost:3000/api/business/plans", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({
          name: "Max Desc Plan",
          duration_days: 30,
          price: 1500,
          description: ok1000,
        }),
      })
    );
    expect(okRes.status).toBe(201);

    const tooLong = "A".repeat(1001);
    const badRes = await POST(
      new NextRequest("http://localhost:3000/api/business/plans", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({
          name: "Too Long Plan",
          duration_days: 30,
          price: 1500,
          description: tooLong,
        }),
      })
    );
    expect(badRes.status).toBe(400);
    const errJson = (await badRes.json()) as { error?: string };
    expect(errJson.error).toContain("1,000");
  });

  it("converts duration units to days, infers friendly units, and formats currency symbols cleanly", async () => {
    const {
      durationToDays,
      inferDurationUnitAndValue,
      formatPlanDuration,
      getCurrencySymbol,
    } = await import("@/lib/utils");

    expect(durationToDays(15, "days")).toBe(15);
    expect(durationToDays(2, "weeks")).toBe(14);
    expect(durationToDays(3, "months")).toBe(90);
    expect(durationToDays(6, "months")).toBe(180);
    expect(durationToDays(1, "years")).toBe(365);
    expect(durationToDays(45, "custom")).toBe(45);

    expect(inferDurationUnitAndValue(365)).toEqual({ value: 1, unit: "years" });
    expect(inferDurationUnitAndValue(90)).toEqual({ value: 3, unit: "months" });
    expect(inferDurationUnitAndValue(14)).toEqual({ value: 2, unit: "weeks" });
    expect(inferDurationUnitAndValue(45)).toEqual({ value: 45, unit: "days" });

    expect(formatPlanDuration(365)).toBe("1 Year (365 days)");
    expect(formatPlanDuration(180)).toBe("6 Months (180 days)");
    expect(formatPlanDuration(14)).toBe("2 Weeks (14 days)");
    expect(formatPlanDuration(45)).toBe("45 Days");

    expect(getCurrencySymbol("INR")).toBe("₹");
    expect(getCurrencySymbol(undefined)).toBe("₹");
    expect(getCurrencySymbol("USD")).toBe("$");
  });

  it("counts current active members per plan and identifies the most popular active plan", async () => {
    const { getMembershipPlanUsage } = await import("@/lib/utils");

    const plans = [
      { id: "p1", is_active: true },
      { id: "p2", is_active: true },
      { id: "p3", is_active: true },
      { id: "p-old", is_active: false },
    ];
    const members = [
      { lifecycle_status: "active", status: "active", current_membership: { plan_id: "p1" } },
      { lifecycle_status: "active", status: "expiring_soon", current_membership: { plan_id: "p2" } },
      { lifecycle_status: "active", status: "grace_period", current_membership: { plan_id: "p2" } },
      { lifecycle_status: "active", status: "paused", current_membership: { plan_id: "p2" } },
      // Excluded: expired, inactive, archived
      { lifecycle_status: "active", status: "expired", current_membership: { plan_id: "p1" } },
      { lifecycle_status: "active", status: "inactive", current_membership: { plan_id: "p1" } },
      { lifecycle_status: "archived", status: "active", current_membership: { plan_id: "p1" } },
      // Archived plan with active holders should not win "Most Popular"
      { lifecycle_status: "active", status: "active", current_membership: { plan_id: "p-old" } },
      { lifecycle_status: "active", status: "active", current_membership: { plan_id: "p-old" } },
      { lifecycle_status: "active", status: "active", current_membership: { plan_id: "p-old" } },
      { lifecycle_status: "active", status: "active", current_membership: { plan_id: "p-old" } },
    ];

    const usage = getMembershipPlanUsage(plans, members);
    expect(usage.countsByPlanId).toEqual({
      p1: 1,
      p2: 3,
      p3: 0,
      "p-old": 4,
    });
    expect(usage.mostPopularPlanId).toBe("p2");

    // When no active plan has any active members, mostPopularPlanId is null
    const emptyUsage = getMembershipPlanUsage(plans, []);
    expect(emptyUsage.mostPopularPlanId).toBeNull();
  });
});
