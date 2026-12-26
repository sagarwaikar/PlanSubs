import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { generateUPILink, buildWhatsAppLink } from "@/lib/utils";

vi.mock("server-only", () => ({}));

function createFinancialQaMock() {
  const members = new Map<string, Record<string, unknown>>();
  const memberships = new Map<string, Record<string, unknown>>();
  const memberPayments: Array<Record<string, unknown>> = [];
  const membershipPlans = new Map<string, Record<string, unknown>>();
  const activityLogs: Array<Record<string, unknown>> = [];
  const notifications: Array<Record<string, unknown>> = [];

  membershipPlans.set("plan-1", {
    id: "plan-1",
    businessId: "biz-a",
    name: "Monthly Gym",
    durationDays: 30,
    price: 2000,
    isActive: true,
  });

  members.set("mem-1", {
    id: "mem-1",
    businessId: "biz-a",
    memberCode: "MEM-001",
    fullName: "Rahul Patil",
    phone: "9876543210",
    phoneDigits: "9876543210",
    status: "active",
    lifecycleStatus: "active",
    joinDate: new Date("2026-12-01T00:00:00Z"),
    createdAt: new Date("2026-12-01T00:00:00Z"),
  });

  memberships.set("ms-dec", {
    id: "ms-dec",
    businessId: "biz-a",
    memberId: "mem-1",
    planId: "plan-1",
    startDate: new Date("2026-12-01T00:00:00Z"),
    endDate: new Date("2026-12-31T00:00:00Z"),
    graceUntilDate: new Date("2026-12-31T00:00:00Z"),
    planFee: 2000,
    discount: 0,
    finalAmount: 2000,
    paidAmount: 2000,
    balanceAmount: 0,
    status: "active",
    actionType: "initial",
    dataSource: "manual",
    createdAt: new Date("2026-12-01T00:00:00Z"),
  });

  memberPayments.push({
    id: "pay-dec",
    businessId: "biz-a",
    membershipId: "ms-dec",
    memberId: "mem-1",
    amount: 2000,
    paymentMode: "upi",
    transactionRef: "UPI-DEC",
    status: "paid",
    dataSource: "manual",
    paidAt: new Date("2026-12-01T10:00:00Z"),
  });

  const client: Record<string, unknown> = {
    $queryRawUnsafe: vi.fn(async () => []),
    member: {
      findFirst: vi.fn(async ({ where }: { where: { id: string; businessId: string } }) => {
        const m = members.get(where.id);
        return m && m.businessId === where.businessId ? { ...m } : null;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const m = members.get(where.id);
        if (!m) throw new Error("Member not found");
        Object.assign(m, data);
        return { ...m };
      }),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string; businessId: string };
          data: Record<string, unknown>;
        }) => {
          const m = members.get(where.id);
          if (!m || m.businessId !== where.businessId) return { count: 0 };
          Object.assign(m, data);
          return { count: 1 };
        }
      ),
    },
    membershipPlan: {
      findFirst: vi.fn(async ({ where }: { where: { id: string; businessId: string } }) => {
        const p = membershipPlans.get(where.id);
        return p && p.businessId === where.businessId ? { ...p } : null;
      }),
    },
    membership: {
      findFirst: vi.fn(async ({ where }: { where: { id?: string; memberId?: string; businessId: string } }) => {
        if (where.id) {
          const ms = memberships.get(where.id);
          if (!ms || ms.businessId !== where.businessId) return null;
          if (where.memberId && ms.memberId !== where.memberId) return null;
          return { ...ms };
        }
        const list = Array.from(memberships.values()).filter(
          (ms) =>
            ms.businessId === where.businessId &&
            (!where.memberId || ms.memberId === where.memberId)
        );
        list.sort((a, b) => new Date(String(b.endDate)).getTime() - new Date(String(a.endDate)).getTime());
        return list[0] ? { ...list[0] } : null;
      }),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row: Record<string, unknown> = { createdAt: new Date(), ...data };
        memberships.set(String(row.id), row);
        return { ...row };
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const ms = memberships.get(where.id);
        if (!ms) throw new Error("Membership not found");
        Object.assign(ms, data);
        return { ...ms };
      }),
      updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        let count = 0;
        for (const ms of memberships.values()) {
          if (
            ms.businessId === where.businessId &&
            ms.memberId === where.memberId &&
            ms.id !== (where.id as { not?: string } | undefined)?.not
          ) {
            Object.assign(ms, data);
            count++;
          }
        }
        return { count };
      }),
    },
    membershipPause: {
      findFirst: vi.fn(async () => null),
    },
    memberPayment: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row: Record<string, unknown> = {
          id: data.id || crypto.randomUUID(),
          dataSource: "manual",
          paidAt: new Date(),
          ...data,
        };
        memberPayments.push(row);
        return { ...row };
      }),
    },
    activityLog: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        activityLogs.push(data);
        return data;
      }),
    },
    notification: {
      createMany: vi.fn(async ({ data }: { data: Array<Record<string, unknown>> }) => {
        notifications.push(...data);
        return { count: data.length };
      }),
    },
  };

  client.$transaction = vi.fn(async (arg: unknown) => {
    if (typeof arg === "function") return (arg as (tx: unknown) => Promise<unknown>)(client);
    return Promise.all(arg as Promise<unknown>[]);
  });

  return { client, memberships, memberPayments };
}

let mockDb = createFinancialQaMock();

vi.mock("@/lib/db", () => ({
  isMysqlConfigured: () => true,
  getPrismaClient: () => mockDb.client,
}));

describe("QA Comprehensive Suite: Integrations, Renewals, Partial Payments & Migration Lock", () => {
  beforeEach(() => {
    mockDb = createFinancialQaMock();
  });

  it("validates UPI QR link generation and rejects missing/invalid VPA or non-positive amounts", () => {
    const valid = generateUPILink({
      vpa: "elitegym@oksbi",
      name: "Elite Fitness",
      amount: 2000,
      note: "Dec Renewal",
      transactionRef: "INV-1001",
    });
    expect(valid).toContain("upi://pay?pa=elitegym%40oksbi");
    expect(valid).toContain("pn=Elite%20Fitness");
    expect(valid).toContain("am=2000.00");
    expect(valid).toContain("cu=INR");
    expect(valid).toContain("tr=INV-1001");

    expect(generateUPILink({ vpa: "", name: "Elite", amount: 500 })).toBe("");
    expect(generateUPILink({ vpa: "invalid-vpa", name: "Elite", amount: 500 })).toBe("");
    expect(generateUPILink({ vpa: "elite@upi", name: "Elite", amount: 0 })).toBe("");
    expect(generateUPILink({ vpa: "elite@upi", name: "Elite", amount: -100 })).toBe("");
    expect(generateUPILink({ vpa: "elite@upi", name: "Elite", amount: Number.NaN })).toBe("");
  });

  it("formats WhatsApp wa.me links properly for 10-digit, leading-0, and +91 numbers", () => {
    const msg = "Hi Rahul, your ₹2,000 renewal is due!";
    const tenDigit = buildWhatsAppLink("9876543210", msg);
    expect(tenDigit.startsWith("https://wa.me/919876543210?text=")).toBe(true);
    expect(decodeURIComponent(tenDigit.split("?text=")[1])).toBe(msg);

    const leadingZero = buildWhatsAppLink("09876543210", msg);
    expect(leadingZero.startsWith("https://wa.me/919876543210?text=")).toBe(true);

    const intlFormatted = buildWhatsAppLink("+91 98765-43210", msg);
    expect(intlFormatted.startsWith("https://wa.me/919876543210?text=")).toBe(true);
  });

  it("handles critical renewal preservation, partial payment precision, and negative/zero/overpayment rejection", async () => {
    const { mysqlPerformMemberOperation } = await import("@/lib/mysql-business-server");

    // 1. Renew Dec membership (₹2,000 fee, ₹1,000 paid -> ₹1,000 balance)
    const renewal = await mysqlPerformMemberOperation({
      businessId: "biz-a",
      memberId: "mem-1",
      actorUserId: "u-a",
      actorName: "Owner A",
      business: null,
      body: {
        operation: "renewal",
        planId: "plan-1",
        startDate: "2027-01-01",
        discount: 0,
        paidAmount: 1000,
        paymentMode: "upi",
      },
    });
    expect(renewal.ok).toBe(true);
    // Old Dec membership & payment must remain intact in history!
    expect(mockDb.memberships.has("ms-dec")).toBe(true);
    expect(mockDb.memberships.size).toBe(2);
    expect(mockDb.memberPayments.find((p) => p.id === "pay-dec")?.amount).toBe(2000);
    expect(mockDb.memberPayments).toHaveLength(2);

    const newMsId = Array.from(mockDb.memberships.keys()).find((id) => id !== "ms-dec")!;
    expect(mockDb.memberships.get(newMsId)?.balanceAmount).toBe(1000);

    // 2. Reject negative, zero, NaN, and overpayment amounts
    for (const badAmount of [-500, 0, Number.NaN, 1500]) {
      const bad = await mysqlPerformMemberOperation({
        businessId: "biz-a",
        memberId: "mem-1",
        actorUserId: "u-a",
        actorName: "Owner A",
        business: null,
        body: {
          operation: "record_payment",
          membershipId: newMsId,
          amount: badAmount,
          paymentMode: "cash",
        },
      });
      expect(bad.ok).toBe(false);
      if (!bad.ok) expect(bad.statusCode).toBe(400);
    }

    // 3. Reject cross-tenant payment recording (biz-b cannot pay biz-a member)
    const crossPay = await mysqlPerformMemberOperation({
      businessId: "biz-b",
      memberId: "mem-1",
      actorUserId: "u-b",
      actorName: "Owner B",
      business: null,
      body: {
        operation: "record_payment",
        membershipId: newMsId,
        amount: 500,
        paymentMode: "cash",
      },
    });
    expect(crossPay.ok).toBe(false);

    // 4. Decimal-safe partial payment settlement (499.95 + 500.05 = 1000.00 -> 0 balance)
    const p1 = await mysqlPerformMemberOperation({
      businessId: "biz-a",
      memberId: "mem-1",
      actorUserId: "u-a",
      actorName: "Owner A",
      business: null,
      body: {
        operation: "record_payment",
        membershipId: newMsId,
        amount: 499.95,
        paymentMode: "upi",
      },
    });
    expect(p1.ok).toBe(true);
    expect(mockDb.memberships.get(newMsId)?.balanceAmount).toBe(500.05);

    const p2 = await mysqlPerformMemberOperation({
      businessId: "biz-a",
      memberId: "mem-1",
      actorUserId: "u-a",
      actorName: "Owner A",
      business: null,
      body: {
        operation: "record_payment",
        membershipId: newMsId,
        amount: 500.05,
        paymentMode: "cash",
      },
    });
    expect(p2.ok).toBe(true);
    expect(mockDb.memberships.get(newMsId)?.balanceAmount).toBe(0);
    expect(mockDb.memberships.get(newMsId)?.paidAmount).toBe(2000);
  });

  it("includes baseline MySQL Prisma migration artifacts for prisma migrate deploy", () => {
    const lockPath = path.join(process.cwd(), "prisma", "migrations", "migration_lock.toml");
    const sqlPath = path.join(
      process.cwd(),
      "prisma",
      "migrations",
      "20261212000000_init_mysql",
      "migration.sql"
    );
    expect(fs.existsSync(lockPath)).toBe(true);
    expect(fs.readFileSync(lockPath, "utf-8")).toContain('provider = "mysql"');
    expect(fs.existsSync(sqlPath)).toBe(true);
    const sql = fs.readFileSync(sqlPath, "utf-8");
    expect(sql).toContain("CREATE TABLE `businesses`");
    expect(sql).toContain("CREATE TABLE `saas_payments`");
    expect(sql).toContain("CREATE TABLE `member_payments`");
  });
});
