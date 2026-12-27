import { Router } from "express";
import { z } from "zod";
import { requireRole } from "../middleware/auth.middleware";
import { requireTenant } from "../middleware/tenant.middleware";
import {
  createBusinessClosureRequest,
  decideClosureRequest,
  generateTenantExport,
  listAllAdminClosureRequests,
  listBusinessClosureRequests,
} from "../services/exit-export.service";

export const businessExitRouter = Router();
businessExitRouter.use(requireTenant);

const VALID_EXPORT_MODULES = new Set(["members", "leads", "plans", "payments", "full_bundle"]);

businessExitRouter.get("/export/:module", async (req, res, next) => {
  try {
    const mod = String(req.params.module || "");
    if (!VALID_EXPORT_MODULES.has(mod)) {
      res.status(400).json({ error: "Invalid export module." });
      return;
    }
    if (mod === "leads" && req.auth!.business?.features.leadsManagementEnabled === false) {
      res.status(403).json({ error: "Leads Management is disabled for this business." });
      return;
    }

    const result = await generateTenantExport(
      req.tenantId!,
      mod as "members" | "leads" | "plans" | "payments" | "full_bundle"
    );
    res
      .status(200)
      .setHeader("Content-Type", result.contentType)
      .setHeader("Content-Disposition", `attachment; filename="${result.fileName}"`)
      .setHeader("Cache-Control", "private, no-store, max-age=0")
      .send(result.body);
  } catch (err) {
    next(err);
  }
});

businessExitRouter.get("/closure-request", async (req, res, next) => {
  try {
    const requests = await listBusinessClosureRequests(req.tenantId!);
    res.status(200).setHeader("Cache-Control", "no-store").json({ requests });
  } catch (err) {
    next(err);
  }
});

const closureCreateSchema = z.object({
  reason: z.string().trim().min(5, "Please provide a brief reason for closure.").max(1000),
});

businessExitRouter.post("/closure-request", async (req, res, next) => {
  try {
    const parsed = closureCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid closure request." });
      return;
    }
    const request = await createBusinessClosureRequest({
      businessId: req.tenantId!,
      businessName: req.auth!.business!.name,
      reason: parsed.data.reason,
      actorUserId: req.auth!.user.id,
      actorName: req.auth!.user.fullName,
    });
    res.status(201).setHeader("Cache-Control", "no-store").json({ request });
  } catch (err) {
    next(err);
  }
});

// Super Admin Closure Management Router
export const adminClosureRouter = Router();
adminClosureRouter.use(requireRole("super_admin"));

adminClosureRouter.get("/", async (_req, res, next) => {
  try {
    const requests = await listAllAdminClosureRequests();
    res.status(200).setHeader("Cache-Control", "no-store").json({ requests });
  } catch (err) {
    next(err);
  }
});

const decisionSchema = z.object({
  decision: z.enum(["approve", "reject", "cancel"]),
  exportWindowDays: z.coerce.number().int().min(1).max(90).optional(),
  scheduledDeletionDays: z.coerce.number().int().min(2).max(180).optional(),
  reviewNotes: z.string().trim().max(500).optional(),
});

adminClosureRouter.post("/:id/decision", async (req, res, next) => {
  try {
    const parsed = decisionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid decision payload." });
      return;
    }
    const updated = await decideClosureRequest({
      requestId: String(req.params.id),
      ...parsed.data,
      actorUserId: req.auth!.user.id,
      actorName: req.auth!.user.fullName,
    });
    if (!updated) {
      res.status(404).json({ error: "Closure request not found." });
      return;
    }
    res.status(200).setHeader("Cache-Control", "no-store").json({ request: updated });
  } catch (err) {
    next(err);
  }
});
