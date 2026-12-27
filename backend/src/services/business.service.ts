import crypto from "crypto";
import type {
  BusinessAnnouncementRecord,
  BusinessDashboardResponse,
  BusinessLeadRecord,
  BusinessMemberRecord,
  BusinessPaymentRecord,
  BusinessPlanRecord,
} from "@shared/types/business";
import { env } from "../config/env";
import { getPrismaClient } from "../config/prisma";
import { listAdminAnnouncements } from "./admin.service";

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIso(dateIso: string, days: number): string {
  const dt = new Date(`${dateIso.slice(0, 10)}T00:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function computeMemberStatus(endDate: string | null, graceUntil?: string | null): BusinessMemberRecord["status"] {
  if (!endDate) return "inactive";
  const today = todayIso();
  if (endDate < today) {
    if (graceUntil && graceUntil >= today) return "grace_period";
    return "expired";
  }
  const soon = addDaysIso(today, 7);
  if (endDate <= soon) return "expiring_soon";
  return "active";
}

// ============================================================================
// LOCAL DEV FALLBACK DATA (strictly isolated per businessId: biz-1 vs biz-2)
// ============================================================================

const today = todayIso();

export const devBusinessPlans: BusinessPlanRecord[] = [
  {
    id: "mplan-1",
    businessId: "biz-1",
    name: "Monthly Strength",
    durationDays: 30,
    price: 1500,
    gracePeriodDays: 3,
    description: "Full gym floor access + basic cardio.",
    isActive: true,
    activeMemberCount: 0,
  },
  {
    id: "mplan-2",
    businessId: "biz-1",
    name: "Quarterly Pro",
    durationDays: 90,
    price: 4000,
    gracePeriodDays: 5,
    description: "3-month membership with trainer check-ins.",
    isActive: true,
    activeMemberCount: 0,
  },
  {
    id: "mplan-3",
    businessId: "biz-2",
    name: "JEE Foundation Monthly",
    durationDays: 30,
    price: 3500,
    gracePeriodDays: 3,
    description: "Weekday classroom coaching + mock tests.",
    isActive: true,
    activeMemberCount: 0,
  },
];

export const devBusinessMembers: BusinessMemberRecord[] = [
  {
    id: "mem-1",
    businessId: "biz-1",
    memberCode: "MEM-1001",
    fullName: "Aarav Deshmukh",
    phone: "9876543211",
    email: "aarav@example.com",
    gender: "male",
    dateOfBirth: `1996-${today.slice(5, 10)}`, // Birthday today for testing!
    joinDate: addDaysIso(today, -60),
    status: "active",
    lifecycleStatus: "active",
    membershipId: "mship-1",
    planId: "mplan-2",
    planName: "Quarterly Pro",
    startDate: addDaysIso(today, -30),
    endDate: addDaysIso(today, 60),
    finalAmount: 4000,
    paidAmount: 3000,
    balanceAmount: 1000,
    notes: "Morning batch",
  },
  {
    id: "mem-2",
    businessId: "biz-1",
    memberCode: "MEM-1002",
    fullName: "Priya Kulkarni",
    phone: "9876543212",
    email: "priya@example.com",
    gender: "female",
    dateOfBirth: "1998-05-14",
    joinDate: addDaysIso(today, -27),
    status: "expiring_soon",
    lifecycleStatus: "active",
    membershipId: "mship-2",
    planId: "mplan-1",
    planName: "Monthly Strength",
    startDate: addDaysIso(today, -27),
    endDate: addDaysIso(today, 3),
    finalAmount: 1500,
    paidAmount: 1500,
    balanceAmount: 0,
    notes: null,
  },
  {
    id: "mem-3",
    businessId: "biz-1",
    memberCode: "MEM-1003",
    fullName: "Rohan Patil",
    phone: "9876543213",
    email: null,
    gender: "male",
    dateOfBirth: "1994-11-22",
    joinDate: addDaysIso(today, -45),
    status: "expired",
    lifecycleStatus: "active",
    membershipId: "mship-3",
    planId: "mplan-1",
    planName: "Monthly Strength",
    startDate: addDaysIso(today, -45),
    endDate: addDaysIso(today, -15),
    finalAmount: 1500,
    paidAmount: 1000,
    balanceAmount: 500,
    notes: "Needs renewal follow-up",
  },
  {
    id: "mem-biz2-1",
    businessId: "biz-2",
    memberCode: "APX-2001",
    fullName: "Sneha Gupta",
    phone: "9811122233",
    email: "sneha@apex.in",
    gender: "female",
    dateOfBirth: "2008-03-10",
    joinDate: addDaysIso(today, -15),
    status: "active",
    lifecycleStatus: "active",
    membershipId: "mship-biz2-1",
    planId: "mplan-3",
    planName: "JEE Foundation Monthly",
    startDate: addDaysIso(today, -15),
    endDate: addDaysIso(today, 15),
    finalAmount: 3500,
    paidAmount: 3500,
    balanceAmount: 0,
    notes: "Tenant B student",
  },
];

export const devBusinessLeads: BusinessLeadRecord[] = [
  {
    id: "lead-1",
    businessId: "biz-1",
    fullName: "Kabir Mehta",
    phone: "9820011223",
    email: "kabir@example.com",
    source: "walk_in",
    status: "interested",
    interestedPlanId: "mplan-2",
    nextFollowupDate: addDaysIso(today, 1),
    convertedMemberId: null,
    notes: "Visited evening session, wants Quarterly Pro.",
    createdAt: new Date(Date.now() - 2 * 86_400_000).toISOString(),
  },
  {
    id: "lead-biz2-1",
    businessId: "biz-2",
    fullName: "Ananya Verma",
    phone: "9811199988",
    email: null,
    source: "referral",
    status: "new",
    interestedPlanId: "mplan-3",
    nextFollowupDate: today,
    convertedMemberId: null,
    notes: "Tenant B enquiry",
    createdAt: new Date(Date.now() - 86_400_000).toISOString(),
  },
];

export const devBusinessPayments: BusinessPaymentRecord[] = [
  {
    id: "mpay-1",
    businessId: "biz-1",
    memberId: "mem-1",
    memberName: "Aarav Deshmukh",
    memberPhone: "9876543211",
    membershipId: "mship-1",
    planName: "Quarterly Pro",
    amount: 3000,
    paymentMode: "upi",
    transactionRef: "UPI/8823411",
    status: "paid",
    notes: "Initial partial payment",
    paidAt: new Date(Date.now() - 10 * 86_400_000).toISOString(),
    receiptId: null,
    receiptNumber: null,
  },
  {
    id: "mpay-2",
    businessId: "biz-1",
    memberId: "mem-2",
    memberName: "Priya Kulkarni",
    memberPhone: "9876543212",
    membershipId: "mship-2",
    planName: "Monthly Strength",
    amount: 1500,
    paymentMode: "cash",
    transactionRef: "CASH-102",
    status: "paid",
    notes: "Full fee",
    paidAt: new Date(Date.now() - 4 * 86_400_000).toISOString(),
    receiptId: null,
    receiptNumber: null,
  },
  {
    id: "mpay-biz2-1",
    businessId: "biz-2",
    memberId: "mem-biz2-1",
    memberName: "Sneha Gupta",
    memberPhone: "9811122233",
    membershipId: "mship-biz2-1",
    planName: "JEE Foundation Monthly",
    amount: 3500,
    paymentMode: "upi",
    transactionRef: "UPI/APX990",
    status: "paid",
    notes: "Monthly tuition",
    paidAt: new Date(Date.now() - 5 * 86_400_000).toISOString(),
    receiptId: null,
    receiptNumber: null,
  },
];

const devAnnouncementDismissals = new Set<string>(); // `${userId}:${announcementId}`

// ============================================================================
// ANNOUNCEMENTS (BUSINESS VIEW)
// ============================================================================

export async function listActiveBusinessAnnouncements(
  businessId: string,
  userId: string
): Promise<BusinessAnnouncementRecord[]> {
  const now = Date.now();
  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const [announcements, dismissals] = await Promise.all([
      prisma.systemAnnouncement.findMany({
        where: { status: "active" },
        orderBy: { createdAt: "desc" },
      }),
      prisma.systemAnnouncementDismissal.findMany({
        where: { userId },
      }),
    ]);
    const dismissedMap = new Map(
      dismissals.map((d) => [d.announcementId, d.announcementUpdatedAt.getTime()])
    );
    return announcements
      .filter((a) => {
        if (a.startsAt && a.startsAt.getTime() > now) return false;
        if (a.endsAt && a.endsAt.getTime() < now) return false;
        if (a.audienceType === "selected") {
          const targets = Array.isArray(a.targetBusinessIds)
            ? (a.targetBusinessIds as string[])
            : [];
          if (!targets.includes(businessId)) return false;
        }
        const dismissedAt = dismissedMap.get(a.id);
        if (dismissedAt !== undefined && dismissedAt >= a.updatedAt.getTime()) return false;
        return true;
      })
      .map((a) => ({
        id: a.id,
        title: a.title,
        message: a.message,
        announcementType: a.announcementType as BusinessAnnouncementRecord["announcementType"],
        startsAt: a.startsAt ? a.startsAt.toISOString() : null,
        endsAt: a.endsAt ? a.endsAt.toISOString() : null,
        updatedAt: a.updatedAt.toISOString(),
      }));
  }

  const all = await listAdminAnnouncements();
  return all
    .filter((a) => {
      if (a.status !== "active") return false;
      if (a.startsAt && new Date(a.startsAt).getTime() > now) return false;
      if (a.endsAt && new Date(a.endsAt).getTime() < now) return false;
      if (a.audienceType === "selected" && !a.targetBusinessIds.includes(businessId)) return false;
      if (devAnnouncementDismissals.has(`${userId}:${a.id}`)) return false;
      return true;
    })
    .map((a) => ({
      id: a.id,
      title: a.title,
      message: a.message,
      announcementType: a.announcementType,
      startsAt: a.startsAt,
      endsAt: a.endsAt,
      updatedAt: a.updatedAt,
    }));
}

export async function dismissBusinessAnnouncement(
  announcementId: string,
  userId: string
): Promise<void> {
  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const ann = await prisma.systemAnnouncement.findUnique({ where: { id: announcementId } });
    if (!ann) return;
    await prisma.systemAnnouncementDismissal.upsert({
      where: { announcementId_userId: { announcementId, userId } },
      create: {
        announcementId,
        userId,
        announcementUpdatedAt: ann.updatedAt,
      },
      update: {
        announcementUpdatedAt: ann.updatedAt,
        dismissedAt: new Date(),
      },
    });
    return;
  }
  devAnnouncementDismissals.add(`${userId}:${announcementId}`);
}

// ============================================================================
// MEMBERSHIP PLANS
// ============================================================================

export async function listBusinessPlans(businessId: string): Promise<BusinessPlanRecord[]> {
  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const [plans, activeMemberships] = await Promise.all([
      prisma.membershipPlan.findMany({
        where: { businessId },
        orderBy: { createdAt: "desc" },
      }),
      prisma.membership.findMany({
        where: { businessId, status: { in: ["active", "expiring_soon"] } },
        select: { planId: true },
      }),
    ]);
    return plans.map((p) => ({
      id: p.id,
      businessId: p.businessId,
      name: p.name,
      durationDays: p.durationDays,
      price: Number(p.price),
      gracePeriodDays: p.gracePeriodDays,
      description: p.description,
      isActive: p.isActive,
      activeMemberCount: activeMemberships.filter((m) => m.planId === p.id).length,
    }));
  }

  return devBusinessPlans
    .filter((p) => p.businessId === businessId)
    .map((p) => ({
      ...p,
      activeMemberCount: devBusinessMembers.filter(
        (m) =>
          m.businessId === businessId &&
          m.lifecycleStatus !== "archived" &&
          m.planId === p.id &&
          (m.status === "active" || m.status === "expiring_soon")
      ).length,
    }));
}

export async function createBusinessPlan(
  businessId: string,
  input: {
    name: string;
    durationDays: number;
    price: number;
    gracePeriodDays?: number;
    description?: string;
  }
): Promise<BusinessPlanRecord> {
  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const created = await prisma.membershipPlan.create({
      data: {
        businessId,
        name: input.name,
        durationDays: input.durationDays,
        price: input.price,
        gracePeriodDays: input.gracePeriodDays ?? 3,
        description: input.description || null,
      },
    });
    return {
      id: created.id,
      businessId: created.businessId,
      name: created.name,
      durationDays: created.durationDays,
      price: Number(created.price),
      gracePeriodDays: created.gracePeriodDays,
      description: created.description,
      isActive: created.isActive,
      activeMemberCount: 0,
    };
  }

  const plan: BusinessPlanRecord = {
    id: `mplan-${crypto.randomBytes(4).toString("hex")}`,
    businessId,
    name: input.name,
    durationDays: input.durationDays,
    price: input.price,
    gracePeriodDays: input.gracePeriodDays ?? 3,
    description: input.description || null,
    isActive: true,
    activeMemberCount: 0,
  };
  devBusinessPlans.unshift(plan);
  return plan;
}

// ============================================================================
// MEMBERS
// ============================================================================

export async function listBusinessMembers(
  businessId: string,
  filters?: { search?: string; status?: string }
): Promise<BusinessMemberRecord[]> {
  let list: BusinessMemberRecord[];

  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const rows = await prisma.member.findMany({
      where: { businessId, lifecycleStatus: { not: "archived" } },
      orderBy: { createdAt: "desc" },
      include: {
        memberships: {
          orderBy: { createdAt: "desc" },
          include: { plan: { select: { name: true } } },
        },
      },
    });

    list = rows.map((m) => {
      const latest = m.memberships[0];
      const totalFinal = m.memberships.reduce((s, ms) => s + Number(ms.finalAmount), 0);
      const totalPaid = m.memberships.reduce((s, ms) => s + Number(ms.paidAmount), 0);
      const totalBalance = m.memberships.reduce((s, ms) => s + Number(ms.balanceAmount), 0);
      const endIso = latest ? latest.endDate.toISOString().slice(0, 10) : null;
      const graceIso = latest ? latest.graceUntilDate.toISOString().slice(0, 10) : null;

      return {
        id: m.id,
        businessId: m.businessId,
        memberCode: m.memberCode,
        fullName: m.fullName,
        phone: m.phone,
        email: m.email,
        gender: m.gender,
        dateOfBirth: m.dateOfBirth ? m.dateOfBirth.toISOString().slice(0, 10) : null,
        joinDate: m.joinDate.toISOString().slice(0, 10),
        status: m.status === "paused" ? "paused" : computeMemberStatus(endIso, graceIso),
        lifecycleStatus: m.lifecycleStatus as "active" | "archived",
        membershipId: latest?.id || null,
        planId: latest?.planId || null,
        planName: latest?.plan.name || null,
        startDate: latest ? latest.startDate.toISOString().slice(0, 10) : null,
        endDate: endIso,
        finalAmount: totalFinal,
        paidAmount: totalPaid,
        balanceAmount: totalBalance,
        notes: m.notes,
      };
    });
  } else {
    list = devBusinessMembers.filter(
      (m) => m.businessId === businessId && m.lifecycleStatus !== "archived"
    );
  }

  const q = (filters?.search || "").trim().toLowerCase();
  const status = (filters?.status || "all").toLowerCase();

  return list.filter((m) => {
    if (status !== "all" && m.status !== status) return false;
    if (q) {
      const hay = `${m.fullName} ${m.phone} ${m.memberCode} ${m.planName || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export async function getBusinessMemberById(
  businessId: string,
  memberId: string
): Promise<BusinessMemberRecord | null> {
  const members = await listBusinessMembers(businessId);
  return members.find((m) => m.id === memberId) || null;
}

export async function createBusinessMember(
  businessId: string,
  input: {
    fullName: string;
    phone: string;
    email?: string;
    gender?: string;
    dateOfBirth?: string;
    planId: string;
    paidAmount: number;
    paymentMode: "upi" | "cash" | "manual_qr";
    discount?: number;
    notes?: string;
  }
): Promise<BusinessMemberRecord> {
  const plans = await listBusinessPlans(businessId);
  const plan = plans.find((p) => p.id === input.planId);
  if (!plan) {
    throw new Error("Selected membership plan was not found for this business.");
  }

  const discount = Math.max(0, input.discount || 0);
  const finalAmount = Math.max(0, plan.price - discount);
  const paidAmount = Math.min(finalAmount, Math.max(0, input.paidAmount));
  const balanceAmount = Math.max(0, finalAmount - paidAmount);
  const start = todayIso();
  const end = addDaysIso(start, plan.durationDays);
  const grace = addDaysIso(end, plan.gracePeriodDays);
  const code = `MEM-${Math.floor(1000 + Math.random() * 9000)}`;
  const digits = input.phone.replace(/\D/g, "");

  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const created = await prisma.$transaction(async (tx) => {
      const member = await tx.member.create({
        data: {
          businessId,
          memberCode: code,
          fullName: input.fullName,
          phone: input.phone,
          phoneDigits: digits,
          email: input.email || null,
          gender: input.gender || null,
          dateOfBirth: input.dateOfBirth ? new Date(`${input.dateOfBirth}T00:00:00.000Z`) : null,
          joinDate: new Date(`${start}T00:00:00.000Z`),
          status: "active",
          notes: input.notes || null,
        },
      });
      const mship = await tx.membership.create({
        data: {
          businessId,
          memberId: member.id,
          planId: plan.id,
          startDate: new Date(`${start}T00:00:00.000Z`),
          endDate: new Date(`${end}T00:00:00.000Z`),
          graceUntilDate: new Date(`${grace}T00:00:00.000Z`),
          planFee: plan.price,
          discount,
          finalAmount,
          paidAmount,
          balanceAmount,
          status: "active",
        },
      });
      if (paidAmount > 0) {
        await tx.memberPayment.create({
          data: {
            businessId,
            membershipId: mship.id,
            memberId: member.id,
            amount: paidAmount,
            paymentMode: input.paymentMode,
            status: "paid",
            notes: "Initial membership payment",
          },
        });
      }
      return member;
    });
    const loaded = await getBusinessMemberById(businessId, created.id);
    if (!loaded) throw new Error("Failed to load created member.");
    return loaded;
  }

  const memberId = `mem-${crypto.randomBytes(4).toString("hex")}`;
  const membershipId = `mship-${crypto.randomBytes(4).toString("hex")}`;
  const rec: BusinessMemberRecord = {
    id: memberId,
    businessId,
    memberCode: code,
    fullName: input.fullName,
    phone: input.phone,
    email: input.email || null,
    gender: input.gender || null,
    dateOfBirth: input.dateOfBirth || null,
    joinDate: start,
    status: computeMemberStatus(end, grace),
    lifecycleStatus: "active",
    membershipId,
    planId: plan.id,
    planName: plan.name,
    startDate: start,
    endDate: end,
    finalAmount,
    paidAmount,
    balanceAmount,
    notes: input.notes || null,
  };
  devBusinessMembers.unshift(rec);
  if (paidAmount > 0) {
    devBusinessPayments.unshift({
      id: `mpay-${crypto.randomBytes(4).toString("hex")}`,
      businessId,
      memberId,
      memberName: rec.fullName,
      memberPhone: rec.phone,
      membershipId,
      planName: plan.name,
      amount: paidAmount,
      paymentMode: input.paymentMode,
      transactionRef: null,
      status: "paid",
      notes: "Initial membership payment",
      paidAt: new Date().toISOString(),
    });
  }
  return rec;
}

export async function updateBusinessMember(
  businessId: string,
  memberId: string,
  patch: {
    fullName?: string;
    phone?: string;
    email?: string | null;
    dateOfBirth?: string | null;
    notes?: string | null;
  }
): Promise<BusinessMemberRecord | null> {
  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const existing = await prisma.member.findFirst({ where: { id: memberId, businessId } });
    if (!existing) return null;
    await prisma.member.update({
      where: { id: memberId },
      data: {
        ...(patch.fullName !== undefined ? { fullName: patch.fullName } : {}),
        ...(patch.phone !== undefined
          ? { phone: patch.phone, phoneDigits: patch.phone.replace(/\D/g, "") }
          : {}),
        ...(patch.email !== undefined ? { email: patch.email } : {}),
        ...(patch.dateOfBirth !== undefined
          ? {
              dateOfBirth: patch.dateOfBirth
                ? new Date(`${patch.dateOfBirth}T00:00:00.000Z`)
                : null,
            }
          : {}),
        ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
      },
    });
    return getBusinessMemberById(businessId, memberId);
  }

  const idx = devBusinessMembers.findIndex(
    (m) => m.id === memberId && m.businessId === businessId
  );
  if (idx === -1) return null;
  devBusinessMembers[idx] = {
    ...devBusinessMembers[idx],
    ...patch,
  };
  return devBusinessMembers[idx];
}

export async function archiveBusinessMember(
  businessId: string,
  memberId: string,
  actorName: string
): Promise<boolean> {
  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const res = await prisma.member.updateMany({
      where: { id: memberId, businessId },
      data: { lifecycleStatus: "archived", archivedAt: new Date(), archivedByName: actorName },
    });
    return res.count > 0;
  }
  const idx = devBusinessMembers.findIndex(
    (m) => m.id === memberId && m.businessId === businessId
  );
  if (idx === -1) return false;
  devBusinessMembers[idx].lifecycleStatus = "archived";
  return true;
}

// ============================================================================
// LEADS
// ============================================================================

export async function listBusinessLeads(
  businessId: string,
  filters?: { search?: string; status?: string; source?: string }
): Promise<BusinessLeadRecord[]> {
  let list: BusinessLeadRecord[];
  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const rows = await prisma.lead.findMany({
      where: { businessId },
      orderBy: { createdAt: "desc" },
    });
    list = rows.map((l) => ({
      id: l.id,
      businessId: l.businessId,
      fullName: l.fullName,
      phone: l.phone,
      email: l.email,
      source: l.source as BusinessLeadRecord["source"],
      status: l.status as BusinessLeadRecord["status"],
      interestedPlanId: l.interestedPlanId,
      nextFollowupDate: l.nextFollowupDate ? l.nextFollowupDate.toISOString().slice(0, 10) : null,
      convertedMemberId: l.convertedMemberId,
      notes: l.notes,
      createdAt: l.createdAt.toISOString(),
    }));
  } else {
    list = devBusinessLeads.filter((l) => l.businessId === businessId);
  }

  const q = (filters?.search || "").trim().toLowerCase();
  return list.filter((l) => {
    if (filters?.status && filters.status !== "all" && l.status !== filters.status) return false;
    if (filters?.source && filters.source !== "all" && l.source !== filters.source) return false;
    if (q && !`${l.fullName} ${l.phone} ${l.notes || ""}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

export async function createBusinessLead(
  businessId: string,
  input: {
    fullName: string;
    phone: string;
    email?: string;
    source: BusinessLeadRecord["source"];
    interestedPlanId?: string;
    nextFollowupDate?: string;
    notes?: string;
  }
): Promise<BusinessLeadRecord> {
  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const created = await prisma.lead.create({
      data: {
        businessId,
        fullName: input.fullName,
        phone: input.phone,
        phoneDigits: input.phone.replace(/\D/g, ""),
        email: input.email || null,
        source: input.source,
        status: "new",
        interestedPlanId: input.interestedPlanId || null,
        nextFollowupDate: input.nextFollowupDate
          ? new Date(`${input.nextFollowupDate}T00:00:00.000Z`)
          : null,
        notes: input.notes || null,
      },
    });
    return {
      id: created.id,
      businessId: created.businessId,
      fullName: created.fullName,
      phone: created.phone,
      email: created.email,
      source: created.source as BusinessLeadRecord["source"],
      status: created.status as BusinessLeadRecord["status"],
      interestedPlanId: created.interestedPlanId,
      nextFollowupDate: created.nextFollowupDate
        ? created.nextFollowupDate.toISOString().slice(0, 10)
        : null,
      convertedMemberId: created.convertedMemberId,
      notes: created.notes,
      createdAt: created.createdAt.toISOString(),
    };
  }

  const lead: BusinessLeadRecord = {
    id: `lead-${crypto.randomBytes(4).toString("hex")}`,
    businessId,
    fullName: input.fullName,
    phone: input.phone,
    email: input.email || null,
    source: input.source,
    status: "new",
    interestedPlanId: input.interestedPlanId || null,
    nextFollowupDate: input.nextFollowupDate || null,
    convertedMemberId: null,
    notes: input.notes || null,
    createdAt: new Date().toISOString(),
  };
  devBusinessLeads.unshift(lead);
  return lead;
}

export async function updateBusinessLead(
  businessId: string,
  leadId: string,
  patch: Partial<Pick<BusinessLeadRecord, "status" | "nextFollowupDate" | "notes">>
): Promise<BusinessLeadRecord | null> {
  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const existing = await prisma.lead.findFirst({ where: { id: leadId, businessId } });
    if (!existing) return null;
    const updated = await prisma.lead.update({
      where: { id: leadId },
      data: {
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
        ...(patch.nextFollowupDate !== undefined
          ? {
              nextFollowupDate: patch.nextFollowupDate
                ? new Date(`${patch.nextFollowupDate}T00:00:00.000Z`)
                : null,
            }
          : {}),
      },
    });
    return {
      id: updated.id,
      businessId: updated.businessId,
      fullName: updated.fullName,
      phone: updated.phone,
      email: updated.email,
      source: updated.source as BusinessLeadRecord["source"],
      status: updated.status as BusinessLeadRecord["status"],
      interestedPlanId: updated.interestedPlanId,
      nextFollowupDate: updated.nextFollowupDate
        ? updated.nextFollowupDate.toISOString().slice(0, 10)
        : null,
      convertedMemberId: updated.convertedMemberId,
      notes: updated.notes,
      createdAt: updated.createdAt.toISOString(),
    };
  }

  const idx = devBusinessLeads.findIndex((l) => l.id === leadId && l.businessId === businessId);
  if (idx === -1) return null;
  devBusinessLeads[idx] = { ...devBusinessLeads[idx], ...patch };
  return devBusinessLeads[idx];
}

export async function convertBusinessLeadToMember(
  businessId: string,
  leadId: string,
  input: { planId: string; paidAmount: number; paymentMode: "upi" | "cash" | "manual_qr" }
): Promise<
  | { ok: true; member: BusinessMemberRecord; lead: BusinessLeadRecord }
  | { ok: false; status: number; error: string }
> {
  const leads = await listBusinessLeads(businessId);
  const lead = leads.find((l) => l.id === leadId);
  if (!lead) return { ok: false, status: 404, error: "Lead not found." };
  if (lead.status === "converted" || lead.convertedMemberId) {
    return { ok: false, status: 409, error: "This lead has already been converted to a member." };
  }

  const member = await createBusinessMember(businessId, {
    fullName: lead.fullName,
    phone: lead.phone,
    email: lead.email || undefined,
    planId: input.planId,
    paidAmount: input.paidAmount,
    paymentMode: input.paymentMode,
    notes: lead.notes || undefined,
  });

  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    await prisma.lead.update({
      where: { id: leadId },
      data: { status: "converted", convertedMemberId: member.id },
    });
  } else {
    const idx = devBusinessLeads.findIndex((l) => l.id === leadId && l.businessId === businessId);
    if (idx !== -1) {
      devBusinessLeads[idx] = {
        ...devBusinessLeads[idx],
        status: "converted",
        convertedMemberId: member.id,
      };
    }
  }

  return {
    ok: true,
    member,
    lead: { ...lead, status: "converted", convertedMemberId: member.id },
  };
}

// ============================================================================
// DASHBOARD AGGREGATION
// ============================================================================

export async function getBusinessDashboard(businessId: string): Promise<BusinessDashboardResponse> {
  const [members, leads] = await Promise.all([
    listBusinessMembers(businessId),
    listBusinessLeads(businessId),
  ]);

  let payments: BusinessPaymentRecord[];
  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const rows = await prisma.memberPayment.findMany({
      where: { businessId },
      orderBy: { paidAt: "desc" },
      take: 25,
      include: {
        member: { select: { fullName: true, phone: true } },
        membership: { include: { plan: { select: { name: true } } } },
        receipt: { select: { id: true, receiptNumber: true } },
      },
    });
    payments = rows.map((p) => ({
      id: p.id,
      businessId: p.businessId,
      memberId: p.memberId,
      memberName: p.member.fullName,
      memberPhone: p.member.phone,
      membershipId: p.membershipId,
      planName: p.membership.plan.name,
      amount: Number(p.amount),
      paymentMode: p.paymentMode as BusinessPaymentRecord["paymentMode"],
      transactionRef: p.transactionRef,
      status: p.status,
      notes: p.notes,
      paidAt: p.paidAt.toISOString(),
      receiptId: p.receipt?.id || null,
      receiptNumber: p.receipt?.receiptNumber || null,
    }));
  } else {
    payments = devBusinessPayments.filter((p) => p.businessId === businessId);
  }

  const activeMembers = members.filter(
    (m) => m.status === "active" || m.status === "expiring_soon"
  ).length;
  const expiringSoon = members.filter((m) => m.status === "expiring_soon").length;
  const expiredMembers = members.filter((m) => m.status === "expired").length;
  const outstandingBalance = members.reduce((sum, m) => sum + m.balanceAmount, 0);
  const totalCollected = payments
    .filter((p) => p.status !== "refunded")
    .reduce((sum, p) => sum + p.amount, 0);

  return {
    kpis: {
      totalMembers: members.length,
      activeMembers,
      expiringSoon,
      expiredMembers,
      totalLeads: leads.filter((l) => l.status !== "converted" && l.status !== "lost").length,
      outstandingBalance,
      totalCollected,
    },
    charts: {
      memberHealth: [
        { label: "Active", value: members.filter((m) => m.status === "active").length, color: "#16A34A" },
        { label: "Expiring Soon", value: expiringSoon, color: "#F59E0B" },
        { label: "Expired", value: expiredMembers, color: "#E11D48" },
      ],
      recentCollections: payments.slice(0, 6).reverse().map((p) => ({
        label: p.memberName.split(" ")[0],
        value: p.amount,
      })),
    },
    urgentRenewals: members
      .filter((m) => m.status === "expiring_soon" || m.status === "expired")
      .slice(0, 6),
    recentPayments: payments.slice(0, 6),
  };
}
