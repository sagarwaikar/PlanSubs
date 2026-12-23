import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import {
  logAndBuildSafeError,
  noStoreJson,
  readJsonBodyWithLimit,
  verifySameOriginRequest,
} from "@/lib/security";
import {
  createSystemAnnouncement,
  listAdminSystemAnnouncements,
} from "@/lib/system-announcements-server";

export async function GET() {
  const auth = await requireApiRole("super_admin");
  if (auth.response) return auth.response;

  try {
    const announcements = await listAdminSystemAnnouncements();
    return noStoreJson({ announcements });
  } catch (err) {
    const safe = logAndBuildSafeError(
      "api/admin/announcements:GET",
      err,
      "Could not load system announcements."
    );
    return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const auth = await requireApiRole("super_admin");
  if (auth.response) return auth.response;
  const ctx = auth.context!;

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 32_768);
  if (!parsed.ok) {
    return noStoreJson({ error: parsed.error }, { status: parsed.status });
  }
  const body = parsed.data;

  try {
    const result = await createSystemAnnouncement({
      input: {
        title: body.title,
        message: body.message,
        announcement_type: body.announcement_type,
        audience_type: body.audience_type,
        target_business_ids: body.target_business_ids,
        starts_at: body.starts_at,
        ends_at: body.ends_at,
        publish_mode: body.publish_mode,
        status: body.status,
      },
      actorUserId: ctx.userId || null,
      actorName: ctx.fullName || ctx.email || "Super Admin",
    });

    if (!result.ok) {
      return noStoreJson({ error: result.error }, { status: result.statusCode });
    }

    return noStoreJson({ announcement: result.announcement }, { status: 201 });
  } catch (err) {
    const safe = logAndBuildSafeError(
      "api/admin/announcements:POST",
      err,
      "Could not create system announcement."
    );
    return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 500 });
  }
}
