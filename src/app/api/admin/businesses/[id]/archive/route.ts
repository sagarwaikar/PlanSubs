import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import { archiveAdminBusiness } from "@/lib/admin-server";
import { noStoreJson, readJsonBodyWithLimit, verifySameOriginRequest } from "@/lib/security";

export async function POST(request: NextRequest, context: RouteContext<"/api/admin/businesses/[id]/archive">) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const auth = await requireApiRole("super_admin");
  if (auth.response) return auth.response;
  const { id } = await context.params;
  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 8_192);
  if (!parsed.ok) return noStoreJson({ error: parsed.error }, { status: parsed.status });
  const reason = typeof parsed.data.reason === "string" ? parsed.data.reason : "";
  const result = await archiveAdminBusiness({
    businessId: id,
    actorName: auth.context?.fullName || auth.context?.email || "Platform Super Admin",
    actorUserId: auth.context?.userId,
    reason,
  });
  if (!result.ok) return noStoreJson({ error: result.error }, { status: result.statusCode });
  return noStoreJson({ business: result.business });
}
