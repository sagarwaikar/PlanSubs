import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type { PrismaClient } from "@prisma/client";
import {
  migrateSnapshotToMysql,
  verifyMigratedSnapshot,
  type SupabaseSnapshot,
} from "../scripts/migrate-supabase-to-mysql";

function createMigrationPrismaMock() {
  const tables: Record<string, Map<string, Record<string, unknown>>> = {
    saasPlan: new Map(),
    platformSetting: new Map(),
    business: new Map(),
    user: new Map(),
    saasSubscription: new Map(),
    saasPayment: new Map(),
    membershipPlan: new Map(),
    importJob: new Map(),
    member: new Map(),
    membership: new Map(),
    memberPayment: new Map(),
    membershipPause: new Map(),
    lead: new Map(),
    memberAttendance: new Map(),
    notification: new Map(),
    activityLog: new Map(),
  };

  const makeModel = (name: keyof typeof tables, keyField = "id") => ({
    createMany: vi.fn(
      async ({
        data,
        skipDuplicates,
      }: {
        data: Array<Record<string, unknown>>;
        skipDuplicates?: boolean;
      }) => {
        let count = 0;
        const store = tables[name];
        for (const row of data) {
          const id = String(row[keyField]);
          if (store.has(id)) {
            if (skipDuplicates) continue;
            throw new Error(`Duplicate ${name}:${id}`);
          }
          store.set(id, { ...row });
          count++;
        }
        return { count };
      }
    ),
    upsert: vi.fn(
      async ({
        where,
        create,
      }: {
        where: Record<string, unknown>;
        create: Record<string, unknown>;
      }) => {
        const key = String(where[keyField]);
        if (!tables[name].has(key)) {
          tables[name].set(key, { ...create });
        }
        return tables[name].get(key);
      }
    ),
    count: vi.fn(async () => tables[name].size),
    aggregate: vi.fn(async () => {
      let sum = 0;
      for (const r of tables[name].values()) {
        sum += Number(r.amount || 0);
      }
      return { _count: tables[name].size, _sum: { amount: sum } };
    }),
  });

  const prisma = {
    saasPlan: makeModel("saasPlan"),
    platformSetting: makeModel("platformSetting", "key"),
    business: makeModel("business"),
    user: makeModel("user"),
    saasSubscription: makeModel("saasSubscription"),
    saasPayment: makeModel("saasPayment"),
    membershipPlan: makeModel("membershipPlan"),
    importJob: makeModel("importJob"),
    member: makeModel("member"),
    membership: makeModel("membership"),
    memberPayment: makeModel("memberPayment"),
    membershipPause: makeModel("membershipPause"),
    lead: makeModel("lead"),
    memberAttendance: makeModel("memberAttendance"),
    notification: makeModel("notification"),
    activityLog: makeModel("activityLog"),
  } as unknown as PrismaClient;

  return { prisma, tables };
}

describe("Stage 6: Supabase-to-MySQL Migration Script & Dependency Cleanup", () => {
  it("has zero @supabase/* dependencies in package.json", () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "package.json"), "utf-8")
    ) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const allDeps = [
      ...Object.keys(pkg.dependencies ?? {}),
      ...Object.keys(pkg.devDependencies ?? {}),
    ];
    expect(allDeps.filter((d) => d.startsWith("@supabase/"))).toEqual([]);
  });

  it("migrates a Supabase snapshot idempotently while preserving UUIDs and payment isolation", async () => {
    const { prisma, tables } = createMigrationPrismaMock();

    const snapshot: SupabaseSnapshot = {
      saas_plans: [{ id: "sp-1", name: "Starter", price_monthly: 999, max_members: 100 }],
      platform_settings: [{ key: "general_settings", value: { renewal_reminder_days: 10 } }],
      businesses: [
        {
          id: "biz-1",
          name: "Iron Gym",
          category: "gym",
          phone: "9876543210",
          subscription_plan: "Starter",
        },
      ],
      profiles: [
        {
          id: "user-1",
          email: "owner@irongym.in",
          username: "W9876543210",
          full_name: "Owner One",
          role: "business_admin",
          business_id: "biz-1",
        },
      ],
      saas_payments: [
        {
          id: "saas-pay-1",
          business_id: "biz-1",
          amount: 999,
          payment_mode: "upi",
          status: "paid",
        },
      ],
      membership_plans: [
        { id: "mp-1", business_id: "biz-1", name: "Monthly", duration_days: 30, price: 1500 },
      ],
      members: [
        {
          id: "mem-1",
          business_id: "biz-1",
          member_code: "MEM-101",
          full_name: "Rohan",
          phone: "9988776655",
        },
      ],
      memberships: [
        {
          id: "ms-1",
          business_id: "biz-1",
          member_id: "mem-1",
          plan_id: "mp-1",
          start_date: "2026-01-01",
          end_date: "2026-01-31",
          plan_fee: 1500,
          final_amount: 1500,
          paid_amount: 1500,
          balance_amount: 0,
        },
      ],
      member_payments: [
        {
          id: "mem-pay-1",
          business_id: "biz-1",
          membership_id: "ms-1",
          member_id: "mem-1",
          amount: 1500,
          payment_mode: "cash",
          status: "paid",
        },
      ],
      notifications: [
        {
          id: "n-1",
          recipient_role: "super_admin",
          business_id: null,
          event_type: "new_business",
          title: "New Business",
          message: "Iron Gym registered",
          action_url: "/super-admin/businesses/biz-1",
        },
      ],
    };

    // Dry-run inserts nothing
    const dryRun = await migrateSnapshotToMysql({ prisma, snapshot, apply: false });
    expect(dryRun.mode).toBe("dry-run");
    expect(tables.business.size).toBe(0);

    // Apply inserts all tables in FK order
    const applied = await migrateSnapshotToMysql({ prisma, snapshot, apply: true });
    expect(applied.mode).toBe("apply");
    expect(applied.tableCounts.businesses.inserted).toBe(1);
    expect(applied.tableCounts.saas_payments.inserted).toBe(1);
    expect(applied.tableCounts.member_payments.inserted).toBe(1);
    expect(applied.usersRequiringPasswordReset).toEqual(["W9876543210"]);
    expect(tables.notification.get("n-1")?.businessScopeKey).toBe("platform");
    expect(tables.member.get("mem-1")?.phoneDigits).toBe("9988776655");

    // Re-running apply is idempotent (0 duplicates inserted)
    const reApplied = await migrateSnapshotToMysql({ prisma, snapshot, apply: true });
    expect(reApplied.tableCounts.businesses.inserted).toBe(0);
    expect(reApplied.tableCounts.member_payments.inserted).toBe(0);

    // Verification passes with exact separate financial sums
    const verification = await verifyMigratedSnapshot({ prisma, snapshot });
    expect(verification.ok).toBe(true);
    expect(verification.mismatches).toEqual([]);
    expect(verification.financials.saasPaymentsTarget).toBe(999);
    expect(verification.financials.memberPaymentsTarget).toBe(1500);
  });
});
