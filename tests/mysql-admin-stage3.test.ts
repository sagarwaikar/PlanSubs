import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("server-only", () => ({}));

interface MockBusiness {
  id: string;
  businessCode: string;
  name: string;
  ownerName: string;
  category: string;
  phone: string;
  email: string | null;
  address: string | null;
  logoUrl: string | null;
  upiId: string;
  upiName: string;
  upiQrUrl?: string | null;
  status: string;
  accountStatus: string;
  accountLifecycleStatus: string;
  currency: string;
  timezone: string;
  subscriptionPlan: string;
  subscriptionStartDate: Date;
  subscriptionEndDate: Date | null;
  subscriptionStatus: string;
  memberLimitOverride: number | null;
  attendanceEnabled: boolean;
  qrAttendanceEnabled: boolean;
  manualAttendanceEnabled: boolean;
  membershipPauseEnabled: boolean;
  gracePeriodEnabled: boolean;
  gracePeriodEnabledAt: Date | null;
  gracePeriodDays: number;
  leadsManagementEnabled: boolean;
  attendanceQrToken: string | null;
  attendanceLatitude: number | null;
  attendanceLongitude: number | null;
  deletedAt: Date | null;
  deletedBy: string | null;
  deletionReason: string | null;
  previousAccountStatus: string | null;
  previousSubscriptionStatus: string | null;
  previousFeatureConfig: unknown;
  restoredAt: Date | null;
  restoredBy: string | null;
  createdAt: Date;
}

function createStage3PrismaMock() {
  const businesses = new Map<string, MockBusiness>();
  const users = new Map<string, Record<string, unknown>>();
  const sessions = new Map<string, Record<string, unknown>>();
  const saasPlans = new Map<string, Record<string, unknown>>();
  const saasSubscriptions = new Map<string, Record<string, unknown>>();
  const saasPayments = new Map<string, Record<string, unknown>>();
  const activityLogs: Array<Record<string, unknown>> = [];
  const lifecycleAudits: Array<Record<string, unknown>> = [];
  const exportLogs: Array<Record<string, unknown>> = [];
  const platformSettings = new Map<string, Record<string, unknown>>();
  const members: Array<{ id: string; businessId: string; lifecycleStatus: string }> = [];
  const attendance: Array<{ id: string; businessId: string; createdAt: Date }> = [];

  saasPlans.set("plan-growth", {
    id: "plan-growth",
    name: "Growth",
    price: 1999,
    billingCycle: "monthly",
    customCycleLabel: null,
    durationDays: 30,
    maxMembers: 500,
    maxStaff: 5,
    isPopular: true,
    isActive: true,
    features: ["500 Members", "QR Attendance"],
  });

  saasPlans.set("plan-unlimited", {
    id: "plan-unlimited",
    name: "Enterprise",
    price: 4999,
    billingCycle: "annual",
    customCycleLabel: null,
    durationDays: 365,
    maxMembers: null,
    maxStaff: 10,
    isPopular: false,
    isActive: true,
    features: ["Unlimited Members"],
  });

  const client = {
    business: {
      findMany: vi.fn(async ({ where, take }: { where?: { id?: string }; take?: number } = {}) => {
        let rows = Array.from(businesses.values());
        if (where?.id) rows = rows.filter((b) => b.id === where.id);
        rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        return take ? rows.slice(0, take) : rows;
      }),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const b = businesses.get(where.id);
        return b ? { ...b } : null;
      }),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row: MockBusiness = {
          id: String(data.id),
          businessCode: String(data.businessCode),
          name: String(data.name),
          ownerName: String(data.ownerName),
          category: String(data.category),
          phone: String(data.phone),
          email: (data.email as string | null) ?? null,
          address: (data.address as string | null) ?? null,
          logoUrl: (data.logoUrl as string | null) ?? null,
          upiId: String(data.upiId ?? ""),
          upiName: String(data.upiName ?? ""),
          status: String(data.status ?? "active"),
          accountStatus: String(data.accountStatus ?? "active"),
          accountLifecycleStatus: String(data.accountLifecycleStatus ?? "active"),
          currency: String(data.currency ?? "INR"),
          timezone: String(data.timezone ?? "Asia/Kolkata"),
          subscriptionPlan: String(data.subscriptionPlan ?? "Starter"),
          subscriptionStartDate: data.subscriptionStartDate as Date,
          subscriptionEndDate: (data.subscriptionEndDate as Date | null) ?? null,
          subscriptionStatus: String(data.subscriptionStatus ?? "active"),
          memberLimitOverride: (data.memberLimitOverride as number | null) ?? null,
          attendanceEnabled: data.attendanceEnabled !== false,
          qrAttendanceEnabled: Boolean(data.qrAttendanceEnabled),
          manualAttendanceEnabled: data.manualAttendanceEnabled !== false,
          membershipPauseEnabled: Boolean(data.membershipPauseEnabled),
          gracePeriodEnabled: Boolean(data.gracePeriodEnabled),
          gracePeriodEnabledAt: (data.gracePeriodEnabledAt as Date | null) ?? null,
          gracePeriodDays: Number(data.gracePeriodDays ?? 3),
          leadsManagementEnabled: data.leadsManagementEnabled !== false,
          attendanceQrToken: (data.attendanceQrToken as string | null) ?? null,
          attendanceLatitude: null,
          attendanceLongitude: null,
          deletedAt: null,
          deletedBy: null,
          deletionReason: null,
          previousAccountStatus: null,
          previousSubscriptionStatus: null,
          previousFeatureConfig: null,
          restoredAt: null,
          restoredBy: null,
          createdAt: new Date(),
        };
        businesses.set(row.id, row);
        return { ...row };
      }),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const b = businesses.get(where.id);
          if (!b) throw Object.assign(new Error("Not found"), { code: "P2025" });
          Object.assign(b, data);
          return { ...b };
        }
      ),
    },
    user: {
      findFirst: vi.fn(
        async ({
          where,
        }: {
          where: {
            username?: string | { in: string[] };
            businessId?: string;
            role?: string;
          };
        }) => {
          for (const u of users.values()) {
            if (typeof where.username === "string") {
              if (String(u.username).toLowerCase() !== where.username.toLowerCase()) continue;
            } else if (where.username && typeof where.username === "object") {
              if (
                !where.username.in.some(
                  (v) => v.toLowerCase() === String(u.username).toLowerCase()
                )
              ) {
                continue;
              }
            }
            if (where.businessId && u.businessId !== where.businessId) continue;
            if (where.role && u.role !== where.role) continue;
            return { ...u };
          }
          return null;
        }
      ),
      findMany: vi.fn(
        async ({
          where,
        }: {
          where: { role?: string; businessId?: { in: string[] } };
        }) => {
          return Array.from(users.values()).filter((u) => {
            if (where.role && u.role !== where.role) return false;
            if (where.businessId?.in && !where.businessId.in.includes(String(u.businessId))) {
              return false;
            }
            return true;
          });
        }
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        for (const u of users.values()) {
          if (u.username === data.username) {
            throw Object.assign(new Error("Duplicate username"), { code: "P2002" });
          }
        }
        const row = { ...data, lastLoginAt: null, createdAt: new Date() };
        users.set(String(data.id), row);
        return row;
      }),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const u = users.get(where.id);
          if (!u) throw Object.assign(new Error("Not found"), { code: "P2025" });
          Object.assign(u, data);
          return { ...u };
        }
      ),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { businessId?: string; role?: string };
          data: Record<string, unknown>;
        }) => {
          let count = 0;
          for (const u of users.values()) {
            if (where.businessId && u.businessId !== where.businessId) continue;
            if (where.role && u.role !== where.role) continue;
            Object.assign(u, data);
            count += 1;
          }
          return { count };
        }
      ),
    },
    session: {
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: {
            revokedAt?: null;
            userId?: string;
            user?: { businessId: string; role: string };
          };
          data: { revokedAt: Date };
        }) => {
          let count = 0;
          for (const s of sessions.values()) {
            if (where.revokedAt === null && s.revokedAt !== null) continue;
            if (where.userId && s.userId !== where.userId) continue;
            if (where.user) {
              const owner = users.get(String(s.userId));
              if (
                !owner ||
                owner.businessId !== where.user.businessId ||
                owner.role !== where.user.role
              ) {
                continue;
              }
            }
            s.revokedAt = data.revokedAt;
            count += 1;
          }
          return { count };
        }
      ),
    },
    member: {
      groupBy: vi.fn(
        async ({
          where,
        }: {
          where: { businessId: { in: string[] }; lifecycleStatus: { not: string } };
        }) => {
          const counts = new Map<string, number>();
          for (const m of members) {
            if (!where.businessId.in.includes(m.businessId)) continue;
            if (m.lifecycleStatus === where.lifecycleStatus.not) continue;
            counts.set(m.businessId, (counts.get(m.businessId) ?? 0) + 1);
          }
          return Array.from(counts.entries()).map(([businessId, count]) => ({
            businessId,
            _count: { _all: count },
          }));
        }
      ),
    },
    memberAttendance: {
      groupBy: vi.fn(
        async ({ where }: { where: { businessId: { in: string[] } } }) => {
          const agg = new Map<string, { count: number; maxAt: Date }>();
          for (const row of attendance) {
            if (!where.businessId.in.includes(row.businessId)) continue;
            const prev = agg.get(row.businessId);
            if (!prev) {
              agg.set(row.businessId, { count: 1, maxAt: row.createdAt });
            } else {
              prev.count += 1;
              if (row.createdAt > prev.maxAt) prev.maxAt = row.createdAt;
            }
          }
          return Array.from(agg.entries()).map(([businessId, val]) => ({
            businessId,
            _count: { _all: val.count },
            _max: { createdAt: val.maxAt },
          }));
        }
      ),
    },
    saasPlan: {
      findMany: vi.fn(async () =>
        Array.from(saasPlans.values()).sort((a, b) => Number(a.price) - Number(b.price))
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { ...data };
        saasPlans.set(String(data.id), row);
        return row;
      }),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const p = saasPlans.get(where.id);
          if (!p) throw Object.assign(new Error("Plan not found"), { code: "P2025" });
          Object.assign(p, data);
          return { ...p };
        }
      ),
    },
    saasSubscription: {
      findMany: vi.fn(
        async ({
          where,
        }: {
          where?: { businessId?: string | { in: string[] } };
        } = {}) => {
          let rows = Array.from(saasSubscriptions.values());
          if (typeof where?.businessId === "string") {
            rows = rows.filter((s) => s.businessId === where.businessId);
          } else if (where?.businessId && typeof where.businessId === "object") {
            rows = rows.filter((s) =>
              (where.businessId as { in: string[] }).in.includes(String(s.businessId))
            );
          }
          rows.sort(
            (a, b) => (b.createdAt as Date).getTime() - (a.createdAt as Date).getTime()
          );
          return rows.map((s) => ({
            ...s,
            business: businesses.get(String(s.businessId))
              ? { name: businesses.get(String(s.businessId))!.name }
              : null,
            saasPlan: saasPlans.get(String(s.saasPlanId))
              ? { name: String(saasPlans.get(String(s.saasPlanId))!.name) }
              : null,
          }));
        }
      ),
      findFirst: vi.fn(
        async ({
          where,
        }: {
          where: { businessId: string; status?: { in: string[] } };
        }) => {
          const rows = Array.from(saasSubscriptions.values())
            .filter((s) => {
              if (s.businessId !== where.businessId) return false;
              if (where.status?.in && !where.status.in.includes(String(s.status))) return false;
              return true;
            })
            .sort(
              (a, b) => (b.createdAt as Date).getTime() - (a.createdAt as Date).getTime()
            );
          return rows[0] ? { ...rows[0] } : null;
        }
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { ...data, renewedIntoId: null, createdAt: new Date() };
        saasSubscriptions.set(String(data.id), row);
        return row;
      }),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const s = saasSubscriptions.get(where.id);
          if (!s) throw Object.assign(new Error("Sub not found"), { code: "P2025" });
          Object.assign(s, data);
          return { ...s };
        }
      ),
    },
    saasPayment: {
      findMany: vi.fn(
        async ({ where }: { where?: { businessId?: string } } = {}) => {
          let rows = Array.from(saasPayments.values());
          if (where?.businessId) rows = rows.filter((p) => p.businessId === where.businessId);
          rows.sort((a, b) => (b.paidAt as Date).getTime() - (a.paidAt as Date).getTime());
          return rows.map((p) => ({
            ...p,
            business: businesses.get(String(p.businessId))
              ? { name: businesses.get(String(p.businessId))!.name }
              : null,
          }));
        }
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { ...data, paidAt: (data.paidAt as Date) || new Date() };
        saasPayments.set(String(data.id), row);
        return row;
      }),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const p = saasPayments.get(where.id);
          if (!p) throw Object.assign(new Error("Payment not found"), { code: "P2025" });
          Object.assign(p, data);
          return {
            ...p,
            business: businesses.get(String(p.businessId))
              ? { name: businesses.get(String(p.businessId))!.name }
              : null,
          };
        }
      ),
    },
    activityLog: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { ...data, createdAt: new Date() };
        activityLogs.unshift(row);
        return row;
      }),
      findMany: vi.fn(
        async ({
          where,
          take,
        }: {
          where: { businessId?: string; entityType?: { in: string[] } };
          take?: number;
        }) => {
          let rows = activityLogs.slice();
          if (where.businessId) rows = rows.filter((l) => l.businessId === where.businessId);
          if (where.entityType?.in) {
            rows = rows.filter((l) => where.entityType!.in.includes(String(l.entityType)));
          }
          return take ? rows.slice(0, take) : rows;
        }
      ),
    },
    platformBusinessLifecycleAudit: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { ...data, createdAt: new Date() };
        lifecycleAudits.unshift(row);
        return row;
      }),
    },
    platformSetting: {
      findMany: vi.fn(async ({ where }: { where: { key: { in: string[] } } }) =>
        Array.from(platformSettings.values()).filter((r) =>
          where.key.in.includes(String(r.key))
        )
      ),
      upsert: vi.fn(
        async ({
          where,
          create,
          update,
        }: {
          where: { key: string };
          create: Record<string, unknown>;
          update: Record<string, unknown>;
        }) => {
          const existing = platformSettings.get(where.key);
          if (existing) {
            Object.assign(existing, update);
            return existing;
          }
          const created = { ...create };
          platformSettings.set(where.key, created);
          return created;
        }
      ),
    },
    exportLog: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { ...data, createdAt: new Date() };
        exportLogs.unshift(row);
        return row;
      }),
      findMany: vi.fn(
        async ({ where, take }: { where: { scope: string }; take?: number }) => {
          const rows = exportLogs.filter((l) => l.scope === where.scope);
          return take ? rows.slice(0, take) : rows;
        }
      ),
    },
    $transaction: vi.fn(async (arg: unknown) => {
      if (typeof arg === "function") {
        return (arg as (tx: unknown) => Promise<unknown>)(client);
      }
      if (Array.isArray(arg)) {
        return Promise.all(arg);
      }
      return arg;
    }),
  };

  return {
    client,
    businesses,
    users,
    sessions,
    saasPlans,
    saasSubscriptions,
    saasPayments,
    activityLogs,
    lifecycleAudits,
    exportLogs,
    members,
  };
}

let activePrismaMock: ReturnType<typeof createStage3PrismaMock>;

vi.mock("@/lib/db", () => ({
  isMysqlConfigured: vi.fn(() => Boolean(process.env.DATABASE_URL?.startsWith("mysql://"))),
  getPrismaClient: vi.fn(() =>
    process.env.DATABASE_URL?.startsWith("mysql://") ? activePrismaMock.client : null
  ),
  requirePrismaClient: vi.fn(() => activePrismaMock.client),
}));

describe("Stage 3 – Super Admin Portal & Platform Billing on MySQL", () => {
  const originalDbUrl = process.env.DATABASE_URL;

  beforeEach(() => {
    vi.clearAllMocks();
    activePrismaMock = createStage3PrismaMock();
    process.env.DATABASE_URL = "mysql://user:pass@127.0.0.1:3306/memsubs_test";
  });

  afterEach(() => {
    if (originalDbUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDbUrl;
    }
  });

  it("onboards business with scrypt admin credentials, initial subscription, and centralized member count", async () => {
    const adminServer = await import("@/lib/admin-server");
    const { verifyPassword } = await import("@/lib/password-hash");

    const created = await adminServer.createAdminBusiness({
      name: "Apex Athletics",
      ownerName: "Vikram Joshi",
      category: "gym",
      phone: "9876543210",
      email: "owner@apex.in",
      plan: "Growth",
      memberLimitOverride: 250,
      subscriptionStartDate: "2026-01-01",
      subscriptionEndDate: "2099-12-31",
      accountStatus: "active",
      password: "ApexPassword#123",
      attendanceEnabled: true,
      qrAttendanceEnabled: true,
      actorName: "Platform Super Admin",
    });

    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const bizId = created.business.id;
    expect(created.business.business_admin.username).toBe("W9876543210");
    expect(created.business.member_limit).toBe(250);
    expect(created.business.member_count).toBe(0);

    const createdUser = Array.from(activePrismaMock.users.values()).find(
      (u) => u.businessId === bizId
    );
    expect(createdUser).toBeDefined();
    expect(await verifyPassword("ApexPassword#123", String(createdUser!.passwordHash))).toBe(true);

    // Duplicate mobile username rejected
    const duplicate = await adminServer.createAdminBusiness({
      name: "Apex 2",
      ownerName: "Vikram",
      category: "gym",
      phone: "9876543210",
      plan: "Growth",
      subscriptionStartDate: "2026-01-01",
      subscriptionEndDate: "2099-12-31",
      accountStatus: "active",
      password: "ApexPassword#123",
      actorName: "Platform Super Admin",
    });
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) expect(duplicate.statusCode).toBe(409);

    // Active members included, archived excluded in centralized capacity count
    activePrismaMock.members.push(
      { id: "m1", businessId: bizId, lifecycleStatus: "active" },
      { id: "m2", businessId: bizId, lifecycleStatus: "paused" },
      { id: "m3", businessId: bizId, lifecycleStatus: "archived" }
    );

    const details = await adminServer.getAdminBusinessDetails(bizId);
    expect(details?.business.member_count).toBe(2);
    expect(details?.business.member_capacity?.limit_source).toBe("override");
    expect(details?.subscriptions).toHaveLength(1);
  });

  it("revokes business admin sessions on suspend, archive, and password reset, while preserving records on restore", async () => {
    const adminServer = await import("@/lib/admin-server");
    const { verifyPassword } = await import("@/lib/password-hash");

    const created = await adminServer.createAdminBusiness({
      name: "Lotus Yoga",
      ownerName: "Meera Nair",
      category: "yoga",
      phone: "9123456780",
      plan: "Enterprise",
      subscriptionStartDate: "2026-01-01",
      subscriptionEndDate: "2099-12-31",
      accountStatus: "active",
      password: "YogaPass#123",
      actorName: "Platform Super Admin",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const bizId = created.business.id;
    const userId = created.business.business_admin.user_id!;

    // Unlimited plan capacity verified
    expect(created.business.member_capacity?.is_unlimited).toBe(true);

    // Simulate active business admin session -> suspending revokes it
    activePrismaMock.sessions.set("sess-1", {
      id: "sess-1",
      userId,
      tokenHash: "hash-1",
      revokedAt: null,
    });

    const suspended = await adminServer.updateAdminBusiness({
      businessId: bizId,
      actorName: "Platform Super Admin",
      updates: { accountStatus: "suspended", ownerName: "Meera N." },
    });
    expect(suspended.ok).toBe(true);
    expect(activePrismaMock.sessions.get("sess-1")?.revokedAt).not.toBeNull();

    // Reactivate, create new session, then archive -> revokes session & creates lifecycle audit
    await adminServer.updateAdminBusiness({
      businessId: bizId,
      actorName: "Platform Super Admin",
      updates: { accountStatus: "active" },
    });
    activePrismaMock.sessions.set("sess-2", {
      id: "sess-2",
      userId,
      tokenHash: "hash-2",
      revokedAt: null,
    });

    const archived = await adminServer.archiveAdminBusiness({
      businessId: bizId,
      actorName: "Platform Super Admin",
      actorUserId: "sa-1",
      reason: "Temporary closure",
    });
    expect(archived.ok).toBe(true);
    if (archived.ok) expect(archived.business.account_lifecycle_status).toBe("archived");
    expect(activePrismaMock.sessions.get("sess-2")?.revokedAt).not.toBeNull();
    expect(activePrismaMock.lifecycleAudits).toHaveLength(1);

    const restored = await adminServer.restoreAdminBusiness({
      businessId: bizId,
      actorName: "Platform Super Admin",
      actorUserId: "sa-1",
    });
    expect(restored.ok).toBe(true);
    if (restored.ok) expect(restored.business.account_lifecycle_status).toBe("active");

    // Super Admin resets password and revokes active session
    activePrismaMock.sessions.set("sess-3", {
      id: "sess-3",
      userId,
      tokenHash: "hash-3",
      revokedAt: null,
    });
    const reset = await adminServer.resetAdminBusinessPassword({
      businessId: bizId,
      password: "NewYogaPass#456",
      actorName: "Platform Super Admin",
    });
    expect(reset.ok).toBe(true);
    expect(activePrismaMock.sessions.get("sess-3")?.revokedAt).not.toBeNull();
    expect(
      await verifyPassword("NewYogaPass#456", String(activePrismaMock.users.get(userId)!.passwordHash))
    ).toBe(true);
  });

  it("handles non-destructive SaaS renewals, isolated SaaS payments, settings, overview, and platform export logs", async () => {
    const adminServer = await import("@/lib/admin-server");
    const exportServer = await import("@/lib/export-server");

    const created = await adminServer.createAdminBusiness({
      name: "Pulse CrossFit",
      ownerName: "Arjun Mehta",
      category: "gym",
      phone: "9988776655",
      plan: "Growth",
      subscriptionStartDate: "2026-01-01",
      subscriptionEndDate: "2026-06-30",
      accountStatus: "active",
      password: "PulsePass#123",
      actorName: "Platform Super Admin",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const bizId = created.business.id;

    // Renew license non-destructively (creates second sub, marks first "renewed", creates invoice)
    const renewed = await adminServer.processAdminRenewal({
      businessId: bizId,
      planName: "Enterprise",
      startDate: "2026-07-01",
      expiryDate: "2099-07-01",
      amount: 4999,
      paymentMethod: "upi",
      recordPayment: true,
      actionType: "plan_change",
      actorName: "Platform Super Admin",
    });
    expect(renewed.ok).toBe(true);
    if (!renewed.ok) return;
    expect(renewed.payment?.amount).toBe(4999);

    const subs = await adminServer.listAdminSubscriptions(bizId);
    expect(subs).toHaveLength(2);
    expect(subs.filter((s) => s.status === "renewed")).toHaveLength(1);
    expect(subs.find((s) => s.status === "renewed")?.renewed_into_id).toBe(renewed.subscription.id);

    // Record standalone SaaS payment & update status
    const payRes = await adminServer.recordAdminPayment({
      businessId: bizId,
      amount: 1999,
      paymentMethod: "bank_transfer",
      status: "pending",
      actorName: "Platform Super Admin",
    });
    expect(payRes.ok).toBe(true);
    if (!payRes.ok) return;
    const statusUpd = await adminServer.updateAdminPaymentStatus({
      paymentId: payRes.payment.id,
      status: "completed",
      actorName: "Platform Super Admin",
    });
    expect(statusUpd.ok).toBe(true);
    if (statusUpd.ok) expect(statusUpd.payment.status).toBe("completed");

    // Save custom SaaS plan + update platform settings + check overview & export logs
    const savedPlan = await adminServer.saveAdminSaasPlan({
      name: "Pro Max",
      price: 2999,
      billing_cycle: "quarterly",
      max_members: 1000,
      features: ["Up to 1000 Members"],
      actorName: "Platform Super Admin",
    });
    expect(savedPlan.ok).toBe(true);

    const settings = await adminServer.updateAdminPlatformSettings(
      { session_timeout_days: 21, renewal_reminder_days: 20 },
      "Platform Super Admin"
    );
    expect(settings.session_timeout_days).toBe(21);
    const loadedSettings = await adminServer.getAdminPlatformSettings();
    expect(loadedSettings.session_timeout_days).toBe(21);

    const overview = await adminServer.getAdminOverview();
    expect(overview.metrics.totalBusinesses).toBe(1);
    expect(overview.metrics.totalFeesCollected).toBe(6998);

    const exported = await exportServer.generatePlatformExport({
      actorUserId: null,
      actorName: "Platform Super Admin",
      module: "businesses",
      format: "csv",
    });
    expect(exported.recordCount).toBe(1);
    const logs = await exportServer.listExportLogs({ scope: "platform", limit: 10 });
    expect(logs).toHaveLength(1);
    expect(logs[0].module).toBe("businesses");
  }, 15_000);
});
