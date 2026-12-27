import { Router } from "express";
import { z } from "zod";
import type { PublicWebsiteData } from "@shared/types/birthdays-public";
import { consumeRateLimit } from "../utils/rate-limit";
import { listAdminBusinesses } from "../services/admin.service";
import { createBusinessLead, listBusinessPlans } from "../services/business.service";

export const publicWebsiteRouter = Router();

const RESERVED_USERNAMES = new Set([
  "login",
  "admin",
  "super-admin",
  "business",
  "api",
  "forgot-password",
  "reset-password",
  "account-status",
  "privacy",
  "terms",
  "contact",
  "a",
]);

async function resolvePublishedBusiness(username: string) {
  const clean = username.trim().toLowerCase();
  if (!clean || RESERVED_USERNAMES.has(clean)) return null;
  const all = await listAdminBusinesses({});
  const biz = all.find((b) => (b.publicUsername || "").toLowerCase() === clean);
  if (!biz) return null;

  // Strict 2-flag gate: active + Super Admin enabled + Business Admin published
  if (
    biz.accountStatus !== "active" ||
    !biz.features.publicWebsiteEnabled ||
    !biz.features.publicWebsitePublished
  ) {
    return null;
  }
  return biz;
}

publicWebsiteRouter.get("/website/:username", async (req, res, next) => {
  try {
    const biz = await resolvePublishedBusiness(String(req.params.username || ""));
    if (!biz) {
      res.status(404).setHeader("Cache-Control", "no-store").json({
        error: "Public website not found or not published.",
      });
      return;
    }

    const plans = await listBusinessPlans(biz.id);
    const data: PublicWebsiteData = {
      businessName: biz.name,
      publicUsername: biz.publicUsername!,
      category: biz.category,
      tagline: `Welcome to ${biz.name}`,
      about: `${biz.name} offers structured membership programs, transparent plans, and dedicated guidance.`,
      phone: biz.phone,
      email: biz.email,
      address: biz.address,
      plans: plans
        .filter((p) => p.isActive)
        .map((p) => ({
          id: p.id,
          name: p.name,
          durationDays: p.durationDays,
          price: p.price,
          description: p.description,
        })),
    };

    res.status(200).setHeader("Cache-Control", "public, max-age=60").json({ website: data });
  } catch (err) {
    next(err);
  }
});

const publicEnquirySchema = z.object({
  fullName: z.string().trim().min(2, "Please enter your name.").max(160),
  phone: z.string().trim().min(8, "Please enter a valid phone number.").max(32),
  email: z.string().trim().email().optional().or(z.literal("")),
  interestedPlanId: z.string().trim().optional(),
  message: z.string().trim().max(500).optional(),
});

publicWebsiteRouter.post("/website/:username/enquiry", async (req, res, next) => {
  try {
    const biz = await resolvePublishedBusiness(String(req.params.username || ""));
    if (!biz) {
      res.status(404).json({ error: "Public website not found or not published." });
      return;
    }

    const limit = await consumeRateLimit({
      scope: "public_enquiry",
      key: `${req.ip || "unknown"}:${biz.id}`,
      maxAttempts: 10,
      windowMs: 15 * 60 * 1000,
    });
    if (!limit.allowed) {
      res.status(429).json({ error: "Too many enquiries submitted. Please try again later." });
      return;
    }

    const parsed = publicEnquirySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid enquiry." });
      return;
    }

    // All public website enquiries enter the SAME existing tenant Leads table!
    const lead = await createBusinessLead(biz.id, {
      fullName: parsed.data.fullName,
      phone: parsed.data.phone,
      email: parsed.data.email || undefined,
      source: "public_website",
      interestedPlanId: parsed.data.interestedPlanId || undefined,
      notes: parsed.data.message || "Submitted via Public Website",
    });

    res.status(201).setHeader("Cache-Control", "no-store").json({
      ok: true,
      leadId: lead.id,
      message: "Thank you! Your enquiry has been received.",
    });
  } catch (err) {
    next(err);
  }
});
