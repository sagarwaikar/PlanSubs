import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import {
  logAndBuildSafeError,
  noStoreJson,
  verifySameOriginRequest,
} from "@/lib/security";
import { dismissAnnouncementForUser } from "@/lib/system-announcements-server";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;
  const ctx = auth.context!;
  if (!ctx.businessId || !ctx.userId) {
    return noStoreJson({ error: "Business scope is required." }, { status: 403 });
  }

  const { id } = await context.params;
  if (!id || id.length > 64) {
    return noStoreJson({ error: "Invalid announcement ID." }, { status: 400 });
  }

  try {
    const result = await dismissAnnouncementForUser({
      announcementId: id,
      businessId: ctx.businessId,
      userId: ctx.userId,
    });
    if (!result.ok) {
      return noStoreJson({ error: result.error }, { status: result.statusCode });
    }
    return noStoreJson({ ok: true });
  } catch (err) {
    const safe = logAndBuildSafeError(
      "api/business/announcements/[id]/dismiss:POST",
      err,
      "Could not dismiss announcement."
    );
    return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 500 });
  }
}
