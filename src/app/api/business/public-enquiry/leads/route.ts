import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import { isMysqlConfigured } from "@/lib/db";
import { mysqlCreateManualBusinessLead, mysqlListBusinessLeads } from "@/lib/mysql-leads-server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  allowLocalFallback,
  noStoreJson,
  readJsonBodyWithLimit,
  verifySameOriginRequest,
} from "@/lib/security";
import { listBusinessPublicEnquiryLeads } from "@/lib/public-enquiry-server";
import type { Lead } from "@/types";

export async function GET(request: NextRequest) {
  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;
  const ctx = auth.context!;
  if (!ctx.businessId) {
    return noStoreJson({ error: "Business scope is required." }, { status: 403 });
  }
  if (ctx.business?.leads_management_enabled === false) {
    return noStoreJson({ error: "Leads Management is disabled for this business." }, { status: 403 });
  }

  const includeAll = request.nextUrl.searchParams.get("all") === "1";
  if (isMysqlConfigured()) {
    const leads = await mysqlListBusinessLeads(ctx.businessId, { publicOnly: !includeAll });
    return noStoreJson({ leads });
  }

  const leads = await listBusinessPublicEnquiryLeads(ctx.businessId);
  return noStoreJson({ leads });
}

export async function POST(request: NextRequest) {
  const origin = verifySameOriginRequest(request);
  if (!origin.ok) return origin.response;

  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;
  const ctx = auth.context!;
  if (!ctx.businessId) {
    return noStoreJson({ error: "Business scope is required." }, { status: 403 });
  }
  if (ctx.business?.leads_management_enabled === false) {
    return noStoreJson({ error: "Leads Management is disabled for this business." }, { status: 403 });
  }

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 16_384);
  if (!parsed.ok) return noStoreJson({ error: parsed.error }, { status: parsed.status });
  const body = parsed.data;

  const fullName =
    typeof body.full_name === "string"
      ? body.full_name.trim()
      : typeof body.fullName === "string"
        ? body.fullName.trim()
        : "";
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim() : undefined;
  const source =
    typeof body.source === "string" ? (body.source as Lead["source"]) : "walk_in";
  const interestedPlanId =
    typeof body.interested_plan_id === "string"
      ? body.interested_plan_id
      : typeof body.interestedPlanId === "string"
        ? body.interestedPlanId
        : undefined;
  const interestedService =
    typeof body.interested_service === "string"
      ? body.interested_service
      : typeof body.interestedService === "string"
        ? body.interestedService
        : undefined;
  const nextFollowupDate =
    typeof body.next_followup_date === "string"
      ? body.next_followup_date
      : typeof body.nextFollowupDate === "string"
        ? body.nextFollowupDate
        : undefined;
  const notes = typeof body.notes === "string" ? body.notes : undefined;

  if (isMysqlConfigured()) {
    const result = await mysqlCreateManualBusinessLead({
      businessId: ctx.businessId,
      fullName,
      phone,
      email,
      source,
      interestedPlanId,
      interestedService,
      nextFollowupDate,
      notes,
    });
    if (!result.ok) {
      return noStoreJson({ error: result.error }, { status: result.statusCode });
    }
    return noStoreJson({ ok: true, mode: "database", lead: result.lead }, { status: 201 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    if (!allowLocalFallback()) {
      return noStoreJson({ error: "Database service unavailable." }, { status: 503 });
    }
    return noStoreJson({ ok: true, mode: "local" });
  }

  if (!fullName || !phone) {
    return noStoreJson({ error: "Valid name and mobile number are required." }, { status: 400 });
  }

  const { data, error } = await admin
    .from("leads")
    .insert({
      business_id: ctx.businessId,
      full_name: fullName,
      phone,
      email: email || null,
      source,
      status: "new",
      interested_plan_id: interestedPlanId || null,
      interested_service: interestedService || null,
      next_followup_date: nextFollowupDate || null,
      notes: notes || null,
    })
    .select("*")
    .single();
  if (error || !data) {
    return noStoreJson({ error: "Could not create lead." }, { status: 500 });
  }
  return noStoreJson({ ok: true, mode: "database", lead: data }, { status: 201 });
}
