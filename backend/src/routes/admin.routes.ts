import { Router } from "express";
import { z } from "zod";
import { requireRole } from "../middleware/auth.middleware";
import {
  createAdminAnnouncement,
  createAdminBusiness,
  getAdminBusinessById,
  getAdminDashboard,
  listAdminAnnouncements,
  listAdminAuditLogs,
  listAdminBusinesses,
  listAdminSaasPayments,
  listAdminSaasPlans,
  listAdminSaasRenewals,
  recordAdminSaasPayment,
  renewAdminBusinessSubscription,
  updateAdminAnnouncementStatus,
  updateAdminBusiness,
} from "../services/admin.service";

export const adminRouter = Router();

// Every /api/admin/* route strictly requires Super Admin role
adminRouter.use(requireRole("super_admin"));

adminRouter.get("/dashboard", async (_req, res, next) => {
  try {
    const data = await getAdminDashboard();
    res.status(200).setHeader("Cache-Control", "no-store").json(data);
  } catch (err) {
    next(err);
  }
});

adminRouter.get("/businesses", async (req, res, next) => {
  try {
    const search = typeof req.query.search === "string" ? req.query.search : undefined;
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    const businesses = await listAdminBusinesses({ search, status });
    res.status(200).setHeader("Cache-Control", "no-store").json({ businesses });
  } catch (err) {
    next(err);
  }
});

const createBusinessSchema = z.object({
  name: z.string().trim().min(2).max(191),
  ownerName: z.string().trim().min(2).max(160),
  category: z.string().trim().min(2).max(32),
  phone: z.string().trim().min(8).max(32),
  email: z.string().trim().email().optional().or(z.literal("")),
  address: z.string().trim().max(500).optional(),
  subscriptionPlan: z.string().trim().min(2).max(120).default("Starter"),
  adminUsername: z.string().trim().min(3).max(64),
  adminPassword: z.string().min(8).max(128),
  memberLimit: z.number().int().positive().nullable().optional(),
});

adminRouter.post("/businesses", async (req, res, next) => {
  try {
    const parsed = createBusinessSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid business payload." });
      return;
    }
    const created = await createAdminBusiness({
      ...parsed.data,
      email: parsed.data.email || undefined,
      actorName: req.auth!.user.fullName,
    });
    res.status(201).setHeader("Cache-Control", "no-store").json({ business: created });
  } catch (err) {
    next(err);
  }
});

adminRouter.get("/businesses/:id", async (req, res, next) => {
  try {
    const biz = await getAdminBusinessById(String(req.params.id));
    if (!biz) {
      res.status(404).json({ error: "Business not found." });
      return;
    }
    res.status(200).setHeader("Cache-Control", "no-store").json({ business: biz });
  } catch (err) {
    next(err);
  }
});

const updateBusinessSchema = z.object({
  name: z.string().trim().min(2).max(191).optional(),
  ownerName: z.string().trim().min(2).max(160).optional(),
  phone: z.string().trim().min(8).max(32).optional(),
  email: z.string().trim().email().nullable().optional(),
  address: z.string().trim().max(500).nullable().optional(),
  accountStatus: z.enum(["active", "suspended"]).optional(),
  memberLimit: z.number().int().positive().nullable().optional(),
  publicUsername: z.string().trim().min(2).max(64).nullable().optional(),
  features: z
    .object({
      attendanceEnabled: z.boolean().optional(),
      qrAttendanceEnabled: z.boolean().optional(),
      manualAttendanceEnabled: z.boolean().optional(),
      membershipPauseEnabled: z.boolean().optional(),
      gracePeriodEnabled: z.boolean().optional(),
      leadsManagementEnabled: z.boolean().optional(),
      publicEnquiryFeatureEnabled: z.boolean().optional(),
      publicWebsiteEnabled: z.boolean().optional(),
      paymentReceiptEnabled: z.boolean().optional(),
      birthdayRemindersEnabled: z.boolean().optional(),
    })
    .optional(),
});

adminRouter.patch("/businesses/:id", async (req, res, next) => {
  try {
    const parsed = updateBusinessSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid update payload." });
      return;
    }
    const updated = await updateAdminBusiness(String(req.params.id), {
      ...parsed.data,
      actorName: req.auth!.user.fullName,
    });
    if (!updated) {
      res.status(404).json({ error: "Business not found." });
      return;
    }
    res.status(200).setHeader("Cache-Control", "no-store").json({ business: updated });
  } catch (err) {
    next(err);
  }
});

adminRouter.get("/payments", async (_req, res, next) => {
  try {
    const payments = await listAdminSaasPayments();
    res.status(200).setHeader("Cache-Control", "no-store").json({ payments });
  } catch (err) {
    next(err);
  }
});

const recordSaasPaymentSchema = z.object({
  businessId: z.string().trim().min(1),
  planName: z.string().trim().min(1).max(120),
  amount: z.coerce.number().positive(),
  paymentMethod: z.enum(["upi", "bank_transfer", "cash", "card"]).default("upi"),
  referenceNo: z.string().trim().max(128).optional(),
  notes: z.string().trim().max(500).optional(),
});

adminRouter.post("/payments", async (req, res, next) => {
  try {
    const parsed = recordSaasPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid payment data." });
      return;
    }
    const payment = await recordAdminSaasPayment({
      ...parsed.data,
      actorName: req.auth!.user.fullName,
    });
    res.status(201).setHeader("Cache-Control", "no-store").json({ payment });
  } catch (err) {
    next(err);
  }
});

adminRouter.get("/renewals", async (_req, res, next) => {
  try {
    const renewals = await listAdminSaasRenewals();
    res.status(200).setHeader("Cache-Control", "no-store").json({ renewals });
  } catch (err) {
    next(err);
  }
});

const renewSchema = z.object({
  businessId: z.string().trim().min(1),
  planName: z.string().trim().min(1).max(120),
  durationDays: z.coerce.number().int().min(1).max(1095).default(30),
  billingAmount: z.coerce.number().nonnegative(),
});

adminRouter.post("/renewals", async (req, res, next) => {
  try {
    const parsed = renewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid renewal payload." });
      return;
    }
    const business = await renewAdminBusinessSubscription({
      ...parsed.data,
      actorName: req.auth!.user.fullName,
    });
    if (!business) {
      res.status(404).json({ error: "Business not found." });
      return;
    }
    res.status(200).setHeader("Cache-Control", "no-store").json({ business });
  } catch (err) {
    next(err);
  }
});

adminRouter.get("/saas-plans", async (_req, res, next) => {
  try {
    const plans = await listAdminSaasPlans();
    res.status(200).setHeader("Cache-Control", "no-store").json({ plans });
  } catch (err) {
    next(err);
  }
});

adminRouter.get("/announcements", async (_req, res, next) => {
  try {
    const announcements = await listAdminAnnouncements();
    res.status(200).setHeader("Cache-Control", "no-store").json({ announcements });
  } catch (err) {
    next(err);
  }
});

const createAnnouncementSchema = z.object({
  title: z.string().trim().min(3).max(160),
  message: z.string().trim().min(5).max(2000),
  announcementType: z
    .enum(["information", "important", "maintenance", "service_disruption"])
    .default("information"),
  audienceType: z.enum(["all", "selected"]).default("all"),
  targetBusinessIds: z.array(z.string()).optional().default([]),
  status: z.enum(["draft", "scheduled", "active"]).default("active"),
  startsAt: z.string().nullable().optional(),
  endsAt: z.string().nullable().optional(),
});

adminRouter.post("/announcements", async (req, res, next) => {
  try {
    const parsed = createAnnouncementSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid announcement." });
      return;
    }
    const announcement = await createAdminAnnouncement({
      ...parsed.data,
      actorUserId: req.auth!.user.id,
      actorName: req.auth!.user.fullName,
    });
    res.status(201).setHeader("Cache-Control", "no-store").json({ announcement });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch("/announcements/:id", async (req, res, next) => {
  try {
    const status = z
      .enum(["draft", "scheduled", "active", "completed", "cancelled"])
      .safeParse(req.body?.status);
    if (!status.success) {
      res.status(400).json({ error: "Invalid announcement status." });
      return;
    }
    const updated = await updateAdminAnnouncementStatus(String(req.params.id), status.data);
    if (!updated) {
      res.status(404).json({ error: "Announcement not found." });
      return;
    }
    res.status(200).setHeader("Cache-Control", "no-store").json({ announcement: updated });
  } catch (err) {
    next(err);
  }
});

adminRouter.get("/audit-logs", async (_req, res, next) => {
  try {
    const logs = await listAdminAuditLogs();
    res.status(200).setHeader("Cache-Control", "no-store").json({ logs });
  } catch (err) {
    next(err);
  }
});
