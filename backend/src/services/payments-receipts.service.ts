import crypto from "crypto";
import PDFDocument from "pdfkit";
import type { BusinessMemberRecord, BusinessPaymentRecord } from "@shared/types/business";
import type {
  PaymentReceiptRecord,
  PaymentReceiptSnapshot,
  ReceiptBrandingConfig,
} from "@shared/types/receipts";
import { env } from "../config/env";
import { getPrismaClient } from "../config/prisma";
import { amountToIndianWords } from "../utils/amount-in-words";
import {
  devBusinessMembers,
  devBusinessPayments,
  devBusinessPlans,
} from "./business.service";

// A5 Portrait dimensions in PDF points (148 x 210 mm)
const A5_WIDTH_PT = 419.53;
const A5_HEIGHT_PT = 595.28;

function toPaise(n: number): number {
  return Math.round(n * 100);
}

function fromPaise(p: number): number {
  return Math.round(p) / 100;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIso(dateIso: string, days: number): string {
  const dt = new Date(`${dateIso.slice(0, 10)}T00:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

// Local dev stores for receipts & branding (used strictly when !env.hasDatabaseUrl)
const devReceiptBranding = new Map<string, ReceiptBrandingConfig>([
  [
    "biz-1",
    {
      businessName: "Elite Fitness & CrossFit Gym",
      address: "Plot 42, 2nd Floor, MG Road, Indiranagar, Bengaluru",
      phone: "+91 98765 43210",
      email: "contact@elitefit.com",
      website: "https://memsubs.plansubs.com/elite",
      brandColor: "#581C87",
      footerMessage: "Thank you for your payment! Wishing you great progress ahead.",
      signatureLabel: "Authorized Signatory",
    },
  ],
  [
    "biz-2",
    {
      businessName: "Apex Coaching Classes",
      address: "Building B, Sector 14, Rohini, New Delhi",
      phone: "+91 98230 11223",
      email: "admin@apexclasses.in",
      website: "",
      brandColor: "#581C87",
      footerMessage: "Thank you for your payment!",
      signatureLabel: "Director",
    },
  ],
]);

const devReceipts = new Map<string, PaymentReceiptRecord>(); // receiptId -> record
const devReceiptsByPayment = new Map<string, string>(); // paymentId -> receiptId

function defaultBranding(businessName = "MemSubs Workspace"): ReceiptBrandingConfig {
  return {
    businessName,
    address: "",
    phone: "",
    email: "",
    website: "",
    brandColor: "#581C87",
    footerMessage: "Thank you for your payment!",
    signatureLabel: "Authorized Signatory",
  };
}

export async function getReceiptBranding(businessId: string): Promise<ReceiptBrandingConfig> {
  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const biz = await prisma.business.findUnique({ where: { id: businessId } });
    if (!biz) return defaultBranding();
    const saved =
      biz.receiptBranding && typeof biz.receiptBranding === "object"
        ? (biz.receiptBranding as Partial<ReceiptBrandingConfig>)
        : {};
    return {
      businessName: saved.businessName || biz.name,
      address: saved.address ?? biz.address ?? "",
      phone: saved.phone ?? biz.phone ?? "",
      email: saved.email ?? biz.email ?? "",
      website: saved.website ?? (biz.publicUsername ? `/${biz.publicUsername}` : ""),
      brandColor: saved.brandColor || "#581C87",
      footerMessage: saved.footerMessage || "Thank you for your payment!",
      signatureLabel: saved.signatureLabel ?? "Authorized Signatory",
    };
  }
  return devReceiptBranding.get(businessId) || defaultBranding();
}

export async function updateReceiptBranding(
  businessId: string,
  patch: Partial<ReceiptBrandingConfig>
): Promise<ReceiptBrandingConfig> {
  const current = await getReceiptBranding(businessId);
  const next: ReceiptBrandingConfig = {
    ...current,
    ...patch,
  };
  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    await prisma.business.update({
      where: { id: businessId },
      data: { receiptBranding: next as unknown as object },
    });
    return next;
  }
  devReceiptBranding.set(businessId, next);
  return next;
}

// ============================================================================
// PAYMENTS LIST, COLLECTION & RENEWAL
// ============================================================================

export async function listBusinessPayments(businessId: string): Promise<BusinessPaymentRecord[]> {
  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const rows = await prisma.memberPayment.findMany({
      where: { businessId },
      orderBy: { paidAt: "desc" },
      include: {
        member: { select: { fullName: true, phone: true } },
        membership: { include: { plan: { select: { name: true } } } },
        receipt: { select: { id: true, receiptNumber: true } },
      },
    });
    return rows.map((p) => ({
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
  }

  return devBusinessPayments
    .filter((p) => p.businessId === businessId)
    .map((p) => {
      const rid = devReceiptsByPayment.get(p.id) || null;
      const rec = rid ? devReceipts.get(rid) : null;
      return {
        ...p,
        receiptId: rec?.id || null,
        receiptNumber: rec?.receiptNumber || null,
      };
    });
}

async function issueImmutableReceipt(params: {
  businessId: string;
  memberId: string;
  memberName: string;
  memberCode: string;
  memberPhone: string;
  memberPaymentId: string;
  planName: string;
  paymentMethod: string;
  transactionRef: string;
  amountReceived: number;
  remainingBalance: number;
  paymentDate: string;
  actorUserId: string;
  actorName: string;
}): Promise<PaymentReceiptRecord> {
  const branding = await getReceiptBranding(params.businessId);
  const receiptNumber = `RCP-${new Date().getFullYear()}-${String(
    Math.floor(100000 + Math.random() * 900000)
  )}`;
  const receiptDate = todayIso();

  const snapshot: PaymentReceiptSnapshot = {
    receiptNumber,
    receiptDate,
    paymentDate: params.paymentDate.slice(0, 10),
    memberName: params.memberName,
    memberCode: params.memberCode,
    memberPhone: params.memberPhone,
    planName: params.planName,
    paymentMethod: params.paymentMethod.toUpperCase(),
    transactionRef: params.transactionRef || "—",
    amountReceived: params.amountReceived,
    remainingBalance: params.remainingBalance,
    amountInWords: amountToIndianWords(params.amountReceived),
    branding,
  };

  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const existing = await prisma.paymentReceipt.findUnique({
      where: { memberPaymentId: params.memberPaymentId },
    });
    if (existing) {
      return {
        id: existing.id,
        businessId: existing.businessId,
        memberId: existing.memberId,
        memberPaymentId: existing.memberPaymentId,
        receiptNumber: existing.receiptNumber,
        snapshot: existing.snapshotJson as unknown as PaymentReceiptSnapshot,
        issuedByName: existing.issuedByName,
        issuedAt: existing.issuedAt.toISOString(),
      };
    }

    const created = await prisma.paymentReceipt.create({
      data: {
        businessId: params.businessId,
        memberId: params.memberId,
        memberPaymentId: params.memberPaymentId,
        receiptNumber,
        snapshotJson: snapshot as unknown as object,
        issuedByUserId: params.actorUserId,
        issuedByName: params.actorName,
      },
    });
    return {
      id: created.id,
      businessId: created.businessId,
      memberId: created.memberId,
      memberPaymentId: created.memberPaymentId,
      receiptNumber: created.receiptNumber,
      snapshot,
      issuedByName: created.issuedByName,
      issuedAt: created.issuedAt.toISOString(),
    };
  }

  const existingId = devReceiptsByPayment.get(params.memberPaymentId);
  if (existingId && devReceipts.has(existingId)) {
    return devReceipts.get(existingId)!;
  }

  const rec: PaymentReceiptRecord = {
    id: `rcp-${crypto.randomBytes(4).toString("hex")}`,
    businessId: params.businessId,
    memberId: params.memberId,
    memberPaymentId: params.memberPaymentId,
    receiptNumber,
    snapshot,
    issuedByName: params.actorName,
    issuedAt: new Date().toISOString(),
  };
  devReceipts.set(rec.id, rec);
  devReceiptsByPayment.set(params.memberPaymentId, rec.id);
  return rec;
}

export async function collectMemberPayment(params: {
  businessId: string;
  memberId: string;
  amount: number;
  paymentMode: "upi" | "cash" | "manual_qr";
  transactionRef?: string;
  notes?: string;
  actorUserId: string;
  actorName: string;
  paymentReceiptEnabled: boolean;
}): Promise<
  | { ok: true; payment: BusinessPaymentRecord; receipt: PaymentReceiptRecord | null }
  | { ok: false; status: number; error: string }
> {
  const amtPaise = toPaise(params.amount);
  if (amtPaise <= 0) {
    return { ok: false, status: 400, error: "Payment amount must be greater than zero." };
  }

  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const member = await prisma.member.findFirst({
      where: { id: params.memberId, businessId: params.businessId },
      include: {
        memberships: {
          orderBy: { createdAt: "asc" },
          include: { plan: { select: { name: true } } },
        },
      },
    });
    if (!member) return { ok: false, status: 404, error: "Member not found." };

    const targetMembership =
      member.memberships.find((m) => toPaise(Number(m.balanceAmount)) > 0) ||
      member.memberships[member.memberships.length - 1];
    if (!targetMembership) {
      return { ok: false, status: 400, error: "Member has no active membership." };
    }

    const currentBalPaise = toPaise(Number(targetMembership.balanceAmount));
    if (amtPaise > currentBalPaise) {
      return {
        ok: false,
        status: 400,
        error: `Amount exceeds remaining balance of ₹${fromPaise(currentBalPaise)}.`,
      };
    }

    const nextPaid = fromPaise(toPaise(Number(targetMembership.paidAmount)) + amtPaise);
    const nextBalance = fromPaise(currentBalPaise - amtPaise);

    const created = await prisma.$transaction(async (tx) => {
      await tx.membership.update({
        where: { id: targetMembership.id },
        data: { paidAmount: nextPaid, balanceAmount: nextBalance },
      });
      return tx.memberPayment.create({
        data: {
          businessId: params.businessId,
          membershipId: targetMembership.id,
          memberId: member.id,
          amount: fromPaise(amtPaise),
          paymentMode: params.paymentMode,
          transactionRef: params.transactionRef || null,
          status: "paid",
          notes: params.notes || "Balance collection",
        },
      });
    });

    const receipt = params.paymentReceiptEnabled
      ? await issueImmutableReceipt({
          businessId: params.businessId,
          memberId: member.id,
          memberName: member.fullName,
          memberCode: member.memberCode,
          memberPhone: member.phone,
          memberPaymentId: created.id,
          planName: targetMembership.plan.name,
          paymentMethod: created.paymentMode,
          transactionRef: created.transactionRef || "",
          amountReceived: Number(created.amount),
          remainingBalance: nextBalance,
          paymentDate: created.paidAt.toISOString(),
          actorUserId: params.actorUserId,
          actorName: params.actorName,
        })
      : null;

    return {
      ok: true,
      payment: {
        id: created.id,
        businessId: created.businessId,
        memberId: member.id,
        memberName: member.fullName,
        memberPhone: member.phone,
        membershipId: created.membershipId,
        planName: targetMembership.plan.name,
        amount: Number(created.amount),
        paymentMode: created.paymentMode as BusinessPaymentRecord["paymentMode"],
        transactionRef: created.transactionRef,
        status: created.status,
        notes: created.notes,
        paidAt: created.paidAt.toISOString(),
        receiptId: receipt?.id || null,
        receiptNumber: receipt?.receiptNumber || null,
      },
      receipt,
    };
  }

  // Local dev fallback
  const idx = devBusinessMembers.findIndex(
    (m) => m.id === params.memberId && m.businessId === params.businessId
  );
  if (idx === -1) return { ok: false, status: 404, error: "Member not found." };
  const member = devBusinessMembers[idx];
  const currentBalPaise = toPaise(member.balanceAmount);
  if (amtPaise > currentBalPaise) {
    return {
      ok: false,
      status: 400,
      error: `Amount exceeds remaining balance of ₹${fromPaise(currentBalPaise)}.`,
    };
  }

  const nextPaid = fromPaise(toPaise(member.paidAmount) + amtPaise);
  const nextBalance = fromPaise(currentBalPaise - amtPaise);
  devBusinessMembers[idx] = {
    ...member,
    paidAmount: nextPaid,
    balanceAmount: nextBalance,
  };

  const paymentId = `mpay-${crypto.randomBytes(4).toString("hex")}`;
  const paidAt = new Date().toISOString();
  const payment: BusinessPaymentRecord = {
    id: paymentId,
    businessId: params.businessId,
    memberId: member.id,
    memberName: member.fullName,
    memberPhone: member.phone,
    membershipId: member.membershipId || "mship-dev",
    planName: member.planName || "Membership",
    amount: fromPaise(amtPaise),
    paymentMode: params.paymentMode,
    transactionRef: params.transactionRef || null,
    status: "paid",
    notes: params.notes || "Balance collection",
    paidAt,
    receiptId: null,
    receiptNumber: null,
  };
  devBusinessPayments.unshift(payment);

  const receipt = params.paymentReceiptEnabled
    ? await issueImmutableReceipt({
        businessId: params.businessId,
        memberId: member.id,
        memberName: member.fullName,
        memberCode: member.memberCode,
        memberPhone: member.phone,
        memberPaymentId: paymentId,
        planName: payment.planName,
        paymentMethod: payment.paymentMode,
        transactionRef: payment.transactionRef || "",
        amountReceived: payment.amount,
        remainingBalance: nextBalance,
        paymentDate: paidAt,
        actorUserId: params.actorUserId,
        actorName: params.actorName,
      })
    : null;

  payment.receiptId = receipt?.id || null;
  payment.receiptNumber = receipt?.receiptNumber || null;

  return { ok: true, payment, receipt };
}

export async function renewBusinessMembership(params: {
  businessId: string;
  memberId: string;
  planId: string;
  paidAmount: number;
  discount?: number;
  paymentMode: "upi" | "cash" | "manual_qr";
  transactionRef?: string;
  actorUserId: string;
  actorName: string;
  paymentReceiptEnabled: boolean;
}): Promise<
  | {
      ok: true;
      member: BusinessMemberRecord;
      payment: BusinessPaymentRecord | null;
      receipt: PaymentReceiptRecord | null;
    }
  | { ok: false; status: number; error: string }
> {
  const discountPaise = toPaise(Math.max(0, params.discount || 0));

  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const [member, plan] = await Promise.all([
      prisma.member.findFirst({ where: { id: params.memberId, businessId: params.businessId } }),
      prisma.membershipPlan.findFirst({ where: { id: params.planId, businessId: params.businessId } }),
    ]);
    if (!member) return { ok: false, status: 404, error: "Member not found." };
    if (!plan) return { ok: false, status: 404, error: "Plan not found." };

    const finalPaise = Math.max(0, toPaise(Number(plan.price)) - discountPaise);
    const paidPaise = Math.min(finalPaise, toPaise(Math.max(0, params.paidAmount)));
    const balPaise = Math.max(0, finalPaise - paidPaise);
    const start = todayIso();
    const end = addDaysIso(start, plan.durationDays);
    const grace = addDaysIso(end, plan.gracePeriodDays);

    const { payment: createdPay } = await prisma.$transaction(async (tx) => {
      const mship = await tx.membership.create({
        data: {
          businessId: params.businessId,
          memberId: member.id,
          planId: plan.id,
          startDate: new Date(`${start}T00:00:00.000Z`),
          endDate: new Date(`${end}T00:00:00.000Z`),
          graceUntilDate: new Date(`${grace}T00:00:00.000Z`),
          planFee: plan.price,
          discount: fromPaise(discountPaise),
          finalAmount: fromPaise(finalPaise),
          paidAmount: fromPaise(paidPaise),
          balanceAmount: fromPaise(balPaise),
          status: "active",
          actionType: "renewal",
        },
      });
      await tx.member.update({ where: { id: member.id }, data: { status: "active" } });
      const pay =
        paidPaise > 0
          ? await tx.memberPayment.create({
              data: {
                businessId: params.businessId,
                membershipId: mship.id,
                memberId: member.id,
                amount: fromPaise(paidPaise),
                paymentMode: params.paymentMode,
                transactionRef: params.transactionRef || null,
                status: "paid",
                notes: `Renewal — ${plan.name}`,
              },
            })
          : null;
      return { mship, payment: pay };
    });

    const receipt =
      createdPay && params.paymentReceiptEnabled
        ? await issueImmutableReceipt({
            businessId: params.businessId,
            memberId: member.id,
            memberName: member.fullName,
            memberCode: member.memberCode,
            memberPhone: member.phone,
            memberPaymentId: createdPay.id,
            planName: plan.name,
            paymentMethod: createdPay.paymentMode,
            transactionRef: createdPay.transactionRef || "",
            amountReceived: Number(createdPay.amount),
            remainingBalance: fromPaise(balPaise),
            paymentDate: createdPay.paidAt.toISOString(),
            actorUserId: params.actorUserId,
            actorName: params.actorName,
          })
        : null;

    return {
      ok: true,
      member: {
        id: member.id,
        businessId: member.businessId,
        memberCode: member.memberCode,
        fullName: member.fullName,
        phone: member.phone,
        email: member.email,
        gender: member.gender,
        dateOfBirth: member.dateOfBirth ? member.dateOfBirth.toISOString().slice(0, 10) : null,
        joinDate: member.joinDate.toISOString().slice(0, 10),
        status: "active",
        lifecycleStatus: "active",
        membershipId: createdPay?.membershipId || null,
        planId: plan.id,
        planName: plan.name,
        startDate: start,
        endDate: end,
        finalAmount: fromPaise(finalPaise),
        paidAmount: fromPaise(paidPaise),
        balanceAmount: fromPaise(balPaise),
        notes: member.notes,
      },
      payment: createdPay
        ? {
            id: createdPay.id,
            businessId: createdPay.businessId,
            memberId: member.id,
            memberName: member.fullName,
            memberPhone: member.phone,
            membershipId: createdPay.membershipId,
            planName: plan.name,
            amount: Number(createdPay.amount),
            paymentMode: createdPay.paymentMode as BusinessPaymentRecord["paymentMode"],
            transactionRef: createdPay.transactionRef,
            status: createdPay.status,
            notes: createdPay.notes,
            paidAt: createdPay.paidAt.toISOString(),
            receiptId: receipt?.id || null,
            receiptNumber: receipt?.receiptNumber || null,
          }
        : null,
      receipt,
    };
  }

  // Local dev fallback
  const mIdx = devBusinessMembers.findIndex(
    (m) => m.id === params.memberId && m.businessId === params.businessId
  );
  if (mIdx === -1) return { ok: false, status: 404, error: "Member not found." };
  const plan = devBusinessPlans.find(
    (p) => p.id === params.planId && p.businessId === params.businessId
  );
  if (!plan) return { ok: false, status: 404, error: "Plan not found." };

  const prev = devBusinessMembers[mIdx];
  const finalPaise = Math.max(0, toPaise(plan.price) - discountPaise);
  const paidPaise = Math.min(finalPaise, toPaise(Math.max(0, params.paidAmount)));
  const newBalPaise = Math.max(0, finalPaise - paidPaise);
  const totalBalancePaise = toPaise(prev.balanceAmount) + newBalPaise;

  const start = prev.endDate && prev.endDate >= todayIso() ? addDaysIso(prev.endDate, 1) : todayIso();
  const end = addDaysIso(start, plan.durationDays);
  const newMembershipId = `mship-${crypto.randomBytes(4).toString("hex")}`;

  const updatedMember: BusinessMemberRecord = {
    ...prev,
    status: "active",
    membershipId: newMembershipId,
    planId: plan.id,
    planName: plan.name,
    startDate: start,
    endDate: end,
    finalAmount: fromPaise(toPaise(prev.finalAmount) + finalPaise),
    paidAmount: fromPaise(toPaise(prev.paidAmount) + paidPaise),
    balanceAmount: fromPaise(totalBalancePaise),
  };
  devBusinessMembers[mIdx] = updatedMember;

  let payment: BusinessPaymentRecord | null = null;
  let receipt: PaymentReceiptRecord | null = null;
  if (paidPaise > 0) {
    const paymentId = `mpay-${crypto.randomBytes(4).toString("hex")}`;
    const paidAt = new Date().toISOString();
    payment = {
      id: paymentId,
      businessId: params.businessId,
      memberId: prev.id,
      memberName: prev.fullName,
      memberPhone: prev.phone,
      membershipId: newMembershipId,
      planName: plan.name,
      amount: fromPaise(paidPaise),
      paymentMode: params.paymentMode,
      transactionRef: params.transactionRef || null,
      status: "paid",
      notes: `Renewal — ${plan.name}`,
      paidAt,
    };
    devBusinessPayments.unshift(payment);
    if (params.paymentReceiptEnabled) {
      receipt = await issueImmutableReceipt({
        businessId: params.businessId,
        memberId: prev.id,
        memberName: prev.fullName,
        memberCode: prev.memberCode,
        memberPhone: prev.phone,
        memberPaymentId: paymentId,
        planName: plan.name,
        paymentMethod: payment.paymentMode,
        transactionRef: payment.transactionRef || "",
        amountReceived: payment.amount,
        remainingBalance: updatedMember.balanceAmount,
        paymentDate: paidAt,
        actorUserId: params.actorUserId,
        actorName: params.actorName,
      });
      payment.receiptId = receipt.id;
      payment.receiptNumber = receipt.receiptNumber;
    }
  }

  return { ok: true, member: updatedMember, payment, receipt };
}

export async function getOrIssueReceiptForPayment(params: {
  businessId: string;
  paymentId: string;
  actorUserId: string;
  actorName: string;
}): Promise<PaymentReceiptRecord | null> {
  const payments = await listBusinessPayments(params.businessId);
  const payment = payments.find((p) => p.id === params.paymentId);
  if (!payment) return null;

  if (payment.receiptId) {
    const existing = await getReceiptById(params.businessId, payment.receiptId);
    if (existing) return existing;
  }

  const member = devBusinessMembers.find(
    (m) => m.id === payment.memberId && m.businessId === params.businessId
  );

  return issueImmutableReceipt({
    businessId: params.businessId,
    memberId: payment.memberId,
    memberName: payment.memberName,
    memberCode: member?.memberCode || "MEM",
    memberPhone: payment.memberPhone,
    memberPaymentId: payment.id,
    planName: payment.planName,
    paymentMethod: payment.paymentMode,
    transactionRef: payment.transactionRef || "",
    amountReceived: payment.amount,
    remainingBalance: member?.balanceAmount ?? 0,
    paymentDate: payment.paidAt,
    actorUserId: params.actorUserId,
    actorName: params.actorName,
  });
}

export async function getReceiptById(
  businessId: string,
  receiptId: string
): Promise<PaymentReceiptRecord | null> {
  if (env.hasDatabaseUrl) {
    const prisma = getPrismaClient();
    const rec = await prisma.paymentReceipt.findFirst({
      where: { id: receiptId, businessId },
    });
    if (!rec) return null;
    return {
      id: rec.id,
      businessId: rec.businessId,
      memberId: rec.memberId,
      memberPaymentId: rec.memberPaymentId,
      receiptNumber: rec.receiptNumber,
      snapshot: rec.snapshotJson as unknown as PaymentReceiptSnapshot,
      issuedByName: rec.issuedByName,
      issuedAt: rec.issuedAt.toISOString(),
    };
  }

  const rec = devReceipts.get(receiptId);
  if (!rec || rec.businessId !== businessId) return null;
  return rec;
}

// ============================================================================
// REAL A5 PORTRAIT PDF GENERATOR (148 x 210 mm via pdfkit)
// ============================================================================

export function renderA5ReceiptPdf(receipt: PaymentReceiptRecord): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const s = receipt.snapshot;
    const brandColor = /^#[0-9A-Fa-f]{6}$/.test(s.branding.brandColor)
      ? s.branding.brandColor
      : "#581C87";

    const doc = new PDFDocument({
      size: [A5_WIDTH_PT, A5_HEIGHT_PT],
      margin: 28,
      info: {
        Title: `Payment Receipt ${s.receiptNumber}`,
        Author: s.branding.businessName,
      },
    });

    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    // Top Brand Header Banner
    doc.rect(0, 0, A5_WIDTH_PT, 84).fill(brandColor);
    doc
      .fillColor("#FFFFFF")
      .font("Helvetica-Bold")
      .fontSize(15)
      .text(s.branding.businessName, 28, 20, { width: 240 });

    const contactLine = [s.branding.phone, s.branding.email].filter(Boolean).join(" • ");
    if (contactLine) {
      doc.font("Helvetica").fontSize(8).fillColor("#EDE9FE").text(contactLine, 28, 40, { width: 240 });
    }
    if (s.branding.address) {
      doc.font("Helvetica").fontSize(7.5).fillColor("#EDE9FE").text(s.branding.address, 28, 53, {
        width: 240,
      });
    }

    doc
      .font("Helvetica-Bold")
      .fontSize(11)
      .fillColor("#FFFFFF")
      .text("PAYMENT RECEIPT", 260, 22, { width: 132, align: "right" });
    doc
      .font("Helvetica")
      .fontSize(9)
      .fillColor("#EDE9FE")
      .text(s.receiptNumber, 260, 39, { width: 132, align: "right" });

    // Metadata Row
    let y = 104;
    doc.fillColor("#716879").font("Helvetica").fontSize(8.5);
    doc.text(`Receipt Date: ${s.receiptDate}`, 28, y);
    doc.text(`Payment Date: ${s.paymentDate}`, 220, y, { width: 172, align: "right" });

    y += 18;
    doc.moveTo(28, y).lineTo(A5_WIDTH_PT - 28, y).strokeColor("#EAE5EF").lineWidth(1).stroke();
    y += 14;

    // Details Table
    const rows: Array<[string, string]> = [
      ["Member Name", `${s.memberName} (${s.memberCode})`],
      ["Mobile Number", s.memberPhone],
      ["Membership Plan", s.planName],
      ["Payment Method", s.paymentMethod],
      ["Transaction Ref", s.transactionRef],
    ];

    for (const [label, value] of rows) {
      doc.font("Helvetica").fontSize(9).fillColor("#716879").text(label, 28, y, { width: 130 });
      doc
        .font("Helvetica-Bold")
        .fontSize(9)
        .fillColor("#18121F")
        .text(value, 160, y, { width: A5_WIDTH_PT - 188, align: "right" });
      y += 22;
    }

    y += 6;
    // Highlighted Amount Box
    doc.roundedRect(28, y, A5_WIDTH_PT - 56, 62, 8).fill("#FAF7FC").stroke("#EAE5EF");
    doc
      .font("Helvetica-Bold")
      .fontSize(10)
      .fillColor("#581C87")
      .text("Amount Received", 40, y + 12);
    doc
      .font("Helvetica-Bold")
      .fontSize(16)
      .fillColor("#166534")
      .text(`INR ${s.amountReceived.toLocaleString("en-IN")}`, 180, y + 10, {
        width: A5_WIDTH_PT - 220,
        align: "right",
      });
    doc
      .font("Helvetica")
      .fontSize(8.5)
      .fillColor("#716879")
      .text("Remaining Balance", 40, y + 38);
    doc
      .font("Helvetica-Bold")
      .fontSize(9.5)
      .fillColor(s.remainingBalance > 0 ? "#BE123C" : "#166534")
      .text(
        s.remainingBalance > 0
          ? `INR ${s.remainingBalance.toLocaleString("en-IN")}`
          : "Cleared (INR 0)",
        180,
        y + 38,
        { width: A5_WIDTH_PT - 220, align: "right" }
      );

    y += 78;
    // Amount in Words
    doc
      .font("Helvetica-Bold")
      .fontSize(8)
      .fillColor("#716879")
      .text("AMOUNT IN WORDS", 28, y);
    y += 12;
    doc
      .font("Helvetica")
      .fontSize(9)
      .fillColor("#18121F")
      .text(s.amountInWords, 28, y, { width: A5_WIDTH_PT - 56 });

    // Footer & Signature
    const footerTop = A5_HEIGHT_PT - 115;
    doc.moveTo(28, footerTop).lineTo(A5_WIDTH_PT - 28, footerTop).strokeColor("#EAE5EF").stroke();
    doc
      .font("Helvetica")
      .fontSize(8.5)
      .fillColor("#18121F")
      .text(s.branding.footerMessage, 28, footerTop + 12, { width: 220 });

    if (s.branding.signatureLabel) {
      doc
        .moveTo(A5_WIDTH_PT - 140, footerTop + 36)
        .lineTo(A5_WIDTH_PT - 28, footerTop + 36)
        .strokeColor("#716879")
        .stroke();
      doc
        .font("Helvetica")
        .fontSize(8)
        .fillColor("#716879")
        .text(s.branding.signatureLabel, A5_WIDTH_PT - 145, footerTop + 42, {
          width: 117,
          align: "center",
        });
    }

    doc
      .font("Helvetica")
      .fontSize(7.5)
      .fillColor("#94A3B8")
      .text(
        "This is a computer-generated payment receipt and does not require a physical stamp.",
        28,
        A5_HEIGHT_PT - 34,
        { width: A5_WIDTH_PT - 56, align: "center" }
      );

    doc.end();
  });
}
