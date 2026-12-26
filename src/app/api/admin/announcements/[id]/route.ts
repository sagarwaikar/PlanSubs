import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import {
  logAndBuildSafeError,
  noStoreJson,
  readJsonBodyWithLimit,
  verifySameOriginRequest,
} from "@/lib/security";
import { updateSystemAnnouncement } from "@/lib/system-announcements-server";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const auth = await requireApiRole("super_admin");
  if (auth.response) return auth.response;

  const { id } = await context.params;
  if (!id || id.length > 64) {
    return noStoreJson({ error: "Invalid announcement ID." }, { status: 400 });
  }

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 32_768);
  if (!parsed.ok) {
    return noStoreJson({ error: parsed.error }, { status: parsed.status });
  }

  try {
    const result = await updateSystemAnnouncement({
      id,
      body: parsed.data,
    });
    if (!result.ok) {
      return noStoreJson({ error: result.error }, { status: result.statusCode });
    }
    return noStoreJson({ announcement: result.announcement });
  } catch (err) {
    const safe = logAndBuildSafeError(
      "api/admin/announcements/[id]:PATCH",
      err,
      "Could not update system announcement."
    );
    return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 500 });
  }
}
