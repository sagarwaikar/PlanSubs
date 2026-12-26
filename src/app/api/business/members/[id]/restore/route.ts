import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import { isMysqlConfigured } from "@/lib/db";
import { mysqlRestoreBusinessMember } from "@/lib/mysql-business-server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { allowLocalFallback, noStoreJson, verifySameOriginRequest } from "@/lib/security";
import { checkCanAddMembers } from "@/lib/member-capacity";
import {
  getLocalMemberLifecycle,
  getSingleBusinessCapacitySummary,
  setLocalMemberLifecycle,
  withBusinessCapacityLock,
} from "@/lib/member-capacity-server";

export async function POST(request: NextRequest, context: RouteContext<"/api/business/members/[id]/restore">) {
  const origin = verifySameOriginRequest(request); if (!origin.ok) return origin.response;
  const auth = await requireApiRole("business_admin"); if (auth.response) return auth.response;
  const businessId = auth.context?.businessId; if (!businessId) return noStoreJson({ error: "Business workspace not found." }, { status: 403 });
  const { id } = await context.params;
  const capacityHint = {
    subscription_plan: auth.context?.business?.current_plan_name ?? null,
    member_limit_override: auth.context?.business?.member_limit_override ?? null,
  };

  if (isMysqlConfigured()) {
    const result = await mysqlRestoreBusinessMember({ businessId, memberId: id });
    if (!result.ok) {
      return noStoreJson(
        {
          error: result.error,
          ...("code" in result && result.code ? { code: result.code } : {}),
          ...("capacity" in result && result.capacity ? { capacity: result.capacity } : {}),
        },
        { status: result.statusCode }
      );
    }
    return noStoreJson({ ok: true, mode: "database", capacity: result.capacity });
  }

  return withBusinessCapacityLock(businessId, async () => {
    const admin = createSupabaseAdminClient();
    if (!admin) {
      if (!allowLocalFallback()) {
        return noStoreJson({ error: "Database service unavailable." }, { status: 503 });
      }
      const currentLifecycle = getLocalMemberLifecycle(businessId, id);
      if (currentLifecycle !== "active") {
        const capacityBefore = await getSingleBusinessCapacitySummary(businessId, capacityHint);
        const check = checkCanAddMembers(capacityBefore, 1);
        if (!check.allowed) {
          return noStoreJson(
            {
              error: check.error.replace("cannot add new members", "cannot restore archived members"),
              code: "MEMBER_CAPACITY_REACHED",
              capacity: capacityBefore,
            },
            { status: 403 }
          );
        }
      }
      setLocalMemberLifecycle(businessId, id, "active");
      const capacity = await getSingleBusinessCapacitySummary(businessId, capacityHint);
      return noStoreJson({ ok: true, mode: "local", capacity });
    }

    const { data: existing, error: fetchError } = await admin
      .from("members")
      .select("id,lifecycle_status")
      .eq("id", id)
      .eq("business_id", businessId)
      .maybeSingle();

    if (fetchError) return noStoreJson({ error: "Could not verify member." }, { status: 400 });
    if (!existing) return noStoreJson({ error: "Member not found or access denied." }, { status: 404 });

    if (existing.lifecycle_status === "archived") {
      const capacityBefore = await getSingleBusinessCapacitySummary(businessId, capacityHint);
      const check = checkCanAddMembers(capacityBefore, 1);
      if (!check.allowed) {
        return noStoreJson(
          {
            error: check.error.replace("cannot add new members", "cannot restore archived members"),
            code: "MEMBER_CAPACITY_REACHED",
            capacity: capacityBefore,
          },
          { status: 403 }
        );
      }
    }

    const { data, error } = await admin
      .from("members")
      .update({ lifecycle_status: "active", archived_at: null, archived_by_name: null })
      .eq("id", id)
      .eq("business_id", businessId)
      .select("id")
      .maybeSingle();

    if (error) return noStoreJson({ error: "Could not restore member." }, { status: 400 });
    if (!data) return noStoreJson({ error: "Member not found or access denied." }, { status: 404 });
    const capacity = await getSingleBusinessCapacitySummary(businessId, capacityHint);
    return noStoreJson({ ok: true, mode: "database", capacity });
  });
}
