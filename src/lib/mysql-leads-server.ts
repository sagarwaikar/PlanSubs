import "server-only";

import crypto from "node:crypto";
import type { Prisma } from "@prisma/client";
import { getPrismaClient } from "@/lib/db";
import { consumeMysqlRateLimit } from "@/lib/rate-limit-server";
import { sanitizeBrandTheme } from "@/lib/brand-themes";
import { sanitizePublicWebsiteConfig } from "@/lib/public-website";
import {
  DEFAULT_BUSINESS_TIMEZONE,
  getBusinessLocalDateString,
} from "@/lib/attendance-utils";
import {
  addCalendarDaysToIsoDate,
  DEFAULT_GRACE_PERIOD_DAYS,
  normalizeGracePeriodDays,
} from "@/lib/membership-grace-period";
import {
  buildMemberCapacitySummary,
  checkCanAddMembers,
  normalizePlanMaxMembers,
  parsePositiveCapacityInt,
} from "@/lib/member-capacity";
import { hashRateLimitKey } from "@/lib/security";
import {
  emitBusinessNewLeadNotification,
  emitBusinessPaymentRecordedNotification,
  invalidateNotificationSyncCache,
} from "@/lib/notifications-server";
import type {
  Business,
  Lead,
  MemberCapacitySummary,
} from "@/types";
import type {
  BusinessPublicEnquiryConfig,
  PublicBusinessProfile,
} from "@/lib/public-enquiry-server";

function sanitizeOptions(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim().slice(0, 60))
    .filter(Boolean)
    .slice(0, 12);
}

function buildUrl(slug: string, origin?: string): string {
  const cleanOrigin = (
    origin ||
    process.env.NEXT_PUBLIC_APP_URL ||
    "https://memsubs.plansubs.com"
  ).replace(/\/$/, "");
  return `${cleanOrigin}/e/${slug}`;
}

function toDateOnly(value: Date | string | null | undefined): string {
  if (!value) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

function parseDateOnly(dateStr: string): Date {
  return new Date(`${dateStr}T00:00:00.000Z`);
}

function digitsOnly(phone: string): string {
  return phone.replace(/\D/g, "").slice(0, 24);
}

function serializeMysqlLead(row: {
  id: string;
  businessId: string;
  fullName: string;
  phone: string;
  email: string | null;
  source: string;
  status: string;
  interestedPlanId: string | null;
  interestedService: string | null;
  latestEnquiryAt: Date | null;
  nextFollowupDate: Date | null;
  convertedMemberId: string | null;
  notes: string | null;
  createdAt: Date;
}): Lead {
  return {
    id: row.id,
    business_id: row.businessId,
    full_name: row.fullName,
    phone: row.phone,
    email: row.email || undefined,
    source: row.source as Lead["source"],
    status: row.status as Lead["status"],
    interested_plan_id: row.interestedPlanId || undefined,
    interested_service: row.interestedService || undefined,
    latest_enquiry_at: row.latestEnquiryAt ? row.latestEnquiryAt.toISOString() : undefined,
    next_followup_date: row.nextFollowupDate ? toDateOnly(row.nextFollowupDate) : undefined,
    converted_member_id: row.convertedMemberId || undefined,
    notes: row.notes || undefined,
    created_at: row.createdAt.toISOString(),
  };
}

export async function mysqlGetPublicBusinessBySlug(
  rawSlug: string
): Promise<PublicBusinessProfile | null> {
  const slug = rawSlug.toLowerCase().trim();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return null;

  const prisma = getPrismaClient();
  if (!prisma) return null;

  const data = await prisma.business.findUnique({
    where: { publicEnquirySlug: slug },
    select: {
      id: true,
      name: true,
      category: true,
      businessDescription: true,
      logoUrl: true,
      instagramUrl: true,
      facebookUrl: true,
      googleBusinessUrl: true,
      brandTheme: true,
      phone: true,
      publicPhoneEnabled: true,
      publicEnquiryEnabled: true,
      publicEnquiryOptions: true,
      publicEnquirySlug: true,
      leadsManagementEnabled: true,
      publicEnquiryFeatureEnabled: true,
      accountStatus: true,
      accountLifecycleStatus: true,
      status: true,
    },
  });
  if (!data || !data.publicEnquirySlug) return null;

  const isActive =
    data.accountLifecycleStatus !== "archived" &&
    (data.accountStatus || data.status || "active") === "active";
  const enquiryEnabled = Boolean(data.publicEnquiryEnabled);
  const leadsEnabled = data.leadsManagementEnabled !== false;
  const publicEnquiryFeatureEnabled = data.publicEnquiryFeatureEnabled !== false;
  const isOpen = isActive && enquiryEnabled && leadsEnabled && publicEnquiryFeatureEnabled;

  let finalOptions: string[] = [];
  if (isOpen) {
    finalOptions = sanitizeOptions(data.publicEnquiryOptions);
    if (finalOptions.length === 0) {
      const plans = await prisma.membershipPlan.findMany({
        where: { businessId: data.id, isActive: true },
        select: { name: true },
        take: 15,
      });
      finalOptions = plans.map((p) => p.name).filter(Boolean);
    }
  }

  return {
    id: data.id,
    slug: data.publicEnquirySlug,
    name: data.name,
    category: data.category || "other",
    logo_url: isOpen ? data.logoUrl || "" : "",
    instagram_url: isOpen ? data.instagramUrl || "" : "",
    facebook_url: isOpen ? data.facebookUrl || "" : "",
    google_business_url: isOpen ? data.googleBusinessUrl || "" : "",
    brand_theme: sanitizeBrandTheme(data.brandTheme),
    business_description: isOpen ? data.businessDescription || "" : "",
    phone: isOpen && data.publicPhoneEnabled && data.phone ? data.phone : null,
    public_enquiry_enabled: enquiryEnabled,
    leads_management_enabled: leadsEnabled,
    public_enquiry_feature_enabled: publicEnquiryFeatureEnabled,
    public_enquiry_options: finalOptions,
    is_active: isActive,
  };
}

export async function mysqlSubmitPublicEnquiryServer(params: {
  slug: string;
  username?: string;
  fullName: string;
  phone: string;
  email?: string;
  interestedIn?: string;
  message?: string;
  clientIp: string;
}): Promise<
  | { ok: true; leadId: string; wasDuplicate: boolean }
  | { ok: false; statusCode: number; error: string }
> {
  const username = (params.username || "").toLowerCase().trim();
  const slug = params.slug.toLowerCase().trim();
  const lookupKey = username || slug;
  const fullName = params.fullName.trim().replace(/\s+/g, " ");
  const phone = params.phone.trim();
  const rawEmail = (params.email || "").trim().toLowerCase().slice(0, 160);
  const rawInterestedIn = (params.interestedIn || "").trim().slice(0, 120);
  const rawMessage = (params.message || "").trim().slice(0, 1000);
  const phoneDigits = digitsOnly(phone);

  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(lookupKey)) {
    return { ok: false, statusCode: 404, error: "This enquiry form is unavailable." };
  }
  if (fullName.length < 2 || fullName.length > 100) {
    return { ok: false, statusCode: 400, error: "Please enter a valid full name (2–100 characters)." };
  }
  if (
    phone.length > 25 ||
    !/^[+\d\s().-]+$/.test(phone) ||
    phoneDigits.length < 7 ||
    phoneDigits.length > 15
  ) {
    return { ok: false, statusCode: 400, error: "Please enter a valid mobile number." };
  }

  const prisma = getPrismaClient();
  if (!prisma) {
    return { ok: false, statusCode: 503, error: "Enquiry service is currently unavailable." };
  }

  const selectFields = {
    id: true,
    accountStatus: true,
    accountLifecycleStatus: true,
    status: true,
    publicEnquiryEnabled: true,
    leadsManagementEnabled: true,
    publicEnquiryFeatureEnabled: true,
    publicWebsiteEnabled: true,
    publicWebsitePublished: true,
    publicWebsiteConfig: true,
  } as const;

  const business = username
    ? await prisma.business.findUnique({
        where: { publicUsername: username },
        select: selectFields,
      })
    : await prisma.business.findUnique({
        where: { publicEnquirySlug: slug },
        select: selectFields,
      });

  const isActive =
    Boolean(business) &&
    business!.accountLifecycleStatus !== "archived" &&
    (business!.accountStatus || business!.status || "active") === "active";

  const isWebsiteOpen =
    Boolean(business?.publicWebsiteEnabled) && Boolean(business?.publicWebsitePublished);
  const isLegacyEnquiryOpen =
    Boolean(business?.publicEnquiryEnabled) && business?.publicEnquiryFeatureEnabled !== false;

  if (
    !business ||
    !isActive ||
    business.leadsManagementEnabled === false ||
    (username ? !isWebsiteOpen : !isWebsiteOpen && !isLegacyEnquiryOpen)
  ) {
    return { ok: false, statusCode: 404, error: "This enquiry form is currently closed or unavailable." };
  }

  // Enforce business-specific enquiry form configuration on the server
  const websiteCfg = sanitizePublicWebsiteConfig(business.publicWebsiteConfig);
  const efCfg = websiteCfg.enquiry_form || {};
  const emailEnabled = efCfg.email_enabled === true;
  const interestedEnabled = efCfg.interested_in_enabled !== false;
  const messageEnabled = efCfg.message_enabled !== false;
  const allowedOptions = efCfg.interested_in_options || [];

  let validatedEmail: string | null = null;
  if (emailEnabled && rawEmail) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      return { ok: false, statusCode: 400, error: "Please enter a valid email address." };
    }
    validatedEmail = rawEmail;
  }

  let interestedIn = "";
  if (interestedEnabled && rawInterestedIn) {
    if (username && allowedOptions.length > 0) {
      const matchedOpt = allowedOptions.find(
        (opt) => opt.toLowerCase() === rawInterestedIn.toLowerCase()
      );
      if (!matchedOpt) {
        return {
          ok: false,
          statusCode: 400,
          error: "Please select a valid option from the Interested In dropdown.",
        };
      }
      interestedIn = matchedOpt;
    } else {
      interestedIn = rawInterestedIn;
    }
  }

  const message = messageEnabled ? rawMessage : "";
  const leadSource = username ? "public_website" : "public_enquiry_form";

  const allowed = await consumeMysqlRateLimit({
    scope: "public_enquiry",
    rateKey: hashRateLimitKey(`enquiry:${params.clientIp}`),
    maxAttempts: 8,
    windowMinutes: 10,
    failClosed: true,
  });
  if (!allowed) {
    return {
      ok: false,
      statusCode: 429,
      error: "Too many enquiries submitted recently. Please try again in a few minutes.",
    };
  }

  const now = new Date();
  const outcome = await prisma.$transaction(async (tx) => {
    const existingLead = await tx.lead.findFirst({
      where: {
        businessId: business.id,
        OR: [{ phoneDigits }, { phone }],
      },
    });

    if (existingLead) {
      const sixtySecondsAgo = new Date(now.getTime() - 60_000);
      const recentSubmission = await tx.publicEnquirySubmission.findFirst({
        where: {
          businessId: business.id,
          leadId: existingLead.id,
          submittedAt: { gte: sixtySecondsAgo },
        },
        select: { id: true },
      });

      if (!recentSubmission) {
        await tx.publicEnquirySubmission.create({
          data: {
            id: crypto.randomUUID(),
            businessId: business.id,
            leadId: existingLead.id,
            fullName,
            phone,
            email: validatedEmail,
            interestedService: interestedIn || null,
            message: message || null,
            consentAt: now,
            submittedAt: now,
          },
        });

        const dateLabel = new Intl.DateTimeFormat("en-IN", {
          timeZone: "Asia/Kolkata",
          day: "numeric",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
          hour12: true,
        }).format(now);
        const parts = [`[Repeat Public Enquiry ${dateLabel}]`];
        if (interestedIn) parts.push(`Interested in: ${interestedIn}.`);
        if (message) parts.push(message);
        const repeatLine = parts.join(" ");

        await tx.lead.update({
          where: { id: existingLead.id },
          data: {
            latestEnquiryAt: now,
            ...(interestedIn ? { interestedService: interestedIn } : {}),
            notes: existingLead.notes ? `${existingLead.notes}\n${repeatLine}` : repeatLine,
          },
        });
      }

      return { leadId: existingLead.id, wasDuplicate: true };
    }

    const newLeadId = crypto.randomUUID();
    await tx.lead.create({
      data: {
        id: newLeadId,
        businessId: business.id,
        fullName,
        phone,
        phoneDigits,
        email: validatedEmail,
        source: leadSource,
        status: "new",
        interestedService: interestedIn || null,
        latestEnquiryAt: now,
        notes: message || null,
      },
    });
    await tx.publicEnquirySubmission.create({
      data: {
        id: crypto.randomUUID(),
        businessId: business.id,
        leadId: newLeadId,
        fullName,
        phone,
        email: null,
        interestedService: interestedIn || null,
        message: message || null,
        consentAt: now,
        submittedAt: now,
      },
    });
    return { leadId: newLeadId, wasDuplicate: false };
  });

  if (!outcome.wasDuplicate) {
    await emitBusinessNewLeadNotification({
      businessId: business.id,
      leadId: outcome.leadId,
      leadName: fullName,
      interestedService: interestedIn || null,
      wasDuplicate: false,
    }).catch(() => undefined);
  }

  return { ok: true, leadId: outcome.leadId, wasDuplicate: outcome.wasDuplicate };
}

export async function mysqlGetBusinessPublicEnquiryConfig(params: {
  businessId: string;
  fallbackBusiness?: Business | null;
  origin?: string;
}): Promise<BusinessPublicEnquiryConfig | null> {
  const prisma = getPrismaClient();
  if (!prisma) return null;

  const [biz, totalEnquiries] = await Promise.all([
    prisma.business.findUnique({
      where: { id: params.businessId },
      select: {
        name: true,
        logoUrl: true,
        phone: true,
        businessDescription: true,
        publicEnquirySlug: true,
        publicEnquiryEnabled: true,
        publicPhoneEnabled: true,
        publicEnquiryOptions: true,
      },
    }),
    prisma.publicEnquirySubmission.count({
      where: { businessId: params.businessId },
    }),
  ]);
  if (!biz) return null;

  const slug =
    biz.publicEnquirySlug ||
    (biz.name || "business")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) ||
    `business-${params.businessId.slice(0, 6)}`;

  return {
    public_enquiry_slug: slug,
    public_enquiry_enabled: Boolean(biz.publicEnquiryEnabled),
    public_phone_enabled: Boolean(biz.publicPhoneEnabled),
    business_description: biz.businessDescription || "",
    public_enquiry_options: sanitizeOptions(biz.publicEnquiryOptions),
    business_name: biz.name || params.fallbackBusiness?.name || "",
    logo_url: biz.logoUrl || "",
    phone: biz.phone || "",
    enquiry_url: buildUrl(slug, params.origin),
    total_enquiries: totalEnquiries,
  };
}

export async function mysqlUpdateBusinessPublicEnquiryConfig(params: {
  businessId: string;
  fallbackBusiness?: Business | null;
  origin?: string;
  updates: {
    public_enquiry_enabled?: boolean;
    public_phone_enabled?: boolean;
    validatedSlug?: string;
    business_description?: string;
    public_enquiry_options?: string[];
  };
}): Promise<
  | { ok: true; config: BusinessPublicEnquiryConfig }
  | { ok: false; statusCode: number; error: string }
> {
  const prisma = getPrismaClient();
  if (!prisma) {
    return { ok: false, statusCode: 503, error: "Database service unavailable." };
  }

  const { businessId, fallbackBusiness, origin, updates } = params;
  if (updates.validatedSlug) {
    const conflict = await prisma.business.findFirst({
      where: {
        publicEnquirySlug: updates.validatedSlug,
        id: { not: businessId },
      },
      select: { id: true },
    });
    if (conflict) {
      return {
        ok: false,
        statusCode: 409,
        error: `The URL slug "${updates.validatedSlug}" is already in use by another business.`,
      };
    }
  }

  const data: Prisma.BusinessUpdateInput = {};
  if (typeof updates.public_enquiry_enabled === "boolean") {
    data.publicEnquiryEnabled = updates.public_enquiry_enabled;
  }
  if (typeof updates.public_phone_enabled === "boolean") {
    data.publicPhoneEnabled = updates.public_phone_enabled;
  }
  if (updates.validatedSlug !== undefined) {
    data.publicEnquirySlug = updates.validatedSlug;
  }
  if (updates.business_description !== undefined) {
    data.businessDescription = updates.business_description;
  }
  if (updates.public_enquiry_options !== undefined) {
    data.publicEnquiryOptions = updates.public_enquiry_options as Prisma.InputJsonValue;
  }

  await prisma.business.update({ where: { id: businessId }, data });
  const config = await mysqlGetBusinessPublicEnquiryConfig({
    businessId,
    fallbackBusiness,
    origin,
  });
  if (!config) {
    return { ok: false, statusCode: 404, error: "Business not found." };
  }
  return { ok: true, config };
}

export async function mysqlListBusinessLeads(
  businessId: string,
  options?: { publicOnly?: boolean }
): Promise<Lead[]> {
  const prisma = getPrismaClient();
  if (!prisma) return [];

  const rows = await prisma.lead.findMany({
    where: {
      businessId,
      ...(options?.publicOnly !== false
        ? { source: { in: ["public_website", "public_enquiry_form"] } }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 1000,
  });
  return rows.map(serializeMysqlLead);
}

export async function mysqlCreateManualBusinessLead(params: {
  businessId: string;
  fullName: string;
  phone: string;
  email?: string;
  source?: Lead["source"];
  interestedPlanId?: string;
  interestedService?: string;
  nextFollowupDate?: string;
  notes?: string;
}): Promise<{ ok: true; lead: Lead } | { ok: false; statusCode: number; error: string }> {
  const prisma = getPrismaClient();
  if (!prisma) {
    return { ok: false, statusCode: 503, error: "Database service unavailable." };
  }

  const fullName = params.fullName.trim();
  const phone = params.phone.trim();
  if (!fullName || !phone || fullName.length > 160 || phone.length > 32) {
    return { ok: false, statusCode: 400, error: "Valid name and mobile number are required." };
  }

  const created = await prisma.lead.create({
    data: {
      id: crypto.randomUUID(),
      businessId: params.businessId,
      fullName,
      phone,
      phoneDigits: digitsOnly(phone),
      email: params.email?.trim() || null,
      source: params.source || "walk_in",
      status: "new",
      interestedPlanId: params.interestedPlanId || null,
      interestedService: params.interestedService?.trim() || null,
      nextFollowupDate:
        params.nextFollowupDate && /^\d{4}-\d{2}-\d{2}$/.test(params.nextFollowupDate)
          ? parseDateOnly(params.nextFollowupDate)
          : null,
      notes: params.notes?.trim().slice(0, 2000) || null,
    },
  });

  await emitBusinessNewLeadNotification({
    businessId: params.businessId,
    leadId: created.id,
    leadName: fullName,
    interestedService: created.interestedService,
    wasDuplicate: false,
  }).catch(() => undefined);

  return { ok: true, lead: serializeMysqlLead(created) };
}

export async function mysqlUpdateBusinessLead(params: {
  businessId: string;
  leadId: string;
  updates: {
    status?: Lead["status"];
    next_followup_date?: string | null;
    notes?: string | null;
    converted_member_id?: string | null;
  };
}): Promise<{ ok: true; lead: Lead } | { ok: false; statusCode: number; error: string }> {
  const prisma = getPrismaClient();
  if (!prisma) {
    return { ok: false, statusCode: 503, error: "Database service unavailable." };
  }

  const { businessId, leadId, updates } = params;

  if (updates.converted_member_id) {
    const ownedMember = await prisma.member.findFirst({
      where: { id: updates.converted_member_id, businessId },
      select: { id: true },
    });
    if (!ownedMember) {
      return {
        ok: false,
        statusCode: 400,
        error: "Converted member not found in this business workspace.",
      };
    }
  }

  const existing = await prisma.lead.findFirst({
    where: { id: leadId, businessId },
    select: { id: true },
  });
  if (!existing) {
    return { ok: false, statusCode: 404, error: "Lead not found or access denied." };
  }

  const data: Prisma.LeadUpdateInput = {};
  if (updates.status) data.status = updates.status;
  if (updates.next_followup_date !== undefined) {
    data.nextFollowupDate = updates.next_followup_date
      ? parseDateOnly(updates.next_followup_date)
      : null;
  }
  if (updates.notes !== undefined) {
    data.notes = updates.notes ? updates.notes.slice(0, 2000) : null;
  }
  if (updates.converted_member_id !== undefined) {
    data.convertedMember = updates.converted_member_id
      ? { connect: { id: updates.converted_member_id } }
      : { disconnect: true };
  }

  const updated = await prisma.lead.update({ where: { id: leadId }, data });
  return { ok: true, lead: serializeMysqlLead(updated) };
}

export async function mysqlConvertLeadToMember(params: {
  businessId: string;
  leadId: string;
  actorName: string;
  business: Business | null | undefined;
  body: Record<string, unknown>;
}) {
  const prisma = getPrismaClient();
  if (!prisma) {
    return { ok: false as const, statusCode: 503, error: "Database service unavailable." };
  }

  const { businessId, leadId, body } = params;
  const PAYMENT_MODES = new Set(["cash", "upi", "manual", "razorpay"]);

  const fullName = typeof body.full_name === "string" ? body.full_name.trim() : "";
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";
  if (!fullName || !phone || fullName.length > 120 || phone.length > 25) {
    return {
      ok: false as const,
      statusCode: 400,
      error: "Valid full name and mobile number are required.",
    };
  }
  const email = typeof body.email === "string" ? body.email.trim() : "";
  if (email && (email.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    return { ok: false as const, statusCode: 400, error: "Please enter a valid email address." };
  }
  const planId = typeof body.planId === "string" ? body.planId : "";
  if (!planId) {
    return { ok: false as const, statusCode: 400, error: "Select a membership plan." };
  }

  const discount = Number(body.discount ?? 0);
  const paidInput = Number(body.paidAmount ?? 0);
  if (!Number.isFinite(discount) || discount < 0 || !Number.isFinite(paidInput) || paidInput < 0) {
    return {
      ok: false as const,
      statusCode: 400,
      error: "Discount and payment amount must be valid non-negative numbers.",
    };
  }
  const paymentMode =
    typeof body.paymentMode === "string" && PAYMENT_MODES.has(body.paymentMode)
      ? body.paymentMode
      : "upi";
  const timezone = params.business?.timezone || DEFAULT_BUSINESS_TIMEZONE;
  const startDate = getBusinessLocalDateString(new Date(), timezone);
  const graceDays = params.business?.grace_period_enabled
    ? normalizeGracePeriodDays(params.business.grace_period_days ?? DEFAULT_GRACE_PERIOD_DAYS)
    : 0;
  if (graceDays === null) {
    return { ok: false as const, statusCode: 500, error: "Grace Period duration is invalid." };
  }

  const outcome = await prisma.$transaction(async (tx) => {
    if (typeof tx.$queryRawUnsafe === "function") {
      await tx.$queryRawUnsafe("SELECT id FROM businesses WHERE id = ? FOR UPDATE", businessId);
    }

    const lead = await tx.lead.findFirst({
      where: { id: leadId, businessId },
      select: { id: true, status: true, convertedMemberId: true, source: true },
    });
    if (!lead) {
      return { ok: false as const, statusCode: 404, error: "Lead not found or access denied." };
    }

    if (lead.convertedMemberId) {
      const existingMember = await tx.member.findFirst({
        where: { id: lead.convertedMemberId, businessId },
        select: { id: true },
      });
      if (existingMember) {
        return {
          ok: true as const,
          statusCode: 200,
          memberId: existingMember.id,
          alreadyConverted: true,
        };
      }
      return {
        ok: false as const,
        statusCode: 409,
        error: "This lead's linked member could not be found.",
      };
    }
    if (lead.status === "converted") {
      return {
        ok: false as const,
        statusCode: 409,
        error: "This lead is already marked converted. Refresh before continuing.",
      };
    }

    // Check tenant member capacity inside the same locked transaction
    const [memberCount, business, latestSub, saasPlans] = await Promise.all([
      tx.member.count({ where: { businessId, lifecycleStatus: { not: "archived" } } }),
      tx.business.findUnique({
        where: { id: businessId },
        select: { subscriptionPlan: true, memberLimitOverride: true },
      }),
      tx.saasSubscription.findFirst({
        where: { businessId, status: { not: "renewed" } },
        orderBy: { createdAt: "desc" },
        select: { saasPlanId: true },
      }),
      tx.saasPlan.findMany({ select: { id: true, name: true, maxMembers: true, isActive: true } }),
    ]);

    let capacityBefore: MemberCapacitySummary = buildMemberCapacitySummary({
      memberCount: null,
      unavailable: true,
    });
    if (business) {
      const planById = new Map<string, number | null>();
      const planByName = new Map<string, number | null>();
      for (const p of saasPlans) {
        const norm = normalizePlanMaxMembers(p.maxMembers);
        planById.set(p.id, norm);
        const key = p.name.trim().toLowerCase();
        if (key && (!planByName.has(key) || p.isActive !== false)) planByName.set(key, norm);
      }
      const key = (business.subscriptionPlan || "").trim().toLowerCase();
      const planMax =
        (key ? planByName.get(key) : undefined) ??
        (latestSub ? planById.get(latestSub.saasPlanId) : undefined) ??
        null;
      capacityBefore = buildMemberCapacitySummary({
        memberCount,
        overrideLimit: parsePositiveCapacityInt(business.memberLimitOverride),
        planMaxMembers: planMax,
      });
    }
    const capCheck = checkCanAddMembers(capacityBefore, 1);
    if (!capCheck.allowed) {
      return {
        ok: false as const,
        statusCode: 403,
        error: capCheck.error,
        code: "MEMBER_CAPACITY_REACHED",
        capacity: capacityBefore,
      };
    }

    const plan = await tx.membershipPlan.findFirst({
      where: { id: planId, businessId, isActive: true },
      select: { id: true, name: true, durationDays: true, price: true },
    });
    if (!plan) {
      return {
        ok: false as const,
        statusCode: 400,
        error: "Selected membership plan is unavailable.",
      };
    }

    const existingCodes = await tx.member.findMany({
      where: { businessId },
      select: { memberCode: true },
    });
    const usedCodes = new Set(existingCodes.map((r) => r.memberCode));
    let suffix = 101;
    while (usedCodes.has(`M-${suffix}`)) suffix += 1;
    const memberCode = `M-${suffix}`;

    const endDate = addCalendarDaysToIsoDate(startDate, Number(plan.durationDays));
    const graceUntilDate = addCalendarDaysToIsoDate(endDate, graceDays);
    const finalAmount = Math.max(0, Number(plan.price) - discount);
    const paidAmount = Math.min(paidInput, finalAmount);
    const balanceAmount = Math.max(0, finalAmount - paidAmount);
    const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 2000) || null : null;

    const memberId = crypto.randomUUID();
    const membershipId = crypto.randomUUID();

    await tx.member.create({
      data: {
        id: memberId,
        businessId,
        memberCode,
        fullName,
        phone,
        phoneDigits: digitsOnly(phone),
        email: email || null,
        gender:
          body.gender === "male" || body.gender === "female" || body.gender === "other"
            ? body.gender
            : null,
        joinDate: parseDateOnly(startDate),
        status: "active",
        lifecycleStatus: "active",
        notes,
      },
    });

    await tx.membership.create({
      data: {
        id: membershipId,
        businessId,
        memberId,
        planId: plan.id,
        startDate: parseDateOnly(startDate),
        endDate: parseDateOnly(endDate),
        graceUntilDate: parseDateOnly(graceUntilDate),
        planFee: Number(plan.price),
        discount,
        finalAmount,
        paidAmount,
        balanceAmount,
        status: "active",
        actionType: "initial",
        notes,
      },
    });

    let paymentId: string | null = null;
    if (paidAmount > 0) {
      paymentId = crypto.randomUUID();
      await tx.memberPayment.create({
        data: {
          id: paymentId,
          businessId,
          membershipId,
          memberId,
          amount: paidAmount,
          paymentMode,
          transactionRef: `${paymentMode.toUpperCase()}-${crypto.randomUUID().slice(0, 8)}`,
          status: balanceAmount === 0 ? "paid" : "partial",
          notes: "Initial payment upon lead conversion",
        },
      });
    }

    await tx.lead.update({
      where: { id: leadId },
      data: {
        status: "converted",
        convertedMemberId: memberId,
      },
    });

    await tx.activityLog.create({
      data: {
        id: crypto.randomUUID(),
        businessId,
        userName: params.actorName,
        entityType: "member",
        entityId: memberId,
        action: "Lead Converted",
        description: `Converted lead ${fullName} into member (${memberCode}) on plan ${plan.name}`,
      },
    });

    return { ok: true as const, statusCode: 201, memberId, membershipId, paymentId, paidAmount };
  });

  if (!outcome.ok) return outcome;
  if ("alreadyConverted" in outcome && outcome.alreadyConverted) return outcome;

  if (outcome.paymentId && outcome.paidAmount && outcome.paidAmount > 0) {
    await emitBusinessPaymentRecordedNotification({
      businessId,
      paymentId: outcome.paymentId,
      memberId: outcome.memberId,
      memberName: fullName,
      amount: outcome.paidAmount,
      currency: params.business?.currency || "INR",
      paymentMode,
      dataSource: "manual",
    }).catch(() => undefined);
  }
  invalidateNotificationSyncCache("business_admin", businessId);

  return outcome;
}
