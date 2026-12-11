import { NextRequest } from "next/server";
import { requireAnyApiRole } from "@/lib/supabase/auth";
import {
  noStoreJson,
  readJsonBodyWithLimit,
  verifySameOriginRequest,
} from "@/lib/security";
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/lib/notifications-server";

export async function GET(request: NextRequest) {
  const auth = await requireAnyApiRole(["super_admin", "business_admin"], {
    includeCapacity: false,
  });
  if (auth.response) return auth.response;

  const ctx = auth.context!;
  if (ctx.role === "business_admin" && !ctx.businessId) {
    return noStoreJson({ error: "Business workspace not found." }, { status: 403 });
  }

  const sp = request.nextUrl.searchParams;
  const rawLimit = Number(sp.get("limit") || "12");
  const rawOffset = Number(sp.get("offset") || "0");
  const limit = Number.isFinite(rawLimit) ? Math.min(50, Math.max(1, Math.floor(rawLimit))) : 12;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.floor(rawOffset)) : 0;
  const filter = sp.get("filter") === "unread" ? "unread" : "all";
  const sync = sp.get("sync") !== "0";

  const result = await listNotifications({
    role: ctx.role,
    businessId: ctx.role === "super_admin" ? null : ctx.businessId,
    limit,
    offset,
    filter,
    sync,
  });

  return noStoreJson(result);
}

export async function PATCH(request: NextRequest) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const auth = await requireAnyApiRole(["super_admin", "business_admin"], {
    includeCapacity: false,
  });
  if (auth.response) return auth.response;

  const ctx = auth.context!;
  if (ctx.role === "business_admin" && !ctx.businessId) {
    return noStoreJson({ error: "Business workspace not found." }, { status: 403 });
  }

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 4096);
  if (!parsed.ok) {
    return noStoreJson({ error: parsed.error }, { status: parsed.status });
  }
  const body = parsed.data;
  const action = typeof body.action === "string" ? body.action : "";
  const businessId = ctx.role === "super_admin" ? null : ctx.businessId;

  if (action === "mark_read") {
    const id = typeof body.id === "string" ? body.id.trim() : "";
    if (!id) {
      return noStoreJson({ error: "Notification ID is required." }, { status: 400 });
    }
    const result = await markNotificationRead({
      role: ctx.role,
      businessId,
      notificationId: id,
    });
    if (!result.ok) {
      return noStoreJson({ error: result.error }, { status: result.statusCode });
    }
    return noStoreJson({ ok: true });
  }

  if (action === "mark_all_read") {
    const result = await markAllNotificationsRead({
      role: ctx.role,
      businessId,
    });
    if (!result.ok) {
      return noStoreJson({ error: result.error }, { status: result.statusCode });
    }
    return noStoreJson({ ok: true, updatedCount: result.updatedCount });
  }

  return noStoreJson({ error: "Unsupported notification action." }, { status: 400 });
}
