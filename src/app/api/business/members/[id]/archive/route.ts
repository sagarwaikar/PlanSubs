import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import { isMysqlConfigured } from "@/lib/db";
import { mysqlArchiveBusinessMember } from "@/lib/mysql-business-server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { allowLocalFallback, noStoreJson, verifySameOriginRequest } from "@/lib/security";
import {
  getSingleBusinessCapacitySummary,
  setLocalMemberLifecycle,
} from "@/lib/member-capacity-server";

export async function POST(request: NextRequest, context: RouteContext<"/api/business/members/[id]/archive">) {
  const origin = verifySameOriginRequest(request); if (!origin.ok) return origin.response;
  const auth = await requireApiRole("business_admin"); if (auth.response) return auth.response;
  const businessId = auth.context?.businessId; if (!businessId) return noStoreJson({ error: "Business workspace not found." }, { status: 403 });
  const { id } = await context.params;
  // Consume optional small JSON body cleanly without rejecting empty POST requests
  const rawBody = await request.text().catch(() => "");
  if (rawBody.length > 4096) {
    return noStoreJson({ error: "Request body is too large." }, { status: 413 });
  }
  const capacityHint = {
    subscription_plan: auth.context?.business?.current_plan_name ?? null,
    member_limit_override: auth.context?.business?.member_limit_override ?? null,
  };
  if (isMysqlConfigured()) {
    const result = await mysqlArchiveBusinessMember({
      businessId,
      memberId: id,
      actorName: auth.context?.fullName || "Business Admin",
      capacityHint,
    });
    if (!result.ok) return noStoreJson({ error: result.error }, { status: result.statusCode });
    return noStoreJson({ ok: true, mode: "database", capacity: result.capacity });
  }
  const admin = createSupabaseAdminClient();
  if (!admin) {
    if (!allowLocalFallback()) {
      return noStoreJson({ error: "Database service unavailable." }, { status: 503 });
    }
    setLocalMemberLifecycle(businessId, id, "archived");
    const capacity = await getSingleBusinessCapacitySummary(businessId, capacityHint);
    return noStoreJson({ ok: true, mode: "local", capacity });
  }
  const { data, error } = await admin.from("members").update({ lifecycle_status: "archived", archived_at: new Date().toISOString(), archived_by_name: auth.context?.fullName || "Business Admin" }).eq("id", id).eq("business_id", businessId).select("id").maybeSingle();
  if (error) return noStoreJson({ error: "Could not archive member." }, { status: 400 });
  if (!data) return noStoreJson({ error: "Member not found or access denied." }, { status: 404 });
  const capacity = await getSingleBusinessCapacitySummary(businessId, capacityHint);
  return noStoreJson({ ok: true, mode: "database", capacity });
}
