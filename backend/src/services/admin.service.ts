import crypto from "crypto";
import type {
  AdminAnnouncementRecord,
  AdminAuditLogRecord,
  AdminBusinessRecord,
  AdminDashboardResponse,
  AdminSaasPaymentRecord,
  AdminSaasPlanRecord,
  AdminSaasRenewalRecord,
} from "@shared/types/admin";
import type { BusinessFeatureFlags } from "@shared/types";
import { env } from "../config/env";
import { getPrismaClient } from "../config/prisma";
import { hashPassword } from "../utils/password-hash";

function addDaysIso(baseDateIso: string, days: number): string {
  const dt = new Date(`${baseDateIso.slice(0, 10)}T00:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function diffDaysFromToday(isoDate: string | null): number {
  if (!isoDate) return 0;
  const today = new Date().toISOString().slice(0, 10);
  const a = new Date(`${today}T00:00:00.000Z`).getTime();
  const b = new Date(`${isoDate.slice(0, 10)}T00:00:00.000Z`).getTime();
  return Math.round((b - a) / 86_400_000);
}

// ============================================================================
// LOCAL DEV FALLBACK STORE (used only when !env.hasDatabaseUrl && !env.isProduction)
// ============================================================================

const todayIso = new Date().toISOString().slice(0, 10);

const devPlans: AdminSaasPlanRecord[] = [
  {
    id: "plan-starter",
    name: "Starter",
    price: 999,
    billingCycle: "monthly",
    durationDays: 30,
    maxMembers: 150,
    maxStaff: 3,
    isPopular: false,
    isActive: true,
    activeBusinessCount: 0,
  },
  {
    id: "plan-growth",
    name: "Growth",
    price: 1999,
    billingCycle: "monthly",
    durationDays: 30,
    maxMembers: 500,
    maxStaff: 10,
    isPopular: true,
    isActive: true,
    activeBusinessCount: 0,
  },
  {
    id: "plan-pro-annual",
    name: "Pro Annual",
    price: 19990,
    billingCycle: "yearly",
    durationDays: 365,
    maxMembers: 2000,
    maxStaff: 25,
    isPopular: false,
    isActive: true,
    activeBusinessCount: 0,
  },
];

const devBusinesses: AdminBusinessRecord[] = [
  {
    id: "biz-1",
    businessCode: "BIZ-ELITE-01",
    name: "Elite Fitness & CrossFit Gym",
    ownerName: "Rohit Verma",
    category: "gym",
    phone: "+91 98765 43210",
    email: "contact@elitefit.com",
    address: "Indiranagar, Bengaluru",
    subscriptionPlan: "Growth",
    subscriptionStatus: "active",
    subscriptionStartDate: addDaysIso(todayIso, -20),
    subscriptionEndDate: addDaysIso(todayIso, 10),
    accountStatus: "active",
    accountLifecycleStatus: "active",
    memberCount: 142,
    memberLimit: 500,
    publicUsername: "elite",
    features: {
      attendanceEnabled: true,
      qrAttendanceEnabled: true,
      manualAttendanceEnabled: true,
      membershipPauseEnabled: true,
      gracePeriodEnabled: true,
      leadsManagementEnabled: true,
      publicEnquiryFeatureEnabled: true,
      publicWebsiteEnabled: true,
      publicWebsitePublished: true,
      paymentReceiptEnabled: true,
      birthdayRemindersEnabled: true,
      birthdayRemindersActive: true,
    },
    createdAt: new Date(Date.now() - 45 * 86_400_000).toISOString(),
  },
  {
    id: "biz-2",
    businessCode: "BIZ-APEX-02",
    name: "Apex Coaching Classes",
    ownerName: "Dr. K. Sharma",
    category: "coaching",
    phone: "+91 98230 11223",
    email: "admin@apexclasses.in",
    address: "Sector 14, Rohini, New Delhi",
    subscriptionPlan: "Starter",
    subscriptionStatus: "active",
    subscriptionStartDate: addDaysIso(todayIso, -26),
    subscriptionEndDate: addDaysIso(todayIso, 4),
    accountStatus: "active",
    accountLifecycleStatus: "active",
    memberCount: 88,
    memberLimit: 150,
    publicUsername: "apex",
    features: {
      attendanceEnabled: true,
      qrAttendanceEnabled: false,
      manualAttendanceEnabled: true,
      membershipPauseEnabled: false,
      gracePeriodEnabled: true,
      leadsManagementEnabled: true,
      publicEnquiryFeatureEnabled: true,
      publicWebsiteEnabled: false,
      publicWebsitePublished: false,
      paymentReceiptEnabled: false,
      birthdayRemindersEnabled: false,
      birthdayRemindersActive: false,
    },
    createdAt: new Date(Date.now() - 26 * 86_400_000).toISOString(),
  },
  {
    id: "biz-suspended",
    businessCode: "BIZ-TITAN-03",
    name: "Titan Sports & Fitness Academy",
    ownerName: "Vikram Joshi",
    category: "sports",
    phone: "+91 99887 76655",
    email: "admin@titansports.com",
    address: "Sports Complex Road, Pune",
    subscriptionPlan: "Starter",
    subscriptionStatus: "expired",
    subscriptionStartDate: addDaysIso(todayIso, -40),
    subscriptionEndDate: addDaysIso(todayIso, -10),
    accountStatus: "suspended",
    accountLifecycleStatus: "active",
    memberCount: 34,
    memberLimit: 150,
    publicUsername: null,
    features: {
      attendanceEnabled: false,
      qrAttendanceEnabled: false,
      manualAttendanceEnabled: false,
      membershipPauseEnabled: false,
      gracePeriodEnabled: false,
      leadsManagementEnabled: true,
      publicEnquiryFeatureEnabled: false,
      publicWebsiteEnabled: false,
      publicWebsitePublished: false,
      paymentReceiptEnabled: false,
      birthdayRemindersEnabled: false,
      birthdayRemindersActive: false,
    },
    createdAt: new Date(Date.now() - 70 * 86_400_000).toISOString(),
  },
];

const devSaasPayments: AdminSaasPaymentRecord[] = [
  {
    id: "spay-1",
    subscriptionId: "ssub-1",
    businessId: "biz-1",
    businessName: "Elite Fitness & CrossFit Gym",
    planName: "Growth",
    amount: 1999,
    paymentMethod: "upi",
    referenceNo: "UPI/90123456",
    invoiceNumber: "INV-2026-0001",
    status: "completed",
    notes: "Monthly Growth renewal",
    paidAt: new Date(Date.now() - 20 * 86_400_000).toISOString(),
  },
  {
    id: "spay-2",
    subscriptionId: "ssub-2",
    businessId: "biz-2",
    businessName: "Apex Coaching Classes",
    planName: "Starter",
    amount: 999,
    paymentMethod: "bank_transfer",
    referenceNo: "NEFT/77889900",
    invoiceNumber: "INV-2026-0002",
    status: "completed",
    notes: "Initial onboarding",
    paidAt: new Date(Date.now() - 26 * 86_400_000).toISOString(),
  },
];

const devAnnouncements: AdminAnnouncementRecord[] = [
  {
    id: "ann-1",
    title: "Welcome to MemSubs 2.0",
    message: "New A5 Branded Payment Receipts and Birthday Reminders are now rolling out.",
    announcementType: "information",
    audienceType: "all",
    targetBusinessIds: [],
    startsAt: new Date(Date.now() - 86_400_000).toISOString(),
    endsAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    status: "active",
    createdByName: "Platform Super Admin",
    createdAt: new Date(Date.now() - 86_400_000).toISOString(),
    updatedAt: new Date(Date.now() - 86_400_000).toISOString(),
  },
];

const devAuditLogs: AdminAuditLogRecord[] = [
  {
    id: "audit-1",
    businessId: "biz-1",
    businessName: "Elite Fitness & CrossFit Gym",
    userName: "Platform Super Admin",
    entityType: "business",
    action: "feature_access_updated",
    description: "Enabled Public Website & Payment Receipt features.",
    createdAt: new Date(Date.now() - 2 * 3_600_000).toISOString(),
  },
];

function computeDevPlanCounts(): AdminSaasPlanRecord[] {
  return devPlans.map((plan) => ({
    ...plan,
    activeBusinessCount: devBusinesses.filter(
      (b) => b.accountStatus === "active" && b.subscriptionPlan === plan.name
    ).length,
  }));
}

// ============================================================================
// PUBLIC SERVICE METHODS (MySQL Prisma + Local Dev Fallback)
// ============================================================================

export async function getAdminDashboard(): Promise<AdminDashboardResponse> {
  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const [businesses, totalMembers, saasPayments, saasSubs, pendingClosures] = await Promise.all([
      prisma.business.findMany({
        orderBy: { createdAt: "desc" },
        include: { _count: { select: { members: true } } },
      }),
      prisma.member.count({ where: { lifecycleStatus: { not: "archived" } } }),
      prisma.saasPayment.findMany({
        orderBy: { paidAt: "desc" },
        take: 50,
        include: { business: { select: { name: true } } },
      }),
      prisma.saasSubscription.findMany({
        orderBy: { currentPeriodEnd: "asc" },
        include: {
          business: { select: { name: true, businessCode: true } },
          saasPlan: { select: { name: true, billingCycle: true } },
        },
      }),
      prisma.businessClosureRequest.count({ where: { status: "requested" } }),
    ]);

    const mappedBusinesses: AdminBusinessRecord[] = businesses.map((b) => ({
      id: b.id,
      businessCode: b.businessCode,
      name: b.name,
      ownerName: b.ownerName,
      category: b.category,
      phone: b.phone,
      email: b.email,
      address: b.address,
      subscriptionPlan: b.subscriptionPlan,
      subscriptionStatus: b.subscriptionStatus,
      subscriptionStartDate: b.subscriptionStartDate.toISOString().slice(0, 10),
      subscriptionEndDate: b.subscriptionEndDate
        ? b.subscriptionEndDate.toISOString().slice(0, 10)
        : null,
      accountStatus: b.accountStatus,
      accountLifecycleStatus: b.accountLifecycleStatus,
      memberCount: b._count.members,
      memberLimit: b.memberLimitOverride,
      publicUsername: b.publicUsername,
      features: {
        attendanceEnabled: b.attendanceEnabled,
        qrAttendanceEnabled: b.qrAttendanceEnabled,
        manualAttendanceEnabled: b.manualAttendanceEnabled,
        membershipPauseEnabled: b.membershipPauseEnabled,
        gracePeriodEnabled: b.gracePeriodEnabled,
        leadsManagementEnabled: b.leadsManagementEnabled,
        publicEnquiryFeatureEnabled: b.publicEnquiryFeatureEnabled,
        publicWebsiteEnabled: b.publicWebsiteEnabled,
        publicWebsitePublished: b.publicWebsitePublished,
        paymentReceiptEnabled: b.paymentReceiptEnabled,
        birthdayRemindersEnabled: b.birthdayRemindersEnabled,
        birthdayRemindersActive: b.birthdayRemindersActive,
      },
      createdAt: b.createdAt.toISOString(),
    }));

    const activeBiz = mappedBusinesses.filter((b) => b.accountStatus === "active");
    const suspendedBiz = mappedBusinesses.filter((b) => b.accountStatus === "suspended");

    const activeSubs = saasSubs.filter((s) => s.status === "active");
    const mrr = activeSubs.reduce((sum, s) => {
      const amt = Number(s.billingAmount);
      return sum + (s.saasPlan.billingCycle === "yearly" ? Math.round(amt / 12) : amt);
    }, 0);

    const mappedPayments: AdminSaasPaymentRecord[] = saasPayments.map((p) => ({
      id: p.id,
      subscriptionId: p.subscriptionId,
      businessId: p.businessId,
      businessName: p.business.name,
      planName: p.planName || "Plan",
      amount: Number(p.amount),
      paymentMethod: p.paymentMethod,
      referenceNo: p.referenceNo,
      invoiceNumber: p.invoiceNumber,
      status: p.status,
      notes: p.notes,
      paidAt: p.paidAt.toISOString(),
    }));

    const mappedRenewals: AdminSaasRenewalRecord[] = saasSubs.slice(0, 15).map((s) => {
      const endIso = s.currentPeriodEnd.toISOString().slice(0, 10);
      return {
        id: s.id,
        businessId: s.businessId,
        businessName: s.business.name,
        businessCode: s.business.businessCode,
        saasPlanId: s.saasPlanId,
        planName: s.planName || s.saasPlan.name,
        startDate: s.startDate.toISOString().slice(0, 10),
        currentPeriodEnd: endIso,
        billingAmount: Number(s.billingAmount),
        status: s.status,
        actionType: s.actionType,
        daysRemaining: diffDaysFromToday(endIso),
      };
    });

    const planCounts = new Map<string, number>();
    for (const b of mappedBusinesses) {
      planCounts.set(b.subscriptionPlan, (planCounts.get(b.subscriptionPlan) || 0) + 1);
    }

    return {
      kpis: {
        totalBusinesses: mappedBusinesses.length,
        activeBusinesses: activeBiz.length,
        suspendedBusinesses: suspendedBiz.length,
        totalMembers,
        mrr,
        arr: mrr * 12,
        pendingSaasPayments: mappedPayments.filter((p) => p.status === "pending").length,
        upcomingSaasRenewals: mappedRenewals.filter(
          (r) => r.daysRemaining >= 0 && r.daysRemaining <= 15
        ).length,
        pendingClosureRequests: pendingClosures,
      },
      charts: {
        monthlySaasRevenue: [
          {
            label: new Date().toLocaleDateString("en-IN", { month: "short" }),
            value: mappedPayments
              .filter((p) => p.status === "completed")
              .reduce((s, p) => s + p.amount, 0),
          },
        ],
        subscriptionDistribution: Array.from(planCounts.entries()).map(([label, value]) => ({
          label,
          value,
        })),
        businessStatus: [
          { label: "Active", value: activeBiz.length },
          { label: "Suspended", value: suspendedBiz.length },
        ],
      },
      recentBusinesses: mappedBusinesses.slice(0, 6),
      recentPayments: mappedPayments.slice(0, 6),
      upcomingRenewals: mappedRenewals.slice(0, 6),
    };
  }

  const activeBiz = devBusinesses.filter((b) => b.accountStatus === "active");
  const suspendedBiz = devBusinesses.filter((b) => b.accountStatus === "suspended");
  const totalMembers = devBusinesses.reduce((sum, b) => sum + b.memberCount, 0);
  const mrr = activeBiz.reduce((sum, b) => {
    const plan = devPlans.find((p) => p.name === b.subscriptionPlan);
    if (!plan) return sum;
    return sum + (plan.billingCycle === "yearly" ? Math.round(plan.price / 12) : plan.price);
  }, 0);

  const upcomingRenewals: AdminSaasRenewalRecord[] = devBusinesses.map((b) => {
    const plan = devPlans.find((p) => p.name === b.subscriptionPlan) || devPlans[0];
    const end = b.subscriptionEndDate || addDaysIso(todayIso, 30);
    return {
      id: `sub-${b.id}`,
      businessId: b.id,
      businessName: b.name,
      businessCode: b.businessCode,
      saasPlanId: plan.id,
      planName: plan.name,
      startDate: b.subscriptionStartDate,
      currentPeriodEnd: end,
      billingAmount: plan.price,
      status: b.subscriptionStatus,
      actionType: "initial",
      daysRemaining: diffDaysFromToday(end),
    };
  });

  const planCounts = new Map<string, number>();
  for (const b of devBusinesses) {
    planCounts.set(b.subscriptionPlan, (planCounts.get(b.subscriptionPlan) || 0) + 1);
  }

  return {
    kpis: {
      totalBusinesses: devBusinesses.length,
      activeBusinesses: activeBiz.length,
      suspendedBusinesses: suspendedBiz.length,
      totalMembers,
      mrr,
      arr: mrr * 12,
      pendingSaasPayments: devSaasPayments.filter((p) => p.status === "pending").length,
      upcomingSaasRenewals: upcomingRenewals.filter(
        (r) => r.daysRemaining >= 0 && r.daysRemaining <= 15
      ).length,
      pendingClosureRequests: 0,
    },
    charts: {
      monthlySaasRevenue: [
        { label: "Oct", value: 1998 },
        { label: "Nov", value: 2998 },
        {
          label: "Dec",
          value: devSaasPayments.reduce((s, p) => s + p.amount, 0),
        },
      ],
      subscriptionDistribution: Array.from(planCounts.entries()).map(([label, value]) => ({
        label,
        value,
      })),
      businessStatus: [
        { label: "Active", value: activeBiz.length },
        { label: "Suspended", value: suspendedBiz.length },
      ],
    },
    recentBusinesses: devBusinesses.slice(0, 6),
    recentPayments: devSaasPayments.slice(0, 6),
    upcomingRenewals: upcomingRenewals.slice(0, 6),
  };
}

export async function listAdminBusinesses(params: {
  search?: string;
  status?: string;
}): Promise<AdminBusinessRecord[]> {
  const q = (params.search || "").trim().toLowerCase();
  const status = (params.status || "all").toLowerCase();

  let list: AdminBusinessRecord[];
  if (env.hasDatabaseUrl) {
    const dashboard = await getAdminDashboard();
    // Fetch full list in DB mode
    const prisma = getPrismaClient();
    const rows = await prisma.business.findMany({
      orderBy: { createdAt: "desc" },
      include: { _count: { select: { members: true } } },
    });
    void dashboard;
    list = rows.map((b) => ({
      id: b.id,
      businessCode: b.businessCode,
      name: b.name,
      ownerName: b.ownerName,
      category: b.category,
      phone: b.phone,
      email: b.email,
      address: b.address,
      subscriptionPlan: b.subscriptionPlan,
      subscriptionStatus: b.subscriptionStatus,
      subscriptionStartDate: b.subscriptionStartDate.toISOString().slice(0, 10),
      subscriptionEndDate: b.subscriptionEndDate
        ? b.subscriptionEndDate.toISOString().slice(0, 10)
        : null,
      accountStatus: b.accountStatus,
      accountLifecycleStatus: b.accountLifecycleStatus,
      memberCount: b._count.members,
      memberLimit: b.memberLimitOverride,
      publicUsername: b.publicUsername,
      features: {
        attendanceEnabled: b.attendanceEnabled,
        qrAttendanceEnabled: b.qrAttendanceEnabled,
        manualAttendanceEnabled: b.manualAttendanceEnabled,
        membershipPauseEnabled: b.membershipPauseEnabled,
        gracePeriodEnabled: b.gracePeriodEnabled,
        leadsManagementEnabled: b.leadsManagementEnabled,
        publicEnquiryFeatureEnabled: b.publicEnquiryFeatureEnabled,
        publicWebsiteEnabled: b.publicWebsiteEnabled,
        publicWebsitePublished: b.publicWebsitePublished,
        paymentReceiptEnabled: b.paymentReceiptEnabled,
        birthdayRemindersEnabled: b.birthdayRemindersEnabled,
        birthdayRemindersActive: b.birthdayRemindersActive,
      },
      createdAt: b.createdAt.toISOString(),
    }));
  } else {
    list = [...devBusinesses];
  }

  return list.filter((b) => {
    if (status !== "all" && b.accountStatus.toLowerCase() !== status) return false;
    if (q) {
      const hay = `${b.name} ${b.ownerName} ${b.businessCode} ${b.phone} ${b.email || ""} ${b.category}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export async function getAdminBusinessById(id: string): Promise<AdminBusinessRecord | null> {
  const all = await listAdminBusinesses({});
  return all.find((b) => b.id === id) || null;
}

export async function createAdminBusiness(input: {
  name: string;
  ownerName: string;
  category: string;
  phone: string;
  email?: string;
  address?: string;
  subscriptionPlan: string;
  adminUsername: string;
  adminPassword: string;
  memberLimit?: number | null;
  actorName: string;
}): Promise<AdminBusinessRecord> {
  const passwordHash = await hashPassword(input.adminPassword);
  const code = `BIZ-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
  const startDate = new Date().toISOString().slice(0, 10);
  const endDate = addDaysIso(startDate, 30);

  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const created = await prisma.$transaction(async (tx) => {
      const biz = await tx.business.create({
        data: {
          businessCode: code,
          name: input.name,
          ownerName: input.ownerName,
          category: input.category,
          phone: input.phone,
          email: input.email || null,
          address: input.address || null,
          subscriptionPlan: input.subscriptionPlan,
          subscriptionStartDate: new Date(`${startDate}T00:00:00.000Z`),
          subscriptionEndDate: new Date(`${endDate}T00:00:00.000Z`),
          memberLimitOverride: input.memberLimit ?? null,
        },
      });
      await tx.user.create({
        data: {
          username: input.adminUsername.toLowerCase(),
          email: (input.email || `${input.adminUsername.toLowerCase()}@memsubs.local`).toLowerCase(),
          passwordHash,
          fullName: input.ownerName,
          phone: input.phone,
          role: "business_admin",
          businessId: biz.id,
          activeAdminBizId: biz.id,
        },
      });
      await tx.activityLog.create({
        data: {
          businessId: biz.id,
          userName: input.actorName,
          entityType: "business",
          entityId: biz.id,
          action: "business_created",
          description: `Onboarded ${biz.name} on ${input.subscriptionPlan} plan.`,
        },
      });
      return biz;
    });

    const loaded = await getAdminBusinessById(created.id);
    if (!loaded) throw new Error("Failed to load created business.");
    return loaded;
  }

  const record: AdminBusinessRecord = {
    id: `biz-${crypto.randomBytes(4).toString("hex")}`,
    businessCode: code,
    name: input.name,
    ownerName: input.ownerName,
    category: input.category,
    phone: input.phone,
    email: input.email || null,
    address: input.address || null,
    subscriptionPlan: input.subscriptionPlan,
    subscriptionStatus: "active",
    subscriptionStartDate: startDate,
    subscriptionEndDate: endDate,
    accountStatus: "active",
    accountLifecycleStatus: "active",
    memberCount: 0,
    memberLimit: input.memberLimit ?? 150,
    publicUsername: null,
    features: {
      attendanceEnabled: true,
      qrAttendanceEnabled: false,
      manualAttendanceEnabled: true,
      membershipPauseEnabled: false,
      gracePeriodEnabled: false,
      leadsManagementEnabled: true,
      publicEnquiryFeatureEnabled: true,
      publicWebsiteEnabled: false,
      publicWebsitePublished: false,
      paymentReceiptEnabled: false,
      birthdayRemindersEnabled: false,
      birthdayRemindersActive: false,
    },
    createdAt: new Date().toISOString(),
  };

  devBusinesses.unshift(record);
  devAuditLogs.unshift({
    id: `audit-${crypto.randomBytes(4).toString("hex")}`,
    businessId: record.id,
    businessName: record.name,
    userName: input.actorName,
    entityType: "business",
    action: "business_created",
    description: `Onboarded ${record.name} (${record.businessCode}) with Argon2id credentials.`,
    createdAt: new Date().toISOString(),
  });
  return record;
}

export async function updateAdminBusiness(
  id: string,
  patch: {
    name?: string;
    ownerName?: string;
    phone?: string;
    email?: string | null;
    address?: string | null;
    accountStatus?: "active" | "suspended";
    memberLimit?: number | null;
    publicUsername?: string | null;
    features?: Partial<BusinessFeatureFlags>;
    actorName: string;
  }
): Promise<AdminBusinessRecord | null> {
  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const existing = await prisma.business.findUnique({ where: { id } });
    if (!existing) return null;

    await prisma.business.update({
      where: { id },
      data: {
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.ownerName !== undefined ? { ownerName: patch.ownerName } : {}),
        ...(patch.phone !== undefined ? { phone: patch.phone } : {}),
        ...(patch.email !== undefined ? { email: patch.email } : {}),
        ...(patch.address !== undefined ? { address: patch.address } : {}),
        ...(patch.accountStatus !== undefined ? { accountStatus: patch.accountStatus } : {}),
        ...(patch.memberLimit !== undefined ? { memberLimitOverride: patch.memberLimit } : {}),
        ...(patch.publicUsername !== undefined ? { publicUsername: patch.publicUsername } : {}),
        ...(patch.features
          ? {
              ...(patch.features.attendanceEnabled !== undefined
                ? { attendanceEnabled: patch.features.attendanceEnabled }
                : {}),
              ...(patch.features.qrAttendanceEnabled !== undefined
                ? { qrAttendanceEnabled: patch.features.qrAttendanceEnabled }
                : {}),
              ...(patch.features.manualAttendanceEnabled !== undefined
                ? { manualAttendanceEnabled: patch.features.manualAttendanceEnabled }
                : {}),
              ...(patch.features.membershipPauseEnabled !== undefined
                ? { membershipPauseEnabled: patch.features.membershipPauseEnabled }
                : {}),
              ...(patch.features.gracePeriodEnabled !== undefined
                ? { gracePeriodEnabled: patch.features.gracePeriodEnabled }
                : {}),
              ...(patch.features.leadsManagementEnabled !== undefined
                ? { leadsManagementEnabled: patch.features.leadsManagementEnabled }
                : {}),
              ...(patch.features.publicEnquiryFeatureEnabled !== undefined
                ? { publicEnquiryFeatureEnabled: patch.features.publicEnquiryFeatureEnabled }
                : {}),
              ...(patch.features.publicWebsiteEnabled !== undefined
                ? { publicWebsiteEnabled: patch.features.publicWebsiteEnabled }
                : {}),
              ...(patch.features.paymentReceiptEnabled !== undefined
                ? { paymentReceiptEnabled: patch.features.paymentReceiptEnabled }
                : {}),
              ...(patch.features.birthdayRemindersEnabled !== undefined
                ? { birthdayRemindersEnabled: patch.features.birthdayRemindersEnabled }
                : {}),
            }
          : {}),
      },
    });

    return getAdminBusinessById(id);
  }

  const idx = devBusinesses.findIndex((b) => b.id === id);
  if (idx === -1) return null;
  const current = devBusinesses[idx];
  const updated: AdminBusinessRecord = {
    ...current,
    ...(patch.name !== undefined ? { name: patch.name } : {}),
    ...(patch.ownerName !== undefined ? { ownerName: patch.ownerName } : {}),
    ...(patch.phone !== undefined ? { phone: patch.phone } : {}),
    ...(patch.email !== undefined ? { email: patch.email } : {}),
    ...(patch.address !== undefined ? { address: patch.address } : {}),
    ...(patch.accountStatus !== undefined ? { accountStatus: patch.accountStatus } : {}),
    ...(patch.memberLimit !== undefined ? { memberLimit: patch.memberLimit } : {}),
    ...(patch.publicUsername !== undefined ? { publicUsername: patch.publicUsername } : {}),
    features: {
      ...current.features,
      ...(patch.features || {}),
    },
  };
  devBusinesses[idx] = updated;
  devAuditLogs.unshift({
    id: `audit-${crypto.randomBytes(4).toString("hex")}`,
    businessId: updated.id,
    businessName: updated.name,
    userName: patch.actorName,
    entityType: "business",
    action: patch.accountStatus ? `account_${patch.accountStatus}` : "business_updated",
    description: `Updated settings for ${updated.name}.`,
    createdAt: new Date().toISOString(),
  });
  return updated;
}

export async function listAdminSaasPayments(): Promise<AdminSaasPaymentRecord[]> {
  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const rows = await prisma.saasPayment.findMany({
      orderBy: { paidAt: "desc" },
      include: { business: { select: { name: true } } },
    });
    return rows.map((p) => ({
      id: p.id,
      subscriptionId: p.subscriptionId,
      businessId: p.businessId,
      businessName: p.business.name,
      planName: p.planName || "Plan",
      amount: Number(p.amount),
      paymentMethod: p.paymentMethod,
      referenceNo: p.referenceNo,
      invoiceNumber: p.invoiceNumber,
      status: p.status,
      notes: p.notes,
      paidAt: p.paidAt.toISOString(),
    }));
  }
  return [...devSaasPayments];
}

export async function recordAdminSaasPayment(input: {
  businessId: string;
  planName: string;
  amount: number;
  paymentMethod: string;
  referenceNo?: string;
  notes?: string;
  actorName: string;
}): Promise<AdminSaasPaymentRecord> {
  const invoiceNumber = `INV-${new Date().getFullYear()}-${String(
    Math.floor(1000 + Math.random() * 9000)
  )}`;

  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const biz = await prisma.business.findUnique({ where: { id: input.businessId } });
    if (!biz) throw new Error("Business not found.");
    const sub = await prisma.saasSubscription.findFirst({
      where: { businessId: input.businessId },
      orderBy: { createdAt: "desc" },
    });
    if (!sub) throw new Error("No active SaaS subscription found for this business.");

    const created = await prisma.saasPayment.create({
      data: {
        subscriptionId: sub.id,
        businessId: input.businessId,
        planName: input.planName,
        amount: input.amount,
        paymentMethod: input.paymentMethod,
        referenceNo: input.referenceNo || "",
        invoiceNumber,
        status: "completed",
        notes: input.notes || null,
      },
    });
    return {
      id: created.id,
      subscriptionId: created.subscriptionId,
      businessId: created.businessId,
      businessName: biz.name,
      planName: created.planName || input.planName,
      amount: Number(created.amount),
      paymentMethod: created.paymentMethod,
      referenceNo: created.referenceNo,
      invoiceNumber: created.invoiceNumber,
      status: created.status,
      notes: created.notes,
      paidAt: created.paidAt.toISOString(),
    };
  }

  const biz = devBusinesses.find((b) => b.id === input.businessId);
  if (!biz) throw new Error("Business not found.");
  const rec: AdminSaasPaymentRecord = {
    id: `spay-${crypto.randomBytes(4).toString("hex")}`,
    subscriptionId: `sub-${biz.id}`,
    businessId: biz.id,
    businessName: biz.name,
    planName: input.planName,
    amount: input.amount,
    paymentMethod: input.paymentMethod,
    referenceNo: input.referenceNo || "",
    invoiceNumber,
    status: "completed",
    notes: input.notes || null,
    paidAt: new Date().toISOString(),
  };
  devSaasPayments.unshift(rec);
  return rec;
}

export async function listAdminSaasRenewals(): Promise<AdminSaasRenewalRecord[]> {
  const dash = await getAdminDashboard();
  return dash.upcomingRenewals;
}

export async function renewAdminBusinessSubscription(input: {
  businessId: string;
  planName: string;
  durationDays: number;
  billingAmount: number;
  actorName: string;
}): Promise<AdminBusinessRecord | null> {
  const start = new Date().toISOString().slice(0, 10);
  const end = addDaysIso(start, input.durationDays);

  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const biz = await prisma.business.findUnique({ where: { id: input.businessId } });
    if (!biz) return null;
    await prisma.business.update({
      where: { id: input.businessId },
      data: {
        subscriptionPlan: input.planName,
        subscriptionStartDate: new Date(`${start}T00:00:00.000Z`),
        subscriptionEndDate: new Date(`${end}T00:00:00.000Z`),
        subscriptionStatus: "active",
        accountStatus: "active",
      },
    });
    return getAdminBusinessById(input.businessId);
  }

  const idx = devBusinesses.findIndex((b) => b.id === input.businessId);
  if (idx === -1) return null;
  devBusinesses[idx] = {
    ...devBusinesses[idx],
    subscriptionPlan: input.planName,
    subscriptionStartDate: start,
    subscriptionEndDate: end,
    subscriptionStatus: "active",
    accountStatus: "active",
  };
  return devBusinesses[idx];
}

export async function listAdminSaasPlans(): Promise<AdminSaasPlanRecord[]> {
  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const [plans, activeBusinesses] = await Promise.all([
      prisma.saasPlan.findMany({ orderBy: { price: "asc" } }),
      prisma.business.findMany({
        where: { accountStatus: "active" },
        select: { subscriptionPlan: true },
      }),
    ]);
    return plans.map((p) => ({
      id: p.id,
      name: p.name,
      price: Number(p.price),
      billingCycle: p.billingCycle,
      durationDays: p.durationDays,
      maxMembers: p.maxMembers,
      maxStaff: p.maxStaff,
      isPopular: p.isPopular,
      isActive: p.isActive,
      activeBusinessCount: activeBusinesses.filter((b) => b.subscriptionPlan === p.name).length,
    }));
  }
  return computeDevPlanCounts();
}

export async function listAdminAnnouncements(): Promise<AdminAnnouncementRecord[]> {
  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const rows = await prisma.systemAnnouncement.findMany({ orderBy: { createdAt: "desc" } });
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      message: r.message,
      announcementType: r.announcementType as AdminAnnouncementRecord["announcementType"],
      audienceType: r.audienceType as AdminAnnouncementRecord["audienceType"],
      targetBusinessIds: Array.isArray(r.targetBusinessIds)
        ? (r.targetBusinessIds as string[])
        : [],
      startsAt: r.startsAt ? r.startsAt.toISOString() : null,
      endsAt: r.endsAt ? r.endsAt.toISOString() : null,
      status: r.status as AdminAnnouncementRecord["status"],
      createdByName: r.createdByName,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));
  }
  return [...devAnnouncements];
}

export async function createAdminAnnouncement(input: {
  title: string;
  message: string;
  announcementType: AdminAnnouncementRecord["announcementType"];
  audienceType: "all" | "selected";
  targetBusinessIds: string[];
  status: AdminAnnouncementRecord["status"];
  startsAt?: string | null;
  endsAt?: string | null;
  actorUserId: string;
  actorName: string;
}): Promise<AdminAnnouncementRecord> {
  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const created = await prisma.systemAnnouncement.create({
      data: {
        title: input.title,
        message: input.message,
        announcementType: input.announcementType,
        audienceType: input.audienceType,
        targetBusinessIds: input.targetBusinessIds,
        status: input.status,
        startsAt: input.startsAt ? new Date(input.startsAt) : new Date(),
        endsAt: input.endsAt ? new Date(input.endsAt) : null,
        createdByUserId: input.actorUserId,
        createdByName: input.actorName,
      },
    });
    return {
      id: created.id,
      title: created.title,
      message: created.message,
      announcementType: created.announcementType as AdminAnnouncementRecord["announcementType"],
      audienceType: created.audienceType as AdminAnnouncementRecord["audienceType"],
      targetBusinessIds: input.targetBusinessIds,
      startsAt: created.startsAt ? created.startsAt.toISOString() : null,
      endsAt: created.endsAt ? created.endsAt.toISOString() : null,
      status: created.status as AdminAnnouncementRecord["status"],
      createdByName: created.createdByName,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
    };
  }

  const now = new Date().toISOString();
  const rec: AdminAnnouncementRecord = {
    id: `ann-${crypto.randomBytes(4).toString("hex")}`,
    title: input.title,
    message: input.message,
    announcementType: input.announcementType,
    audienceType: input.audienceType,
    targetBusinessIds: input.targetBusinessIds,
    startsAt: input.startsAt || now,
    endsAt: input.endsAt || null,
    status: input.status,
    createdByName: input.actorName,
    createdAt: now,
    updatedAt: now,
  };
  devAnnouncements.unshift(rec);
  return rec;
}

export async function updateAdminAnnouncementStatus(
  id: string,
  status: AdminAnnouncementRecord["status"]
): Promise<AdminAnnouncementRecord | null> {
  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const existing = await prisma.systemAnnouncement.findUnique({ where: { id } });
    if (!existing) return null;
    const updated = await prisma.systemAnnouncement.update({
      where: { id },
      data: { status },
    });
    return {
      id: updated.id,
      title: updated.title,
      message: updated.message,
      announcementType: updated.announcementType as AdminAnnouncementRecord["announcementType"],
      audienceType: updated.audienceType as AdminAnnouncementRecord["audienceType"],
      targetBusinessIds: Array.isArray(updated.targetBusinessIds)
        ? (updated.targetBusinessIds as string[])
        : [],
      startsAt: updated.startsAt ? updated.startsAt.toISOString() : null,
      endsAt: updated.endsAt ? updated.endsAt.toISOString() : null,
      status: updated.status as AdminAnnouncementRecord["status"],
      createdByName: updated.createdByName,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  const idx = devAnnouncements.findIndex((a) => a.id === id);
  if (idx === -1) return null;
  devAnnouncements[idx] = {
    ...devAnnouncements[idx],
    status,
    updatedAt: new Date().toISOString(),
  };
  return devAnnouncements[idx];
}

export async function listAdminAuditLogs(): Promise<AdminAuditLogRecord[]> {
  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const rows = await prisma.activityLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { business: { select: { name: true } } },
    });
    return rows.map((r) => ({
      id: r.id,
      businessId: r.businessId,
      businessName: r.business?.name || null,
      userName: r.userName,
      entityType: r.entityType,
      action: r.action,
      description: r.description,
      createdAt: r.createdAt.toISOString(),
    }));
  }
  return [...devAuditLogs];
}
