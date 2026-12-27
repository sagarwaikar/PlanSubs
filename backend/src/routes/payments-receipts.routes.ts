import { Router } from "express";
import { z } from "zod";
import { requireFeature } from "../middleware/auth.middleware";
import { requireTenant } from "../middleware/tenant.middleware";
import {
  collectMemberPayment,
  getOrIssueReceiptForPayment,
  getReceiptBranding,
  getReceiptById,
  listBusinessPayments,
  renderA5ReceiptPdf,
  renewBusinessMembership,
  updateReceiptBranding,
} from "../services/payments-receipts.service";

export const paymentsReceiptsRouter = Router();
paymentsReceiptsRouter.use(requireTenant);

// Phase 10: Payments Ledger & Collection (works regardless of payment_receipt flag!)
paymentsReceiptsRouter.get("/payments", async (req, res, next) => {
  try {
    const payments = await listBusinessPayments(req.tenantId!);
    res.status(200).setHeader("Cache-Control", "no-store").json({ payments });
  } catch (err) {
    next(err);
  }
});

const collectPaymentSchema = z.object({
  memberId: z.string().trim().min(1),
  amount: z.coerce.number().positive("Amount must be greater than zero."),
  paymentMode: z.enum(["upi", "cash", "manual_qr"]).default("upi"),
  transactionRef: z.string().trim().max(128).optional(),
  notes: z.string().trim().max(500).optional(),
});

paymentsReceiptsRouter.post("/payments", async (req, res, next) => {
  try {
    const parsed = collectPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid payment input." });
      return;
    }
    const result = await collectMemberPayment({
      businessId: req.tenantId!,
      ...parsed.data,
      actorUserId: req.auth!.user.id,
      actorName: req.auth!.user.fullName,
      paymentReceiptEnabled: req.auth!.business?.features.paymentReceiptEnabled === true,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).setHeader("Cache-Control", "no-store").json({
      payment: result.payment,
      receipt: result.receipt,
    });
  } catch (err) {
    next(err);
  }
});

const renewSchema = z.object({
  memberId: z.string().trim().min(1),
  planId: z.string().trim().min(1),
  paidAmount: z.coerce.number().nonnegative().default(0),
  discount: z.coerce.number().nonnegative().optional(),
  paymentMode: z.enum(["upi", "cash", "manual_qr"]).default("upi"),
  transactionRef: z.string().trim().max(128).optional(),
});

paymentsReceiptsRouter.post("/renewals", async (req, res, next) => {
  try {
    const parsed = renewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid renewal input." });
      return;
    }
    const result = await renewBusinessMembership({
      businessId: req.tenantId!,
      ...parsed.data,
      actorUserId: req.auth!.user.id,
      actorName: req.auth!.user.fullName,
      paymentReceiptEnabled: req.auth!.business?.features.paymentReceiptEnabled === true,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).setHeader("Cache-Control", "no-store").json({
      member: result.member,
      payment: result.payment,
      receipt: result.receipt,
    });
  } catch (err) {
    next(err);
  }
});

// Phase 11: Branded A5 Payment Receipts (Feature-Gated by `paymentReceiptEnabled`)
paymentsReceiptsRouter.get(
  "/receipt-settings",
  requireFeature("paymentReceiptEnabled", "Payment Receipt"),
  async (req, res, next) => {
    try {
      const branding = await getReceiptBranding(req.tenantId!);
      res.status(200).setHeader("Cache-Control", "no-store").json({ branding });
    } catch (err) {
      next(err);
    }
  }
);

const receiptBrandingSchema = z.object({
  businessName: z.string().trim().min(2).max(160).optional(),
  address: z.string().trim().max(400).optional(),
  phone: z.string().trim().max(40).optional(),
  email: z.string().trim().max(160).optional(),
  website: z.string().trim().max(255).optional(),
  brandColor: z.string().trim().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  footerMessage: z.string().trim().max(300).optional(),
  signatureLabel: z.string().trim().max(80).optional(),
});

paymentsReceiptsRouter.patch(
  "/receipt-settings",
  requireFeature("paymentReceiptEnabled", "Payment Receipt"),
  async (req, res, next) => {
    try {
      const parsed = receiptBrandingSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid branding settings." });
        return;
      }
      const branding = await updateReceiptBranding(req.tenantId!, parsed.data);
      res.status(200).setHeader("Cache-Control", "no-store").json({ branding });
    } catch (err) {
      next(err);
    }
  }
);

paymentsReceiptsRouter.post(
  "/receipts/for-payment/:paymentId",
  requireFeature("paymentReceiptEnabled", "Payment Receipt"),
  async (req, res, next) => {
    try {
      const receipt = await getOrIssueReceiptForPayment({
        businessId: req.tenantId!,
        paymentId: String(req.params.paymentId),
        actorUserId: req.auth!.user.id,
        actorName: req.auth!.user.fullName,
      });
      if (!receipt) {
        res.status(404).json({ error: "Payment record not found." });
        return;
      }
      res.status(200).setHeader("Cache-Control", "no-store").json({ receipt });
    } catch (err) {
      next(err);
    }
  }
);

paymentsReceiptsRouter.get(
  "/receipts/:id/pdf",
  requireFeature("paymentReceiptEnabled", "Payment Receipt"),
  async (req, res, next) => {
    try {
      const receipt = await getReceiptById(req.tenantId!, String(req.params.id));
      if (!receipt) {
        res.status(404).json({ error: "Receipt not found." });
        return;
      }
      const pdfBuffer = await renderA5ReceiptPdf(receipt);
      res
        .status(200)
        .setHeader("Content-Type", "application/pdf")
        .setHeader(
          "Content-Disposition",
          `inline; filename="Receipt-${receipt.receiptNumber}.pdf"`
        )
        .setHeader("Cache-Control", "private, no-store, max-age=0")
        .send(pdfBuffer);
    } catch (err) {
      next(err);
    }
  }
);
