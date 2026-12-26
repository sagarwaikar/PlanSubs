import { requireApiRole } from "@/lib/supabase/auth";
import { logAndBuildSafeError, noStoreJson } from "@/lib/security";
import { getActiveAnnouncementsForBusinessUser } from "@/lib/system-announcements-server";

export async function GET() {
  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;
  const ctx = auth.context!;
  if (!ctx.businessId || !ctx.userId) {
    return noStoreJson({ announcements: [] });
  }

  try {
    const announcements = await getActiveAnnouncementsForBusinessUser({
      businessId: ctx.businessId,
      userId: ctx.userId,
    });
    return noStoreJson({ announcements });
  } catch (err) {
    const safe = logAndBuildSafeError(
      "api/business/announcements:GET",
      err,
      "Could not load system announcements."
    );
    return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 500 });
  }
}
