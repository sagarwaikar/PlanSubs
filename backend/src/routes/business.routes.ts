import { Router } from "express";
import { z } from "zod";
import { requireFeature } from "../middleware/auth.middleware";
import { requireTenant } from "../middleware/tenant.middleware";
import {
  archiveBusinessMember,
  convertBusinessLeadToMember,
  createBusinessLead,
  createBusinessMember,
  createBusinessPlan,
  dismissBusinessAnnouncement,
  getBusinessDashboard,
  getBusinessMemberById,
  listActiveBusinessAnnouncements,
  listBusinessLeads,
  listBusinessMembers,
  listBusinessPlans,
  updateBusinessLead,
  updateBusinessMember,
} from "../services/business.service";

export const businessRouter = Router();

// Every route here is strictly scoped to req.tenantId (server-session derived)
businessRouter.use(requireTenant);

// Dashboard
businessRouter.get("/dashboard", async (req, res, next) => {
  try {
    const data = await getBusinessDashboard(req.tenantId!);
    res.status(200).setHeader("Cache-Control", "no-store").json(data);
  } catch (err) {
    next(err);
  }
});

// Active System Announcements + Dismissal
businessRouter.get("/announcements", async (req, res, next) => {
  try {
    const announcements = await listActiveBusinessAnnouncements(
      req.tenantId!,
      req.auth!.user.id
    );
    res.status(200).setHeader("Cache-Control", "no-store").json({ announcements });
  } catch (err) {
    next(err);
  }
});

businessRouter.post("/announcements/:id/dismiss", async (req, res, next) => {
  try {
    await dismissBusinessAnnouncement(String(req.params.id), req.auth!.user.id);
    res.status(200).setHeader("Cache-Control", "no-store").json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Membership Plans
businessRouter.get("/plans", async (req, res, next) => {
  try {
    const plans = await listBusinessPlans(req.tenantId!);
    res.status(200).setHeader("Cache-Control", "no-store").json({ plans });
  } catch (err) {
    next(err);
  }
});

const createPlanSchema = z.object({
  name: z.string().trim().min(2).max(120),
  durationDays: z.coerce.number().int().min(1).max(1825),
  price: z.coerce.number().nonnegative(),
  gracePeriodDays: z.coerce.number().int().min(0).max(60).optional(),
  description: z.string().trim().max(500).optional(),
});

businessRouter.post("/plans", async (req, res, next) => {
  try {
    const parsed = createPlanSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid plan input." });
      return;
    }
    const plan = await createBusinessPlan(req.tenantId!, parsed.data);
    res.status(201).setHeader("Cache-Control", "no-store").json({ plan });
  } catch (err) {
    next(err);
  }
});

// Members
businessRouter.get("/members", async (req, res, next) => {
  try {
    const search = typeof req.query.search === "string" ? req.query.search : undefined;
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    const members = await listBusinessMembers(req.tenantId!, { search, status });
    res.status(200).setHeader("Cache-Control", "no-store").json({ members });
  } catch (err) {
    next(err);
  }
});

const createMemberSchema = z.object({
  fullName: z.string().trim().min(2).max(160),
  phone: z.string().trim().min(8).max(32),
  email: z.string().trim().email().optional().or(z.literal("")),
  gender: z.string().trim().max(16).optional(),
  dateOfBirth: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
  planId: z.string().trim().min(1),
  paidAmount: z.coerce.number().nonnegative().default(0),
  paymentMode: z.enum(["upi", "cash", "manual_qr"]).default("upi"),
  discount: z.coerce.number().nonnegative().optional(),
  notes: z.string().trim().max(500).optional(),
});

businessRouter.post("/members", async (req, res, next) => {
  try {
    const parsed = createMemberSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid member input." });
      return;
    }
    const member = await createBusinessMember(req.tenantId!, {
      ...parsed.data,
      email: parsed.data.email || undefined,
      dateOfBirth: parsed.data.dateOfBirth || undefined,
    });
    res.status(201).setHeader("Cache-Control", "no-store").json({ member });
  } catch (err) {
    next(err);
  }
});

businessRouter.get("/members/:id", async (req, res, next) => {
  try {
    const member = await getBusinessMemberById(req.tenantId!, String(req.params.id));
    if (!member) {
      res.status(404).json({ error: "Member not found." });
      return;
    }
    res.status(200).setHeader("Cache-Control", "no-store").json({ member });
  } catch (err) {
    next(err);
  }
});

const updateMemberSchema = z.object({
  fullName: z.string().trim().min(2).max(160).optional(),
  phone: z.string().trim().min(8).max(32).optional(),
  email: z.string().trim().email().nullable().optional(),
  dateOfBirth: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

businessRouter.patch("/members/:id", async (req, res, next) => {
  try {
    const parsed = updateMemberSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid member update." });
      return;
    }
    const updated = await updateBusinessMember(req.tenantId!, String(req.params.id), parsed.data);
    if (!updated) {
      res.status(404).json({ error: "Member not found." });
      return;
    }
    res.status(200).setHeader("Cache-Control", "no-store").json({ member: updated });
  } catch (err) {
    next(err);
  }
});

businessRouter.delete("/members/:id", async (req, res, next) => {
  try {
    const ok = await archiveBusinessMember(
      req.tenantId!,
      String(req.params.id),
      req.auth!.user.fullName
    );
    if (!ok) {
      res.status(404).json({ error: "Member not found." });
      return;
    }
    res.status(200).setHeader("Cache-Control", "no-store").json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Leads (Feature-Gated by Super Admin `leadsManagementEnabled`)
businessRouter.get(
  "/leads",
  requireFeature("leadsManagementEnabled", "Leads Management"),
  async (req, res, next) => {
    try {
      const search = typeof req.query.search === "string" ? req.query.search : undefined;
      const status = typeof req.query.status === "string" ? req.query.status : undefined;
      const source = typeof req.query.source === "string" ? req.query.source : undefined;
      const leads = await listBusinessLeads(req.tenantId!, { search, status, source });
      res.status(200).setHeader("Cache-Control", "no-store").json({ leads });
    } catch (err) {
      next(err);
    }
  }
);

const createLeadSchema = z.object({
  fullName: z.string().trim().min(2).max(160),
  phone: z.string().trim().min(8).max(32),
  email: z.string().trim().email().optional().or(z.literal("")),
  source: z
    .enum([
      "walk_in",
      "whatsapp",
      "phone_call",
      "referral",
      "social_media",
      "website",
      "public_website",
      "other",
    ])
    .default("walk_in"),
  interestedPlanId: z.string().trim().optional(),
  nextFollowupDate: z.string().trim().optional(),
  notes: z.string().trim().max(500).optional(),
});

businessRouter.post(
  "/leads",
  requireFeature("leadsManagementEnabled", "Leads Management"),
  async (req, res, next) => {
    try {
      const parsed = createLeadSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid lead input." });
        return;
      }
      const lead = await createBusinessLead(req.tenantId!, {
        ...parsed.data,
        email: parsed.data.email || undefined,
      });
      res.status(201).setHeader("Cache-Control", "no-store").json({ lead });
    } catch (err) {
      next(err);
    }
  }
);

businessRouter.patch(
  "/leads/:id",
  requireFeature("leadsManagementEnabled", "Leads Management"),
  async (req, res, next) => {
    try {
      const updated = await updateBusinessLead(req.tenantId!, String(req.params.id), {
        status: req.body?.status,
        nextFollowupDate: req.body?.nextFollowupDate,
        notes: req.body?.notes,
      });
      if (!updated) {
        res.status(404).json({ error: "Lead not found." });
        return;
      }
      res.status(200).setHeader("Cache-Control", "no-store").json({ lead: updated });
    } catch (err) {
      next(err);
    }
  }
);

const convertLeadSchema = z.object({
  planId: z.string().trim().min(1),
  paidAmount: z.coerce.number().nonnegative().default(0),
  paymentMode: z.enum(["upi", "cash", "manual_qr"]).default("upi"),
});

businessRouter.post(
  "/leads/:id/convert",
  requireFeature("leadsManagementEnabled", "Leads Management"),
  async (req, res, next) => {
    try {
      const parsed = convertLeadSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid conversion input." });
        return;
      }
      const result = await convertBusinessLeadToMember(
        req.tenantId!,
        String(req.params.id),
        parsed.data
      );
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.status(201).setHeader("Cache-Control", "no-store").json({
        member: result.member,
        lead: result.lead,
      });
    } catch (err) {
      next(err);
    }
  }
);
