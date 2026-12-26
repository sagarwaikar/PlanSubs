import { describe, it, expect, vi, beforeEach } from "vitest";
import crypto from "node:crypto";

vi.mock("server-only", () => ({}));

function matchWhere(row: Record<string, unknown>, where?: Record<string, unknown>): boolean {
  if (!where) return true;
  for (const [k, cond] of Object.entries(where)) {
    if (cond === undefined) continue;
    if (k === "AND" && Array.isArray(cond)) {
      if (!cond.every((sub) => matchWhere(row, sub as Record<string, unknown>))) return false;
      continue;
    }
    if (k === "OR" && Array.isArray(cond)) {
      if (!cond.some((sub) => matchWhere(row, sub as Record<string, unknown>))) return false;
      continue;
    }
    const val = row[k];
    if (cond !== null && typeof cond === "object" && !(cond instanceof Date)) {
      const obj = cond as Record<string, unknown>;
      if ("in" in obj && Array.isArray(obj.in)) {
        if (!obj.in.includes(val)) return false;
        continue;
      }
      if ("not" in obj) {
        if (val === obj.not) return false;
        continue;
      }
      if ("lt" in obj && val instanceof Date && obj.lt instanceof Date) {
        if (!(val.getTime() < obj.lt.getTime())) return false;
        continue;
      }
      if ("gte" in obj && val instanceof Date && obj.gte instanceof Date) {
        if (!(val.getTime() >= obj.gte.getTime())) return false;
        continue;
      }
      if ("lte" in obj && val instanceof Date && obj.lte instanceof Date) {
        if (!(val.getTime() <= obj.lte.getTime())) return false;
        continue;
      }
      if ("notIn" in obj && Array.isArray(obj.notIn)) {
        if (obj.notIn.includes(val)) return false;
        continue;
      }
    }
    if (cond instanceof Date && val instanceof Date) {
      if (cond.getTime() !== val.getTime()) return false;
      continue;
    }
    if (val !== cond) return false;
  }
  return true;
}

function createStage5PrismaMock() {
  const businesses = new Map<string, Record<string, unknown>>();
  const saasPlans = new Map<string, Record<string, unknown>>();
  const saasSubscriptions: Array<Record<string, unknown>> = [];
  const saasPayments: Array<Record<string, unknown>> = [];
  const membershipPlans = new Map<string, Record<string, unknown>>();
  const members = new Map<string, Record<string, unknown>>();
  const memberships = new Map<string, Record<string, unknown>>();
  const memberPayments: Array<Record<string, unknown>> = [];
  const leads = new Map<string, Record<string, unknown>>();
  const publicEnquirySubmissions: Array<Record<string, unknown>> = [];
  const memberAttendances = new Map<string, Record<string, unknown>>();
  const memberAttendanceAuditLogs: Array<Record<string, unknown>> = [];
  const importJobs = new Map<string, Record<string, unknown>>();
  const notifications = new Map<string, Record<string, unknown>>();
  const exportLogs: Array<Record<string, unknown>> = [];
  const platformSettings = new Map<string, Record<string, unknown>>();
  const rateLimits: Array<Record<string, unknown>> = [];
  const activityLogs: Array<Record<string, unknown>> = [];

  saasPlans.set("saas-starter", {
    id: "saas-starter",
    name: "Starter",
    maxMembers: 3,
    isActive: true,
  });

  platformSettings.set("general_settings", {
    key: "general_settings",
    value: {
      platform_name: "MemSubs",
      renewal_reminder_days: 15,
    },
  });

  const soonDate = new Date(Date.now() + 2 * 86_400_000);
  const futureDate = new Date(Date.now() + 30 * 86_400_000);
  const pastDate = new Date(Date.now() - 10 * 86_400_000);

  businesses.set("biz-a", {
    id: "biz-a",
    businessCode: "WAI-BIZA",
    name: "Apex Gym",
    ownerName: "Owner A",
    category: "gym",
    phone: "9876543210",
    email: "owner@apex.in",
    address: "Pune Main Road",
    city: "Pune",
    state: "Maharashtra",
    country: "India",
    publicEnquirySlug: "apex-gym",
    publicEnquiryEnabled: true,
    publicPhoneEnabled: true,
    businessDescription: "Strength & Cardio",
    publicEnquiryOptions: ["Monthly", "Personal Training"],
    logoUrl: null,
    instagramUrl: null,
    facebookUrl: null,
    googleBusinessUrl: null,
    brandTheme: null,
    timezone: "Asia/Kolkata",
    currency: "INR",
    attendanceEnabled: true,
    qrAttendanceEnabled: true,
    manualAttendanceEnabled: true,
    attendanceQrToken: "qr_token_a",
    attendanceLatitude: 18.5204,
    attendanceLongitude: 73.8567,
    attendanceLocationAccuracyM: 12,
    attendanceLocationUpdatedAt: new Date("2026-01-01T00:00:00Z"),
    attendanceLocationAddress: "Pune Gym",
    leadsManagementEnabled: true,
    membershipPauseEnabled: true,
    gracePeriodEnabled: true,
    gracePeriodEnabledAt: null,
    gracePeriodDays: 3,
    status: "active",
    accountStatus: "active",
    accountLifecycleStatus: "active",
    subscriptionPlan: "Starter",
    subscriptionStartDate: new Date("2026-01-01T00:00:00Z"),
    subscriptionEndDate: soonDate,
    subscriptionStatus: "active",
    memberLimitOverride: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
  });

  businesses.set("biz-b", {
    ...businesses.get("biz-a")!,
    id: "biz-b",
    businessCode: "WAI-BIZB",
    name: "Zen Studio",
    publicEnquirySlug: "zen-studio",
    attendanceQrToken: "qr_token_b",
    attendanceLatitude: 19.076,
    attendanceLongitude: 72.8777,
    subscriptionEndDate: futureDate,
  });

  membershipPlans.set("plan-monthly", {
    id: "plan-monthly",
    businessId: "biz-a",
    name: "Monthly Plan",
    durationDays: 30,
    price: 1500,
    description: "30 days gym access",
    isActive: true,
    createdAt: new Date("2026-01-01T00:00:00Z"),
  });

  members.set("mem-a1", {
    id: "mem-a1",
    businessId: "biz-a",
    memberCode: "MEM-101",
    fullName: "Aarav Sharma",
    phone: "9876543210",
    phoneDigits: "9876543210",
    email: "aarav@example.com",
    joinDate: pastDate,
    status: "active",
    lifecycleStatus: "active",
    notes: "",
    createdAt: pastDate,
  });

  memberships.set("ms-a1", {
    id: "ms-a1",
    businessId: "biz-a",
    memberId: "mem-a1",
    planId: "plan-monthly",
    startDate: pastDate,
    endDate: soonDate,
    graceUntilDate: soonDate,
    planFee: 1500,
    discount: 0,
    finalAmount: 1500,
    paidAmount: 1000,
    balanceAmount: 500,
    status: "active",
    actionType: "initial",
    dataSource: "manual",
    notes: "",
    createdAt: pastDate,
  });

  members.set("mem-b1", {
    id: "mem-b1",
    businessId: "biz-b",
    memberCode: "MEM-201",
    fullName: "Other Biz Member",
    phone: "9111122222",
    phoneDigits: "9111122222",
    email: null,
    joinDate: pastDate,
    status: "active",
    lifecycleStatus: "active",
    notes: "",
    createdAt: pastDate,
  });

  const client: Record<string, unknown> = {
    $queryRawUnsafe: vi.fn(async () => []),
    business: {
      findUnique: vi.fn(
        async ({
          where,
        }: {
          where: { id?: string; attendanceQrToken?: string; publicEnquirySlug?: string };
        }) => {
          for (const b of businesses.values()) {
            if (where.id && b.id === where.id) return { ...b };
            if (where.attendanceQrToken && b.attendanceQrToken === where.attendanceQrToken) {
              return { ...b };
            }
            if (where.publicEnquirySlug && b.publicEnquirySlug === where.publicEnquirySlug) {
              return { ...b };
            }
          }
          return null;
        }
      ),
      findFirst: vi.fn(async ({ where }: { where?: Record<string, unknown> }) => {
        for (const b of businesses.values()) {
          if (matchWhere(b, where)) return { ...b };
        }
        return null;
      }),
      findMany: vi.fn(async ({ where }: { where?: Record<string, unknown> } = {}) =>
        Array.from(businesses.values())
          .filter((b) => matchWhere(b, where))
          .map((b) => ({ ...b }))
      ),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const b = businesses.get(where.id);
        if (!b) throw new Error("Business not found");
        Object.assign(b, data);
        return { ...b };
      }),
    },
    saasPlan: {
      findMany: vi.fn(async () => Array.from(saasPlans.values()).map((p) => ({ ...p }))),
    },
    saasSubscription: {
      findFirst: vi.fn(
        async ({ where }: { where: { businessId: string } }) =>
          saasSubscriptions.find((s) => s.businessId === where.businessId) ?? null
      ),
      findMany: vi.fn(async ({ where }: { where?: Record<string, unknown> } = {}) =>
        saasSubscriptions.filter((s) => matchWhere(s, where))
      ),
    },
    saasPayment: {
      findMany: vi.fn(async ({ where }: { where?: Record<string, unknown> } = {}) =>
        saasPayments
          .filter((p) => matchWhere(p, where))
          .map((p) => ({
            ...p,
            business: businesses.get(String(p.businessId))
              ? { name: businesses.get(String(p.businessId))!.name }
              : null,
          }))
      ),
    },
    platformSetting: {
      findMany: vi.fn(async ({ where }: { where?: Record<string, unknown> } = {}) =>
        Array.from(platformSettings.values())
          .filter((s) => matchWhere(s, where))
          .map((s) => ({ ...s }))
      ),
    },
    membershipPlan: {
      findFirst: vi.fn(async ({ where }: { where?: Record<string, unknown> }) => {
        for (const p of membershipPlans.values()) {
          if (matchWhere(p, where)) return { ...p };
        }
        return null;
      }),
      findMany: vi.fn(async ({ where }: { where?: Record<string, unknown> } = {}) =>
        Array.from(membershipPlans.values())
          .filter((p) => matchWhere(p, where))
          .map((p) => ({ ...p }))
      ),
    },
    member: {
      findFirst: vi.fn(async ({ where }: { where?: Record<string, unknown> }) => {
        for (const m of members.values()) {
          if (matchWhere(m, where)) return { ...m };
        }
        return null;
      }),
      findMany: vi.fn(async ({ where }: { where?: Record<string, unknown> } = {}) =>
        Array.from(members.values())
          .filter((m) => matchWhere(m, where))
          .map((m) => ({ ...m }))
      ),
      count: vi.fn(async ({ where }: { where?: Record<string, unknown> } = {}) =>
        Array.from(members.values()).filter((m) => matchWhere(m, where)).length
      ),
      groupBy: vi.fn(async () => {
        const grouped = new Map<string, number>();
        for (const m of members.values()) {
          if (m.lifecycleStatus !== "archived") {
            const bid = String(m.businessId);
            grouped.set(bid, (grouped.get(bid) || 0) + 1);
          }
        }
        return Array.from(grouped.entries()).map(([businessId, count]) => ({
          businessId,
          _count: { _all: count },
        }));
      }),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row: Record<string, unknown> = { createdAt: new Date(), lifecycleStatus: "active", ...data };
        members.set(String(row.id), row);
        return { ...row };
      }),
      createMany: vi.fn(async ({ data }: { data: Array<Record<string, unknown>> }) => {
        for (const item of data) {
          const row: Record<string, unknown> = { createdAt: new Date(), lifecycleStatus: "active", ...item };
          members.set(String(row.id), row);
        }
        return { count: data.length };
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const m = members.get(where.id);
        if (!m) throw new Error("Member not found");
        Object.assign(m, data);
        return { ...m };
      }),
    },
    membership: {
      findFirst: vi.fn(async ({ where }: { where?: Record<string, unknown> }) => {
        const list = Array.from(memberships.values()).filter((ms) => matchWhere(ms, where));
        list.sort((a, b) => new Date(String(b.createdAt)).getTime() - new Date(String(a.createdAt)).getTime());
        return list[0] ? { ...list[0] } : null;
      }),
      findMany: vi.fn(async ({ where }: { where?: Record<string, unknown> } = {}) =>
        Array.from(memberships.values())
          .filter((ms) => matchWhere(ms, where))
          .map((ms) => ({
            ...ms,
            plan: membershipPlans.get(String(ms.planId))
              ? { name: membershipPlans.get(String(ms.planId))!.name }
              : null,
          }))
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row: Record<string, unknown> = { createdAt: new Date(), ...data };
        memberships.set(String(row.id), row);
        return { ...row };
      }),
      createMany: vi.fn(async ({ data }: { data: Array<Record<string, unknown>> }) => {
        for (const item of data) {
          const row: Record<string, unknown> = { createdAt: new Date(), ...item };
          memberships.set(String(row.id), row);
        }
        return { count: data.length };
      }),
    },
    memberPayment: {
      findMany: vi.fn(async ({ where }: { where?: Record<string, unknown> } = {}) =>
        memberPayments
          .filter((p) => matchWhere(p, where))
          .map((p) => {
            const mem = members.get(String(p.memberId));
            const ms = memberships.get(String(p.membershipId));
            const plan = ms ? membershipPlans.get(String(ms.planId)) : undefined;
            return {
              ...p,
              member: mem ? { fullName: mem.fullName } : null,
              membership: ms ? { plan: plan ? { name: plan.name } : null } : null,
            };
          })
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: crypto.randomUUID(), createdAt: new Date(), ...data };
        memberPayments.push(row);
        return { ...row };
      }),
      createMany: vi.fn(async ({ data }: { data: Array<Record<string, unknown>> }) => {
        for (const item of data) {
          memberPayments.push({ createdAt: new Date(), ...item });
        }
        return { count: data.length };
      }),
    },
    lead: {
      findFirst: vi.fn(async ({ where }: { where?: Record<string, unknown> }) => {
        for (const l of leads.values()) {
          if (matchWhere(l, where)) return { ...l };
        }
        return null;
      }),
      findMany: vi.fn(async ({ where }: { where?: Record<string, unknown> } = {}) =>
        Array.from(leads.values())
          .filter((l) => matchWhere(l, where))
          .map((l) => ({ ...l }))
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: data.id || crypto.randomUUID(), createdAt: new Date(), ...data };
        leads.set(String(row.id), row);
        return { ...row };
      }),
      createMany: vi.fn(async ({ data }: { data: Array<Record<string, unknown>> }) => {
        for (const item of data) {
          const row: Record<string, unknown> = { createdAt: new Date(), ...item };
          leads.set(String(row.id), row);
        }
        return { count: data.length };
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const l = leads.get(where.id);
        if (!l) throw new Error("Lead not found");
        const nextData = { ...data };
        if (
          nextData.interestedPlan &&
          typeof nextData.interestedPlan === "object" &&
          "connect" in (nextData.interestedPlan as Record<string, unknown>)
        ) {
          nextData.interestedPlanId = (
            (nextData.interestedPlan as { connect: { id: string } }).connect
          ).id;
          delete nextData.interestedPlan;
        }
        Object.assign(l, nextData);
        return { ...l };
      }),
    },
    publicEnquirySubmission: {
      count: vi.fn(async ({ where }: { where?: Record<string, unknown> } = {}) =>
        publicEnquirySubmissions.filter((s) => matchWhere(s, where)).length
      ),
      findFirst: vi.fn(async ({ where }: { where?: Record<string, unknown> }) => {
        const match = publicEnquirySubmissions.find((s) => matchWhere(s, where));
        return match ? { ...match } : null;
      }),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: crypto.randomUUID(), createdAt: new Date(), ...data };
        publicEnquirySubmissions.push(row);
        return { ...row };
      }),
    },
    memberAttendance: {
      findFirst: vi.fn(async ({ where }: { where?: Record<string, unknown> }) => {
        for (const a of memberAttendances.values()) {
          if (matchWhere(a, where)) return { ...a };
        }
        return null;
      }),
      findMany: vi.fn(async ({ where }: { where?: Record<string, unknown> } = {}) =>
        Array.from(memberAttendances.values())
          .filter((a) => matchWhere(a, where))
          .map((a) => {
            const mem = members.get(String(a.memberId));
            return {
              ...a,
              member: mem
                ? { fullName: mem.fullName, memberCode: mem.memberCode, phone: mem.phone }
                : null,
            };
          })
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        for (const existing of memberAttendances.values()) {
          if (
            existing.businessId === data.businessId &&
            existing.memberId === data.memberId &&
            existing.attendanceDate instanceof Date &&
            data.attendanceDate instanceof Date &&
            existing.attendanceDate.getTime() === data.attendanceDate.getTime()
          ) {
            const err = new Error("Unique constraint failed") as Error & { code: string };
            err.code = "P2002";
            throw err;
          }
        }
        const row = { id: data.id || crypto.randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
        memberAttendances.set(String(row.id), row);
        return { ...row };
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const a = memberAttendances.get(where.id);
        if (!a) throw new Error("Attendance not found");
        Object.assign(a, data);
        return { ...a };
      }),
    },
    memberAttendanceAuditLog: {
      findMany: vi.fn(async ({ where }: { where?: Record<string, unknown> } = {}) =>
        memberAttendanceAuditLogs
          .filter((l) => matchWhere(l, where))
          .map((l) => ({ ...l }))
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: data.id || crypto.randomUUID(), createdAt: new Date(), ...data };
        memberAttendanceAuditLogs.push(row);
        return { ...row };
      }),
    },
    importJob: {
      findFirst: vi.fn(async ({ where }: { where?: Record<string, unknown> }) => {
        for (const j of importJobs.values()) {
          if (matchWhere(j, where)) return { ...j };
        }
        return null;
      }),
      findMany: vi.fn(async ({ where }: { where?: Record<string, unknown> } = {}) =>
        Array.from(importJobs.values())
          .filter((j) => matchWhere(j, where))
          .map((j) => ({ ...j }))
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row: Record<string, unknown> = {
          importedRows: 0,
          updatedRows: 0,
          skippedRows: 0,
          failedRows: 0,
          errorReport: [],
          completedAt: null,
          createdAt: new Date(),
          ...data,
        };
        importJobs.set(String(row.id), row);
        return { ...row };
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const j = importJobs.get(where.id);
        if (!j) throw new Error("ImportJob not found");
        Object.assign(j, data);
        return { ...j };
      }),
    },
    notification: {
      createMany: vi.fn(
        async ({
          data,
          skipDuplicates,
        }: {
          data: Array<Record<string, unknown>>;
          skipDuplicates?: boolean;
        }) => {
          let inserted = 0;
          for (const item of data) {
            const dup = Array.from(notifications.values()).find(
              (n) =>
                item.dedupeKey &&
                n.recipientRole === item.recipientRole &&
                n.businessScopeKey === item.businessScopeKey &&
                n.dedupeKey === item.dedupeKey
            );
            if (dup) {
              if (skipDuplicates) continue;
              const err = new Error("Duplicate") as Error & { code: string };
              err.code = "P2002";
              throw err;
            }
            const row: Record<string, unknown> = {
              isRead: false,
              readAt: null,
              createdAt: new Date(),
              ...item,
            };
            notifications.set(String(row.id), row);
            inserted++;
          }
          return { count: inserted };
        }
      ),
      findMany: vi.fn(async ({ where }: { where?: Record<string, unknown> } = {}) =>
        Array.from(notifications.values())
          .filter((n) => matchWhere(n, where))
          .sort(
            (a, b) =>
              new Date(String(b.createdAt)).getTime() - new Date(String(a.createdAt)).getTime()
          )
          .map((n) => ({ ...n }))
      ),
      findFirst: vi.fn(async ({ where }: { where?: Record<string, unknown> }) => {
        for (const n of notifications.values()) {
          if (matchWhere(n, where)) return { ...n };
        }
        return null;
      }),
      count: vi.fn(async ({ where }: { where?: Record<string, unknown> } = {}) =>
        Array.from(notifications.values()).filter((n) => matchWhere(n, where)).length
      ),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const n = notifications.get(where.id);
        if (!n) throw new Error("Notification not found");
        Object.assign(n, data);
        return { ...n };
      }),
      updateMany: vi.fn(async ({ where, data }: { where?: Record<string, unknown>; data: Record<string, unknown> }) => {
        let count = 0;
        for (const n of notifications.values()) {
          if (matchWhere(n, where)) {
            Object.assign(n, data);
            count++;
          }
        }
        return { count };
      }),
    },
    exportLog: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { createdAt: new Date(), ...data };
        exportLogs.push(row);
        return { ...row };
      }),
      findMany: vi.fn(async ({ where }: { where?: Record<string, unknown> } = {}) =>
        exportLogs.filter((l) => matchWhere(l, where)).map((l) => ({ ...l }))
      ),
    },
    rateLimit: {
      deleteMany: vi.fn(async ({ where }: { where?: Record<string, unknown> }) => {
        let count = 0;
        for (let i = rateLimits.length - 1; i >= 0; i--) {
          if (matchWhere(rateLimits[i], where)) {
            rateLimits.splice(i, 1);
            count++;
          }
        }
        return { count };
      }),
      count: vi.fn(async ({ where }: { where?: Record<string, unknown> } = {}) =>
        rateLimits.filter((r) => matchWhere(r, where)).length
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: crypto.randomUUID(), createdAt: new Date(), ...data };
        rateLimits.push(row);
        return { ...row };
      }),
    },
    activityLog: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: data.id || crypto.randomUUID(), createdAt: new Date(), ...data };
        activityLogs.push(row);
        return { ...row };
      }),
    },
  };

  client.$transaction = vi.fn(async (arg: unknown) => {
    if (typeof arg === "function") {
      return (arg as (tx: unknown) => Promise<unknown>)(client);
    }
    if (Array.isArray(arg)) {
      return Promise.all(arg);
    }
    return null;
  });

  return {
    client,
    stores: {
      businesses,
      members,
      memberships,
      memberPayments,
      leads,
      publicEnquirySubmissions,
      memberAttendances,
      memberAttendanceAuditLogs,
      importJobs,
      notifications,
      exportLogs,
      saasPayments,
    },
  };
}

let activeMock = createStage5PrismaMock();

vi.mock("@/lib/db", () => ({
  isMysqlConfigured: () => true,
  getPrismaClient: () => activeMock.client,
}));

describe("Stage 5: MySQL Public Enquiries, Leads, Attendance, Imports, Exports & Notifications", () => {
  beforeEach(() => {
    activeMock = createStage5PrismaMock();
  });

  it("handles public enquiries (slug lookup, dedupe within 60s, manual lead & atomic lead->member conversion with capacity)", async () => {
    const {
      getPublicBusinessBySlug,
      submitPublicEnquiryServer,
      listBusinessPublicEnquiryLeads,
    } = await import("@/lib/public-enquiry-server");
    const {
      mysqlCreateManualBusinessLead,
      mysqlUpdateBusinessLead,
      mysqlConvertLeadToMember,
    } = await import("@/lib/mysql-leads-server");

    const publicBiz = await getPublicBusinessBySlug("apex-gym");
    expect(publicBiz?.name).toBe("Apex Gym");

    const firstEnq = await submitPublicEnquiryServer({
      slug: "apex-gym",
      fullName: "Rohan Verma",
      phone: "9988776655",
      interestedIn: "Monthly",
      message: "Morning batch fees?",
      clientIp: "10.0.0.1",
    });
    expect(firstEnq.ok).toBe(true);
    if (firstEnq.ok) expect(firstEnq.wasDuplicate).toBe(false);

    const repeatEnq = await submitPublicEnquiryServer({
      slug: "apex-gym",
      fullName: "Rohan Verma",
      phone: "9988776655",
      interestedIn: "Monthly",
      message: "Second note",
      clientIp: "10.0.0.1",
    });
    expect(repeatEnq.ok).toBe(true);
    if (repeatEnq.ok && firstEnq.ok) {
      expect(repeatEnq.wasDuplicate).toBe(true);
      expect(repeatEnq.leadId).toBe(firstEnq.leadId);
    }

    const publicLeadsWithin60s = await listBusinessPublicEnquiryLeads("biz-a");
    expect(publicLeadsWithin60s).toHaveLength(1);
    expect(publicLeadsWithin60s[0].notes).toBe("Morning batch fees?");

    // Simulate submission older than 60s -> repeat enquiry appends timestamped note
    activeMock.stores.publicEnquirySubmissions[0].submittedAt = new Date(Date.now() - 120_000);
    const repeatAfter60s = await submitPublicEnquiryServer({
      slug: "apex-gym",
      fullName: "Rohan Verma",
      phone: "9988776655",
      interestedIn: "Monthly",
      message: "Still interested",
      clientIp: "10.0.0.1",
    });
    expect(repeatAfter60s.ok).toBe(true);

    const publicLeads = await listBusinessPublicEnquiryLeads("biz-a");
    expect(publicLeads).toHaveLength(1);
    expect(publicLeads[0].notes).toContain("Still interested");

    const manual = await mysqlCreateManualBusinessLead({
      businessId: "biz-a",
      fullName: "Neha Singh",
      phone: "9123456789",
      source: "walk_in",
      interestedService: "Strength",
    });
    expect(manual.ok).toBe(true);

    // Cross-tenant lead update must fail
    const crossUpdate = await mysqlUpdateBusinessLead({
      businessId: "biz-b",
      leadId: publicLeads[0].id,
      updates: { status: "follow_up" },
    });
    expect(crossUpdate.ok).toBe(false);

    // Convert public lead to member (creates member + membership + payment + marks lead converted)
    const converted = await mysqlConvertLeadToMember({
      businessId: "biz-a",
      leadId: publicLeads[0].id,
      actorName: "Owner A",
      business: null,
      body: {
        full_name: "Rohan Verma",
        phone: "9988776655",
        planId: "plan-monthly",
        discount: 0,
        paidAmount: 1500,
        paymentMode: "upi",
      },
    });
    expect(converted.ok).toBe(true);
    expect(activeMock.stores.members.size).toBe(3); // mem-a1, mem-b1, converted member (2 in biz-a)
    expect(activeMock.stores.leads.get(publicLeads[0].id)?.status).toBe("converted");

    // 2nd lead conversion in biz-a fits Starter maxMembers=3, then a 3rd conversion would exceed capacity=3
    const conv2 = await mysqlConvertLeadToMember({
      businessId: "biz-a",
      leadId: manual.ok ? manual.lead.id : "",
      actorName: "Owner A",
      business: null,
      body: {
        full_name: "Neha Singh",
        phone: "9123456789",
        planId: "plan-monthly",
        paidAmount: 1500,
      },
    });
    expect(conv2.ok).toBe(true);

    const overflowLead = await mysqlCreateManualBusinessLead({
      businessId: "biz-a",
      fullName: "Overflow Person",
      phone: "9000011111",
    });
    const blocked = await mysqlConvertLeadToMember({
      businessId: "biz-a",
      leadId: overflowLead.ok ? overflowLead.lead.id : "",
      actorName: "Owner A",
      business: null,
      body: {
        full_name: "Overflow Person",
        phone: "9000011111",
        planId: "plan-monthly",
        paidAmount: 1500,
      },
    });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.statusCode).toBe(403);
  });

  it("enforces strict GPS distance/accuracy, PIN check, duplicate prevention, and tenant isolation for attendance", async () => {
    const {
      getPublicAttendanceBusinessByToken,
      submitQrAttendanceCheckIn,
      createBusinessAttendance,
      updateBusinessAttendance,
      listBusinessAttendance,
    } = await import("@/lib/attendance-server");
    const { mysqlRegenerateAttendanceQrToken } = await import("@/lib/mysql-attendance-server");

    const info = await getPublicAttendanceBusinessByToken("qr_token_a");
    expect(info.isOpen).toBe(true);
    expect(info.business?.name).toBe("Apex Gym");

    // Reject poor GPS accuracy (>100m)
    const badAcc = await submitQrAttendanceCheckIn({
      qrToken: "qr_token_a",
      phone: "9876543210",
      pin: "3210",
      ipAddress: "10.0.0.2",
      latitude: 18.5204,
      longitude: 73.8567,
      accuracy: 150,
    });
    expect(badAcc.ok).toBe(false);
    if (!badAcc.ok) expect(badAcc.statusCode).toBe(403);

    // Reject outside 100m
    const farAway = await submitQrAttendanceCheckIn({
      qrToken: "qr_token_a",
      phone: "9876543210",
      pin: "3210",
      ipAddress: "10.0.0.3",
      latitude: 18.525,
      longitude: 73.8567,
      accuracy: 10,
    });
    expect(farAway.ok).toBe(false);
    if (!farAway.ok) expect(farAway.statusCode).toBe(403);

    // Reject wrong PIN
    const wrongPin = await submitQrAttendanceCheckIn({
      qrToken: "qr_token_a",
      phone: "9876543210",
      pin: "0000",
      ipAddress: "10.0.0.4",
      latitude: 18.52045,
      longitude: 73.85675,
      accuracy: 10,
    });
    expect(wrongPin.ok).toBe(false);
    if (!wrongPin.ok) expect(wrongPin.statusCode).toBe(401);

    // Valid check-in inside 100m with <= 100m accuracy
    const valid = await submitQrAttendanceCheckIn({
      qrToken: "qr_token_a",
      phone: "9876543210",
      pin: "3210",
      ipAddress: "10.0.0.5",
      latitude: 18.52045,
      longitude: 73.85675,
      accuracy: 15,
    });
    expect(valid.ok).toBe(true);
    expect(activeMock.stores.memberAttendances.size).toBe(1);

    // Duplicate same-day QR check-in returns 409
    const dup = await submitQrAttendanceCheckIn({
      qrToken: "qr_token_a",
      phone: "9876543210",
      pin: "3210",
      ipAddress: "10.0.0.6",
      latitude: 18.52045,
      longitude: 73.85675,
      accuracy: 15,
    });
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.statusCode).toBe(409);

    // Regenerating token invalidates old QR token
    const regen = await mysqlRegenerateAttendanceQrToken("biz-a", "Owner A");
    expect(regen.ok).toBe(true);
    const oldTokenLookup = await getPublicAttendanceBusinessByToken("qr_token_a");
    expect(oldTokenLookup.isOpen).toBe(false);

    // Cross-tenant manual attendance / correction must be rejected
    const crossCreate = await createBusinessAttendance({
      businessId: "biz-a",
      userId: "u-a",
      userName: "Owner A",
      memberId: "mem-b1",
      status: "present",
    });
    expect(crossCreate.ok).toBe(false);
    if (!crossCreate.ok) expect(crossCreate.statusCode).toBe(403);

    const listed = await listBusinessAttendance({ businessId: "biz-a", includeLogs: true });
    expect(listed.records).toHaveLength(1);
    const attId = listed.records[0].id;

    const crossUpdate = await updateBusinessAttendance({
      attendanceId: attId,
      businessId: "biz-b",
      userId: "u-b",
      userName: "Owner B",
      actionType: "check_out",
    });
    expect(crossUpdate.ok).toBe(false);
    if (!crossUpdate.ok) expect(crossUpdate.statusCode).toBe(403);
  });

  it("imports members, historical payments, and leads idempotently and queries MySQL exports/reports", async () => {
    const { commitBusinessImport, listBusinessImportJobs } = await import("@/lib/import-server");
    const { loadBusinessDataForExport, queryConsolidatedBusinessReport } = await import(
      "@/lib/export-server"
    );

    const memberRes = await commitBusinessImport({
      businessId: "biz-a",
      actorUserId: "u-a",
      actorName: "Owner A",
      importType: "members",
      fileName: "members.csv",
      fileSizeBytes: 512,
      duplicateMode: "update_confirmed",
      confirmUpdateExisting: true,
      idempotencyKey: "imp-mem-1",
      columnMapping: {
        "Full Name": "full_name",
        "Mobile Number": "phone",
        Plan: "plan_name",
        "Start Date": "start_date",
        Notes: "notes",
      },
      rows: [
        {
          "Full Name": "Kabir Joshi",
          "Mobile Number": "9811122233",
          Plan: "Monthly Plan",
          "Start Date": "2026-02-01",
          Notes: "Morning slot",
        },
        {
          "Full Name": "Aarav Sharma",
          "Mobile Number": "9876543210",
          Plan: "Monthly Plan",
          "Start Date": "2026-01-01",
          Notes: "Existing member extra note",
        },
      ],
    });
    expect(memberRes.ok).toBe(true);
    if (memberRes.ok) {
      expect(memberRes.alreadyCommitted).toBe(false);
      expect(memberRes.job.imported_rows).toBe(1);
      expect(memberRes.job.updated_rows).toBe(1);
    }

    // Re-submitting same idempotency key returns alreadyCommitted without duplicating
    const replayRes = await commitBusinessImport({
      businessId: "biz-a",
      actorUserId: "u-a",
      actorName: "Owner A",
      importType: "members",
      fileName: "members.csv",
      fileSizeBytes: 512,
      duplicateMode: "skip",
      confirmUpdateExisting: false,
      idempotencyKey: "imp-mem-1",
      columnMapping: {},
      rows: [],
    });
    expect(replayRes.ok).toBe(true);
    if (replayRes.ok) expect(replayRes.alreadyCommitted).toBe(true);

    // Import historical payment + leads
    const payImport = await commitBusinessImport({
      businessId: "biz-a",
      actorUserId: "u-a",
      actorName: "Owner A",
      importType: "member_payments",
      fileName: "payments.csv",
      fileSizeBytes: 256,
      duplicateMode: "skip",
      confirmUpdateExisting: false,
      idempotencyKey: "imp-pay-1",
      columnMapping: {
        "Mobile Number": "phone",
        Amount: "amount",
        "Payment Date": "payment_date",
        Mode: "payment_mode",
      },
      rows: [
        {
          "Mobile Number": "9876543210",
          Amount: "500",
          "Payment Date": "2026-02-10",
          Mode: "cash",
        },
      ],
    });
    expect(payImport.ok).toBe(true);
    if (payImport.ok) expect(payImport.job.imported_rows).toBe(1);

    const leadImport = await commitBusinessImport({
      businessId: "biz-a",
      actorUserId: "u-a",
      actorName: "Owner A",
      importType: "leads",
      fileName: "leads.csv",
      fileSizeBytes: 256,
      duplicateMode: "skip",
      confirmUpdateExisting: false,
      idempotencyKey: "imp-lead-1",
      columnMapping: {
        "Full Name": "full_name",
        "Mobile Number": "phone",
        Source: "source",
      },
      rows: [
        {
          "Full Name": "Sanya Rao",
          "Mobile Number": "9822233344",
          Source: "instagram",
        },
      ],
    });
    expect(leadImport.ok).toBe(true);
    if (leadImport.ok) expect(leadImport.job.imported_rows).toBe(1);

    const jobs = await listBusinessImportJobs("biz-a");
    expect(jobs).toHaveLength(3);

    const exportData = await loadBusinessDataForExport("biz-a");
    expect(exportData.businessName).toBe("Apex Gym");
    expect(exportData.members.some((m) => m.full_name === "Kabir Joshi")).toBe(true);
    expect(exportData.payments).toHaveLength(1);
    expect(exportData.leads).toHaveLength(1);

    const report = await queryConsolidatedBusinessReport(
      {
        businessId: "biz-a",
        reportKey: "members_combined",
      },
      exportData
    );
    expect(report.total).toBe(2);
  }, 15_000);

  it("syncs, dedupes, isolates, resolves safe links, and marks MySQL notifications read", async () => {
    const {
      invalidateNotificationSyncCache,
      listNotifications,
      markNotificationRead,
      markAllNotificationsRead,
      createNotificationsBatch,
    } = await import("@/lib/notifications-server");

    invalidateNotificationSyncCache("business_admin", "biz-a");
    invalidateNotificationSyncCache("super_admin", null);

    // Seed a notification whose target member no longer exists to verify safe URL fallback
    await createNotificationsBatch([
      {
        recipient_role: "business_admin",
        business_id: "biz-a",
        event_type: "membership_expiring_soon",
        severity: "warning",
        title: "Deleted Member Notice",
        message: "Old member notification",
        action_url: "/business/members/missing-id",
        entity_type: "member",
        entity_id: "missing-id",
        dedupe_key: "missing-member-notif",
      },
      {
        recipient_role: "business_admin",
        business_id: "biz-a",
        event_type: "membership_expiring_soon",
        severity: "warning",
        title: "Deleted Member Notice",
        message: "Duplicate should skip",
        action_url: "/business/members/missing-id",
        entity_type: "member",
        entity_id: "missing-id",
        dedupe_key: "missing-member-notif",
      },
    ]);

    const bizRes = await listNotifications({
      role: "business_admin",
      businessId: "biz-a",
      limit: 20,
      sync: true,
    });
    expect(bizRes.notifications.length).toBeGreaterThanOrEqual(2);
    const missingNotif = bizRes.notifications.find((n) => n.dedupe_key === "missing-member-notif");
    expect(missingNotif?.action_url).toBe("/business/members");
    expect(
      bizRes.notifications.filter((n) => n.dedupe_key === "missing-member-notif")
    ).toHaveLength(1);

    // Cross-tenant read must fail with 404
    const crossRead = await markNotificationRead({
      role: "business_admin",
      businessId: "biz-b",
      notificationId: missingNotif!.id,
    });
    expect(crossRead.ok).toBe(false);

    const readOk = await markNotificationRead({
      role: "business_admin",
      businessId: "biz-a",
      notificationId: missingNotif!.id,
    });
    expect(readOk.ok).toBe(true);

    const saRes = await listNotifications({
      role: "super_admin",
      businessId: null,
      limit: 20,
      sync: true,
    });
    expect(saRes.notifications.some((n) => n.event_type === "subscription_expiring_soon")).toBe(
      true
    );

    const markAll = await markAllNotificationsRead({
      role: "business_admin",
      businessId: "biz-a",
    });
    expect(markAll.ok).toBe(true);

    const afterUnread = await listNotifications({
      role: "business_admin",
      businessId: "biz-a",
      filter: "unread",
      sync: false,
    });
    expect(afterUnread.unreadCount).toBe(0);
  });
});
