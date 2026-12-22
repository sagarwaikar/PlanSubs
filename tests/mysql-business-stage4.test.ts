import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

function createStage4PrismaMock() {
  const businesses = new Map<string, Record<string, unknown>>();
  const saasPlans = new Map<string, Record<string, unknown>>();
  const saasSubscriptions: Array<Record<string, unknown>> = [];
  const membershipPlans = new Map<string, Record<string, unknown>>();
  const members = new Map<string, Record<string, unknown>>();
  const memberships = new Map<string, Record<string, unknown>>();
  const memberPayments: Array<Record<string, unknown>> = [];
  const membershipPauses = new Map<string, Record<string, unknown>>();
  const memberFollowups = new Map<string, Record<string, unknown>>();
  const messageTemplates = new Map<string, Record<string, unknown>>();
  const locationAudits: Array<Record<string, unknown>> = [];
  const activityLogs: Array<Record<string, unknown>> = [];

  saasPlans.set("saas-starter", {
    id: "saas-starter",
    name: "Starter",
    maxMembers: 2,
    isActive: true,
  });

  businesses.set("biz-a", {
    id: "biz-a",
    businessCode: "WAI-BIZA",
    name: "Iron Pulse Gym",
    ownerName: "Owner A",
    category: "gym",
    phone: "9876543210",
    email: "a@iron.in",
    address: "Pune",
    upiId: "iron@upi",
    upiName: "Iron Pulse",
    upiQrUrl: null,
    businessDescription: null,
    logoUrl: null,
    instagramUrl: null,
    facebookUrl: null,
    googleBusinessUrl: null,
    brandTheme: null,
    timezone: "Asia/Kolkata",
    attendanceEnabled: true,
    qrAttendanceEnabled: true,
    manualAttendanceEnabled: true,
    attendanceQrToken: "qr-a",
    attendanceLatitude: null,
    attendanceLongitude: null,
    attendanceLocationAccuracyM: null,
    attendanceLocationUpdatedAt: null,
    attendanceLocationAddress: null,
    membershipPauseEnabled: true,
    membershipPauseSettings: {
      enabled: true,
      max_days_per_pause: 30,
      max_total_days_per_membership: 60,
      max_pauses_per_membership: 2,
      reason_required: true,
    },
    gracePeriodEnabled: true,
    gracePeriodEnabledAt: null,
    gracePeriodDays: 3,
    accountStatus: "active",
    accountLifecycleStatus: "active",
    subscriptionPlan: "Starter",
    subscriptionStartDate: new Date("2026-01-01T00:00:00Z"),
    subscriptionEndDate: new Date("2099-12-31T00:00:00Z"),
    subscriptionStatus: "active",
    memberLimitOverride: null,
  });

  businesses.set("biz-b", {
    ...businesses.get("biz-a")!,
    id: "biz-b",
    businessCode: "WAI-BIZB",
    name: "Other Gym",
  });

  const client = {
    $queryRawUnsafe: vi.fn(async () => []),
    business: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const b = businesses.get(where.id);
        return b ? { ...b } : null;
      }),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const b = businesses.get(where.id);
          if (!b) throw new Error("Business not found");
          Object.assign(b, data);
          return { ...b };
        }
      ),
    },
    saasPlan: {
      findMany: vi.fn(async () => Array.from(saasPlans.values())),
    },
    saasSubscription: {
      findFirst: vi.fn(async ({ where }: { where: { businessId: string } }) =>
        saasSubscriptions.find((s) => s.businessId === where.businessId) ?? null
      ),
      findMany: vi.fn(async ({ where }: { where: { businessId: { in: string[] } } }) =>
        saasSubscriptions.filter((s) => where.businessId.in.includes(String(s.businessId)))
      ),
    },
    membershipPlan: {
      findMany: vi.fn(async ({ where }: { where: { businessId: string } }) =>
        Array.from(membershipPlans.values()).filter((p) => p.businessId === where.businessId)
      ),
      findFirst: vi.fn(
        async ({
          where,
        }: {
          where: { id: string; businessId: string; isActive?: boolean };
        }) => {
          const p = membershipPlans.get(where.id);
          if (!p || p.businessId !== where.businessId) return null;
          if (where.isActive !== undefined && p.isActive !== where.isActive) return null;
          return { ...p };
        }
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row: Record<string, unknown> = { ...data, createdAt: new Date() };
        membershipPlans.set(String(row.id), row);
        return { ...row };
      }),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const p = membershipPlans.get(where.id);
          if (!p) throw new Error("Plan not found");
          Object.assign(p, data);
          return { ...p };
        }
      ),
    },
    member: {
      count: vi.fn(
        async ({
          where,
        }: {
          where: { businessId: string; lifecycleStatus?: { not: string } };
        }) =>
          Array.from(members.values()).filter(
            (m) =>
              m.businessId === where.businessId &&
              (!where.lifecycleStatus?.not || m.lifecycleStatus !== where.lifecycleStatus.not)
          ).length
      ),
      groupBy: vi.fn(
        async ({
          where,
        }: {
          where: { businessId: { in: string[] }; lifecycleStatus: { not: string } };
        }) => {
          const counts = new Map<string, number>();
          for (const m of members.values()) {
            const bid = String(m.businessId);
            if (!where.businessId.in.includes(bid)) continue;
            if (m.lifecycleStatus === where.lifecycleStatus.not) continue;
            counts.set(bid, (counts.get(bid) ?? 0) + 1);
          }
          return Array.from(counts.entries()).map(([businessId, c]) => ({
            businessId,
            _count: { _all: c },
          }));
        }
      ),
      findMany: vi.fn(async ({ where }: { where: { businessId: string } }) =>
        Array.from(members.values())
          .filter((m) => m.businessId === where.businessId)
          .sort((a, b) => (b.createdAt as Date).getTime() - (a.createdAt as Date).getTime())
      ),
      findFirst: vi.fn(async ({ where }: { where: { id: string; businessId: string } }) => {
        const m = members.get(where.id);
        return m && m.businessId === where.businessId ? { ...m } : null;
      }),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row: Record<string, unknown> = {
          ...data,
          photoUrl: null,
          photoStoragePath: null,
          archivedAt: null,
          archivedByName: null,
          importJobId: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        members.set(String(row.id), row);
        return { ...row };
      }),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const m = members.get(where.id);
          if (!m) throw new Error("Member not found");
          Object.assign(m, data, { updatedAt: new Date() });
          return { ...m };
        }
      ),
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
          Object.assign(m, data, { updatedAt: new Date() });
          return { count: 1 };
        }
      ),
    },
    membership: {
      findMany: vi.fn(async ({ where }: { where: { businessId: string } }) =>
        Array.from(memberships.values())
          .filter((ms) => ms.businessId === where.businessId)
          .sort((a, b) => (b.createdAt as Date).getTime() - (a.createdAt as Date).getTime())
      ),
      findFirst: vi.fn(
        async ({
          where,
        }: {
          where: { id?: string; memberId?: string; businessId: string };
        }) => {
          const list = Array.from(memberships.values())
            .filter((ms) => {
              if (where.id && ms.id !== where.id) return false;
              if (where.memberId && ms.memberId !== where.memberId) return false;
              return ms.businessId === where.businessId;
            })
            .sort((a, b) => (b.createdAt as Date).getTime() - (a.createdAt as Date).getTime());
          return list[0] ? { ...list[0] } : null;
        }
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row: Record<string, unknown> = {
          ...data,
          renewedIntoId: null,
          dataSource: "manual",
          importJobId: null,
          createdAt: new Date(),
        };
        memberships.set(String(row.id), row);
        return { ...row };
      }),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const ms = memberships.get(where.id);
          if (!ms) throw new Error("Membership not found");
          Object.assign(ms, data);
          return { ...ms };
        }
      ),
    },
    memberPayment: {
      findMany: vi.fn(async ({ where }: { where: { businessId: string } }) =>
        memberPayments.filter((p) => p.businessId === where.businessId)
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = {
          ...data,
          dataSource: "manual",
          importJobId: null,
          paidAt: new Date(),
        };
        memberPayments.unshift(row);
        return { ...row };
      }),
    },
    membershipPause: {
      findMany: vi.fn(
        async ({
          where,
        }: {
          where: { businessId: string; memberId?: string; membershipId?: string; status?: string };
        }) =>
          Array.from(membershipPauses.values()).filter((p) => {
            if (p.businessId !== where.businessId) return false;
            if (where.memberId && p.memberId !== where.memberId) return false;
            if (where.membershipId && p.membershipId !== where.membershipId) return false;
            if (where.status && p.status !== where.status) return false;
            return true;
          })
      ),
      findFirst: vi.fn(
        async ({
          where,
        }: {
          where: { businessId: string; memberId: string; membershipId?: string; status: string };
        }) => {
          const found = Array.from(membershipPauses.values()).find(
            (p) =>
              p.businessId === where.businessId &&
              p.memberId === where.memberId &&
              (!where.membershipId || p.membershipId === where.membershipId) &&
              p.status === where.status
          );
          return found ? { ...found } : null;
        }
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        for (const p of membershipPauses.values()) {
          if (
            data.activePauseMembershipId &&
            p.activePauseMembershipId === data.activePauseMembershipId
          ) {
            throw Object.assign(new Error("Duplicate active pause"), { code: "P2002" });
          }
        }
        const row: Record<string, unknown> = { ...data, pausedDays: null, actualResumeDate: null, adjustedEndDate: null, adjustedGraceUntilDate: null, resumedByUserId: null, resumedByName: null, resumedAt: null, createdAt: new Date() };
        membershipPauses.set(String(row.id), row);
        return { ...row };
      }),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const p = membershipPauses.get(where.id);
          if (!p) throw new Error("Pause not found");
          Object.assign(p, data);
          return { ...p };
        }
      ),
    },
    memberFollowup: {
      findMany: vi.fn(async ({ where }: { where: { businessId: string } }) =>
        Array.from(memberFollowups.values()).filter((f) => f.businessId === where.businessId)
      ),
      findFirst: vi.fn(
        async ({ where }: { where: { id: string; memberId: string; businessId: string } }) => {
          const f = memberFollowups.get(where.id);
          return f && f.memberId === where.memberId && f.businessId === where.businessId
            ? { ...f }
            : null;
        }
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row: Record<string, unknown> = { ...data, createdAt: new Date(), updatedAt: new Date() };
        memberFollowups.set(String(row.id), row);
        return { ...row };
      }),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const f = memberFollowups.get(where.id);
          if (!f) throw new Error("Followup not found");
          Object.assign(f, data, { updatedAt: new Date() });
          return { ...f };
        }
      ),
    },
    messageTemplate: {
      findMany: vi.fn(async ({ where }: { where: { businessId: string } }) =>
        Array.from(messageTemplates.values()).filter((t) => t.businessId === where.businessId)
      ),
      findFirst: vi.fn(
        async ({
          where,
        }: {
          where: { id?: string; templateKey?: string; businessId: string };
        }) => {
          for (const t of messageTemplates.values()) {
            if (t.businessId !== where.businessId) continue;
            if (where.id && t.id === where.id) return { ...t };
            if (where.templateKey && t.templateKey === where.templateKey) return { ...t };
          }
          return null;
        }
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { ...data };
        messageTemplates.set(String(row.id), row);
        return { ...row };
      }),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const t = messageTemplates.get(where.id);
          if (!t) throw new Error("Template not found");
          Object.assign(t, data);
          return { ...t };
        }
      ),
    },
    businessLocationAudit: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        locationAudits.unshift(data);
        return data;
      }),
    },
    activityLog: {
      findMany: vi.fn(async ({ where }: { where: { businessId: string } }) =>
        activityLogs.filter((l) => l.businessId === where.businessId)
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { ...data, createdAt: new Date() };
        activityLogs.unshift(row);
        return row;
      }),
    },
    $transaction: vi.fn(async (arg: unknown) => {
      if (typeof arg === "function") {
        return (arg as (tx: unknown) => Promise<unknown>)(client);
      }
      if (Array.isArray(arg)) return Promise.all(arg);
      return arg;
    }),
  };

  return {
    client,
    businesses,
    membershipPlans,
    members,
    memberships,
    memberPayments,
    membershipPauses,
    locationAudits,
  };
}

let activePrismaMock: ReturnType<typeof createStage4PrismaMock>;

vi.mock("@/lib/db", () => ({
  isMysqlConfigured: vi.fn(() => Boolean(process.env.DATABASE_URL?.startsWith("mysql://"))),
  getPrismaClient: vi.fn(() =>
    process.env.DATABASE_URL?.startsWith("mysql://") ? activePrismaMock.client : null
  ),
  requirePrismaClient: vi.fn(() => activePrismaMock.client),
}));

vi.mock("@/lib/supabase/auth", () => ({
  requireApiRole: vi.fn(async () => ({
    context: {
      userId: "user-a",
      email: "owner@iron.in",
      fullName: "Owner A",
      role: "business_admin",
      businessId: "biz-a",
      businessName: "Iron Pulse Gym",
      accountStatus: "active",
      accountLifecycleStatus: "active",
      subscriptionStatus: "active",
      subscriptionStartDate: "2026-01-01",
      subscriptionEndDate: "2099-12-31",
      business: {
        id: "biz-a",
        name: "Iron Pulse Gym",
        category: "gym",
        phone: "9876543210",
        email: "a@iron.in",
        address: "Pune",
        upi_id: "iron@upi",
        upi_name: "Iron Pulse",
        status: "active",
        currency: "INR",
        timezone: "Asia/Kolkata",
        attendance_enabled: true,
        qr_attendance_enabled: true,
        manual_attendance_enabled: true,
        membership_pause_enabled: true,
        membership_pause_settings: {
          enabled: true,
          max_days_per_pause: 30,
          max_total_days_per_membership: 60,
          max_pauses_per_membership: 2,
          reason_required: true,
        },
        grace_period_enabled: true,
        grace_period_days: 3,
        current_plan_name: "Starter",
        member_limit_override: null,
        created_at: "2026-01-01T00:00:00.000Z",
      },
    },
    response: null,
  })),
}));

describe("Stage 4 – Business Core (Members, Plans, Payments, Renewals, Pause & Photos) on MySQL", () => {
  const originalDbUrl = process.env.DATABASE_URL;
  const originalUploadDir = process.env.MEMSUBS_UPLOAD_DIR;
  let tempUploadDir: string;

  beforeEach(async () => {
    vi.clearAllMocks();
    activePrismaMock = createStage4PrismaMock();
    process.env.DATABASE_URL = "mysql://user:pass@127.0.0.1:3306/memsubs_test";
    tempUploadDir = await fs.mkdtemp(path.join(os.tmpdir(), "memsubs-photos-"));
    process.env.MEMSUBS_UPLOAD_DIR = tempUploadDir;
  });

  afterEach(async () => {
    if (originalDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalDbUrl;
    if (originalUploadDir === undefined) delete process.env.MEMSUBS_UPLOAD_DIR;
    else process.env.MEMSUBS_UPLOAD_DIR = originalUploadDir;
    await fs.rm(tempUploadDir, { recursive: true, force: true }).catch(() => undefined);
  });

  it("saves business profile + GPS location audits and manages membership plans & default templates", async () => {
    const bizServer = await import("@/lib/mysql-business-server");

    const upd = await bizServer.mysqlUpdateBusinessProfile({
      businessId: "biz-a",
      actorUserId: "user-a",
      actorName: "Owner A",
      businessUpdate: {
        attendance_latitude: 18.52043,
        attendance_longitude: 73.856743,
        attendance_location_accuracy_m: 12.5,
        attendance_location_updated_at: new Date().toISOString(),
        attendance_location_address: "Pune Gym",
      },
    });
    expect(upd.ok).toBe(true);
    if (!upd.ok) return;
    expect(upd.business.attendance_latitude).toBe(18.52043);
    expect(activePrismaMock.locationAudits).toHaveLength(1);

    const savedPlan = await bizServer.mysqlSaveMembershipPlan({
      businessId: "biz-a",
      actorName: "Owner A",
      name: "Monthly Unlimited",
      durationDays: 30,
      price: 1500,
      gracePeriodDays: 3,
    });
    expect(savedPlan.ok).toBe(true);

    const snapshot = await bizServer.mysqlGetBusinessMembersSnapshot("biz-a", null);
    expect(snapshot?.plans).toHaveLength(1);
    expect(snapshot?.templates.length).toBe(4);
  });

  it("enforces FOR UPDATE capacity limit on member create/restore and maintains tenant isolation", async () => {
    const bizServer = await import("@/lib/mysql-business-server");

    const planRes = await bizServer.mysqlSaveMembershipPlan({
      businessId: "biz-a",
      actorName: "Owner A",
      name: "Monthly",
      durationDays: 30,
      price: 2000,
    });
    expect(planRes.ok).toBe(true);
    if (!planRes.ok) return;
    const planId = planRes.plan.id;

    // Limit for Starter = 2 members
    const m1 = await bizServer.mysqlCreateBusinessMember({
      businessId: "biz-a",
      actorName: "Owner A",
      business: undefined,
      fullName: "Member One",
      phone: "9000000001",
      email: null,
      gender: "male",
      dateOfBirth: null,
      bloodGroup: null,
      address: null,
      city: null,
      emergencyContactName: null,
      emergencyContactPhone: null,
      notes: null,
      planId,
      discount: 0,
      paidInput: 1000,
      paymentMode: "upi",
      timezone: "Asia/Kolkata",
    });
    const m2 = await bizServer.mysqlCreateBusinessMember({
      businessId: "biz-a",
      actorName: "Owner A",
      business: undefined,
      fullName: "Member Two",
      phone: "9000000002",
      email: null,
      gender: "female",
      dateOfBirth: null,
      bloodGroup: null,
      address: null,
      city: null,
      emergencyContactName: null,
      emergencyContactPhone: null,
      notes: null,
      planId,
      discount: 0,
      paidInput: 2000,
      paymentMode: "cash",
      timezone: "Asia/Kolkata",
    });
    expect(m1.ok && m2.ok).toBe(true);
    expect(activePrismaMock.client.$queryRawUnsafe).toHaveBeenCalled();

    // 3rd member rejected at 100% capacity
    const m3Blocked = await bizServer.mysqlCreateBusinessMember({
      businessId: "biz-a",
      actorName: "Owner A",
      business: undefined,
      fullName: "Member Three",
      phone: "9000000003",
      email: null,
      gender: null,
      dateOfBirth: null,
      bloodGroup: null,
      address: null,
      city: null,
      emergencyContactName: null,
      emergencyContactPhone: null,
      notes: null,
      planId,
      discount: 0,
      paidInput: 0,
      paymentMode: "upi",
      timezone: "Asia/Kolkata",
    });
    expect(m3Blocked.ok).toBe(false);
    if (!m3Blocked.ok && "code" in m3Blocked) expect(m3Blocked.code).toBe("MEMBER_CAPACITY_REACHED");

    // Archive Member One -> frees a slot -> Member Three succeeds -> Restore Member One blocked!
    if (!m1.ok) return;
    const archived = await bizServer.mysqlArchiveBusinessMember({
      businessId: "biz-a",
      memberId: m1.memberId,
      actorName: "Owner A",
      capacityHint: { subscription_plan: "Starter" },
    });
    expect(archived.ok).toBe(true);
    if (archived.ok) expect(archived.capacity.member_count).toBe(1);

    const m3Allowed = await bizServer.mysqlCreateBusinessMember({
      businessId: "biz-a",
      actorName: "Owner A",
      business: undefined,
      fullName: "Member Three",
      phone: "9000000003",
      email: null,
      gender: null,
      dateOfBirth: null,
      bloodGroup: null,
      address: null,
      city: null,
      emergencyContactName: null,
      emergencyContactPhone: null,
      notes: null,
      planId,
      discount: 0,
      paidInput: 500,
      paymentMode: "upi",
      timezone: "Asia/Kolkata",
    });
    expect(m3Allowed.ok).toBe(true);

    const restoreBlocked = await bizServer.mysqlRestoreBusinessMember({
      businessId: "biz-a",
      memberId: m1.memberId,
    });
    expect(restoreBlocked.ok).toBe(false);
    if (!restoreBlocked.ok) expect(restoreBlocked.statusCode).toBe(403);

    // Tenant isolation: biz-b cannot archive or update biz-a's member
    const crossTenantArchive = await bizServer.mysqlArchiveBusinessMember({
      businessId: "biz-b",
      memberId: m1.memberId,
      actorName: "Attacker",
      capacityHint: {},
    });
    expect(crossTenantArchive.ok).toBe(false);
    if (!crossTenantArchive.ok) expect(crossTenantArchive.statusCode).toBe(404);
  });

  it("handles partial payments, non-destructive renewals, and membership pause/resume atomically", async () => {
    const bizServer = await import("@/lib/mysql-business-server");
    const { differenceInIsoDays } = await import("@/lib/membership-pause");

    const planRes = await bizServer.mysqlSaveMembershipPlan({
      businessId: "biz-a",
      actorName: "Owner A",
      name: "Quarterly",
      durationDays: 90,
      price: 4500,
    });
    expect(planRes.ok).toBe(true);
    if (!planRes.ok) return;

    const created = await bizServer.mysqlCreateBusinessMember({
      businessId: "biz-a",
      actorName: "Owner A",
      business: undefined,
      fullName: "Rohan Das",
      phone: "9000000010",
      email: null,
      gender: "male",
      dateOfBirth: null,
      bloodGroup: null,
      address: null,
      city: null,
      emergencyContactName: null,
      emergencyContactPhone: null,
      notes: null,
      planId: planRes.plan.id,
      discount: 500,
      paidInput: 2000,
      paymentMode: "upi",
      timezone: "Asia/Kolkata",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    // Reject overpayment beyond 2000 balance
    const overpay = await bizServer.mysqlPerformMemberOperation({
      businessId: "biz-a",
      memberId: created.memberId,
      actorUserId: "user-a",
      actorName: "Owner A",
      business: undefined,
      body: {
        operation: "record_payment",
        membershipId: created.membershipId,
        amount: 2500,
        paymentMode: "cash",
      },
    });
    expect(overpay.ok).toBe(false);

    // Clear balance cleanly
    const payBalance = await bizServer.mysqlPerformMemberOperation({
      businessId: "biz-a",
      memberId: created.memberId,
      actorUserId: "user-a",
      actorName: "Owner A",
      business: undefined,
      body: {
        operation: "record_payment",
        membershipId: created.membershipId,
        amount: 2000,
        paymentMode: "cash",
      },
    });
    expect(payBalance.ok).toBe(true);
    expect(Number(activePrismaMock.memberships.get(created.membershipId)!.balanceAmount)).toBe(0);

    // Pause membership -> blocks renewal -> Resume extends dates & clears activePauseMembershipId
    const today = new Date().toISOString().slice(0, 10);
    const pauseRes = await bizServer.mysqlStartMembershipPause({
      businessId: "biz-a",
      memberId: created.memberId,
      membershipId: created.membershipId,
      pauseStartDate: today,
      expectedResumeDate: null,
      reason: "Out of station",
      actorUserId: "user-a",
      actorName: "Owner A",
    });
    expect(pauseRes.ok).toBe(true);
    expect(activePrismaMock.memberships.get(created.membershipId)!.status).toBe("paused");

    const renewWhilePaused = await bizServer.mysqlPerformMemberOperation({
      businessId: "biz-a",
      memberId: created.memberId,
      actorUserId: "user-a",
      actorName: "Owner A",
      business: undefined,
      body: { operation: "renewal", planId: planRes.plan.id, paidAmount: 4500 },
    });
    expect(renewWhilePaused.ok).toBe(false);
    if (!renewWhilePaused.ok) expect(renewWhilePaused.statusCode).toBe(409);

    const origEnd = (activePrismaMock.memberships.get(created.membershipId)!.endDate as Date)
      .toISOString()
      .slice(0, 10);
    const laterDate = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    const resumeRes = await bizServer.mysqlResumeMembershipPause({
      businessId: "biz-a",
      memberId: created.memberId,
      membershipId: created.membershipId,
      resumeDate: laterDate,
      actorUserId: "user-a",
      actorName: "Owner A",
    });
    expect(resumeRes.ok).toBe(true);
    const updatedEnd = (activePrismaMock.memberships.get(created.membershipId)!.endDate as Date)
      .toISOString()
      .slice(0, 10);
    expect(differenceInIsoDays(origEnd, updatedEnd)).toBe(5);
    expect(Array.from(activePrismaMock.membershipPauses.values())[0].activePauseMembershipId).toBeNull();

    // Renew non-destructively after resume
    const renewed = await bizServer.mysqlPerformMemberOperation({
      businessId: "biz-a",
      memberId: created.memberId,
      actorUserId: "user-a",
      actorName: "Owner A",
      business: undefined,
      body: { operation: "renewal", planId: planRes.plan.id, paidAmount: 4500 },
    });
    expect(renewed.ok).toBe(true);
    expect(activePrismaMock.memberships.get(created.membershipId)!.status).toBe("renewed");
    expect(activePrismaMock.memberships.size).toBe(2);
    expect(activePrismaMock.memberPayments).toHaveLength(3);
  });

  it("uploads, streams, and deletes member photos securely on private disk storage", async () => {
    const bizServer = await import("@/lib/mysql-business-server");
    const photoRoute = await import("@/app/api/business/members/[id]/photo/route");

    const planRes = await bizServer.mysqlSaveMembershipPlan({
      businessId: "biz-a",
      actorName: "Owner A",
      name: "Basic",
      durationDays: 30,
      price: 1000,
    });
    expect(planRes.ok).toBe(true);
    if (!planRes.ok) return;

    const created = await bizServer.mysqlCreateBusinessMember({
      businessId: "biz-a",
      actorName: "Owner A",
      business: undefined,
      fullName: "Photo Member",
      phone: "9000000099",
      email: null,
      gender: null,
      dateOfBirth: null,
      bloodGroup: null,
      address: null,
      city: null,
      emergencyContactName: null,
      emergencyContactPhone: null,
      notes: null,
      planId: planRes.plan.id,
      discount: 0,
      paidInput: 1000,
      paymentMode: "upi",
      timezone: "Asia/Kolkata",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    // Minimal valid 1x1 PNG (complete IHDR + IDAT + IEND chunks)
    const pngBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
      0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
      0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
      0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
      0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
      0x42, 0x60, 0x82,
    ]);
    const form = new FormData();
    form.append("photo", new File([pngBytes], "avatar.png", { type: "image/png" }));

    const uploadRes = await photoRoute.POST(
      new NextRequest(`http://localhost:3000/api/business/members/${created.memberId}/photo`, {
        method: "POST",
        headers: { host: "localhost:3000", origin: "http://localhost:3000" },
        body: form,
      }),
      { params: Promise.resolve({ id: created.memberId }) } as never
    );
    expect(uploadRes).toBeDefined();
    expect(uploadRes!.status).toBe(200);

    const savedStoragePath = String(
      activePrismaMock.members.get(created.memberId)!.photoStoragePath
    );
    expect(savedStoragePath.startsWith(`biz-a/${created.memberId}/`)).toBe(true);

    const getRes = await photoRoute.GET(
      new NextRequest(`http://localhost:3000/api/business/members/${created.memberId}/photo`),
      { params: Promise.resolve({ id: created.memberId }) } as never
    );
    expect(getRes).toBeDefined();
    expect(getRes!.status).toBe(200);
    expect(["image/jpeg", "image/png"]).toContain(getRes!.headers.get("Content-Type"));
    expect(getRes!.headers.get("X-Content-Type-Options")).toBe("nosniff");
    const streamedBytes = new Uint8Array(await getRes!.arrayBuffer());
    expect(streamedBytes.byteLength).toBeGreaterThan(0);

    const delRes = await photoRoute.DELETE(
      new NextRequest(`http://localhost:3000/api/business/members/${created.memberId}/photo`, {
        method: "DELETE",
        headers: { host: "localhost:3000", origin: "http://localhost:3000" },
      }),
      { params: Promise.resolve({ id: created.memberId }) } as never
    );
    expect(delRes).toBeDefined();
    expect(delRes!.status).toBe(200);
    expect(activePrismaMock.members.get(created.memberId)!.photoStoragePath).toBeNull();
  });
});
