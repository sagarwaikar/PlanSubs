import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import { isMysqlConfigured } from "@/lib/db";
import { mysqlUpdateBusinessLead } from "@/lib/mysql-leads-server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { updateBusinessPublicEnquiryLead } from "@/lib/public-enquiry-server";
import {
  isStrictCalendarDate,
  noStoreJson,
  readJsonBodyWithLimit,
  verifySameOriginRequest,
} from "@/lib/security";
import type { LeadStatus } from "@/types";

const VALID_STATUSES: LeadStatus[] = ["new", "follow_up", "trial", "converted", "dropped"];

export async function PATCH(
  request: NextRequest,
  context: RouteContext<"/api/business/public-enquiry/leads/[id]">
) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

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
  if (!parsed.ok) {
    return noStoreJson({ error: parsed.error }, { status: parsed.status });
  }
  const body = parsed.data;

  const updates: {
    status?: LeadStatus;
    next_followup_date?: string | null;
    notes?: string | null;
    converted_member_id?: string | null;
  } = {};

  if (typeof body.status === "string" && VALID_STATUSES.includes(body.status as LeadStatus)) {
    updates.status = body.status as LeadStatus;
  }
  if (body.next_followup_date === null) {
    updates.next_followup_date = null;
  } else if (typeof body.next_followup_date === "string") {
    const trimmed = body.next_followup_date.trim();
    if (!trimmed) {
      updates.next_followup_date = null;
    } else if (!isStrictCalendarDate(trimmed)) {
      return noStoreJson({ error: "Invalid follow-up date (expected YYYY-MM-DD)." }, { status: 400 });
    } else {
      updates.next_followup_date = trimmed;
    }
  }
  if (body.notes === null || typeof body.notes === "string") {
    updates.notes = typeof body.notes === "string" ? body.notes.slice(0, 4000) : null;
  }
  if (body.converted_member_id === null) {
    updates.converted_member_id = null;
  } else if (typeof body.converted_member_id === "string" && body.converted_member_id.trim()) {
    const memberId = body.converted_member_id.trim();
    // Verify converted_member_id belongs to this business in Supabase mode
    const admin = createSupabaseAdminClient();
    if (admin) {
      const { data: ownedMember } = await admin
        .from("members")
        .select("id")
        .eq("id", memberId)
        .eq("business_id", ctx.businessId)
        .maybeSingle();
      if (!ownedMember) {
        return noStoreJson(
          { error: "Converted member not found in this business workspace." },
          { status: 400 }
        );
      }
    }
    updates.converted_member_id = memberId;
  }

  if (Object.keys(updates).length === 0) {
    return noStoreJson({ error: "No valid lead changes were supplied." }, { status: 400 });
  }

  const { id } = await context.params;
  if (isMysqlConfigured()) {
    const res = await mysqlUpdateBusinessLead({
      businessId: ctx.businessId,
      leadId: id,
      updates,
    });
    if (!res.ok) {
      return noStoreJson({ error: res.error }, { status: res.statusCode });
    }
    return noStoreJson({ lead: res.lead });
  }

  const updated = await updateBusinessPublicEnquiryLead({
    businessId: ctx.businessId,
    leadId: id,
    updates,
  });

  if (!updated) {
    return noStoreJson({ error: "Lead not found or access denied." }, { status: 404 });
  }

  return noStoreJson({ lead: updated });
}
