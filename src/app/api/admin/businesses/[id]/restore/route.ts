import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import { restoreAdminBusiness } from "@/lib/admin-server";
import { noStoreJson, verifySameOriginRequest } from "@/lib/security";

export async function POST(request: NextRequest, context: RouteContext<"/api/admin/businesses/[id]/restore">) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const auth = await requireApiRole("super_admin");
  if (auth.response) return auth.response;
  const { id } = await context.params;
  const result = await restoreAdminBusiness({
    businessId: id,
    actorName: auth.context?.fullName || auth.context?.email || "Platform Super Admin",
    actorUserId: auth.context?.userId,
  });
  if (!result.ok) return noStoreJson({ error: result.error }, { status: result.statusCode });
  return noStoreJson({ business: result.business });
}
