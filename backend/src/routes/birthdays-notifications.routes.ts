import { Router } from "express";
import { z } from "zod";
import { requireAuth, requireFeature } from "../middleware/auth.middleware";
import { requireTenant } from "../middleware/tenant.middleware";
import {
  getTodayBirthdays,
  listUnifiedNotifications,
  markNotificationRead,
  recordBirthdayAction,
  updateBirthdaySettings,
} from "../services/birthdays-notifications.service";

export const birthdaysRouter = Router();
birthdaysRouter.use(requireTenant);
birthdaysRouter.use(requireFeature("birthdayRemindersEnabled", "Birthday Reminders"));

birthdaysRouter.get("/today", async (req, res, next) => {
  try {
    const overrideDate =
      typeof req.query.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? req.query.date
        : undefined;
    const data = await getTodayBirthdays({
      businessId: req.tenantId!,
      businessName: req.auth!.business!.name,
      timezone: req.auth!.business!.timezone || "Asia/Kolkata",
      defaultActive: req.auth!.business!.features.birthdayRemindersActive,
      overrideDateIso: overrideDate,
    });
    res.status(200).setHeader("Cache-Control", "no-store").json(data);
  } catch (err) {
    next(err);
  }
});

const actionSchema = z.object({
  memberId: z.string().trim().min(1).optional(),
  action: z.enum(["sent", "dismissed"]),
  dismissAll: z.boolean().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

birthdaysRouter.post("/action", async (req, res, next) => {
  try {
    const parsed = actionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid action." });
      return;
    }
    const result = await recordBirthdayAction({
      businessId: req.tenantId!,
      timezone: req.auth!.business!.timezone || "Asia/Kolkata",
      memberId: parsed.data.memberId,
      action: parsed.data.action,
      dismissAll: parsed.data.dismissAll,
      actorUserId: req.auth!.user.id,
      actorName: req.auth!.user.fullName,
      overrideDateIso: parsed.data.date,
    });
    res.status(200).setHeader("Cache-Control", "no-store").json({ ok: true, ...result });
  } catch (err) {
    next(err);
  }
});

const settingsSchema = z.object({
  active: z.boolean().optional(),
  template: z.string().trim().min(10).max(1500).optional(),
});

birthdaysRouter.patch("/settings", async (req, res, next) => {
  try {
    const parsed = settingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid settings." });
      return;
    }
    const updated = await updateBirthdaySettings(req.tenantId!, parsed.data);
    res.status(200).setHeader("Cache-Control", "no-store").json(updated);
  } catch (err) {
    next(err);
  }
});

// Unified Notification Bell Router
export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);

notificationsRouter.get("/", async (req, res, next) => {
  try {
    const ctx = req.auth!;
    const notifications = await listUnifiedNotifications({
      role: ctx.user.role,
      businessId: ctx.businessId,
      businessName: ctx.business?.name,
      timezone: ctx.business?.timezone,
      birthdayEnabled: ctx.business?.features.birthdayRemindersEnabled,
      birthdayActive: ctx.business?.features.birthdayRemindersActive,
    });
    res.status(200).setHeader("Cache-Control", "no-store").json({ notifications });
  } catch (err) {
    next(err);
  }
});

notificationsRouter.patch("/:id/read", async (req, res, next) => {
  try {
    await markNotificationRead(String(req.params.id));
    res.status(200).setHeader("Cache-Control", "no-store").json({ ok: true });
  } catch (err) {
    next(err);
  }
});
