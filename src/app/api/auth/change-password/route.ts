import { cookies } from "next/headers";
import { NextRequest } from "next/server";
import { isMysqlConfigured } from "@/lib/db";
import { isDevAuthEnabled } from "@/lib/dev-auth";
import { APP_SESSION_COOKIE, changeMysqlPassword } from "@/lib/mysql-auth-server";
import { consumeMysqlRateLimit } from "@/lib/rate-limit-server";
import {
  extractTrustedClientIp,
  hashRateLimitKey,
  noStoreJson,
  readJsonBodyWithLimit,
  verifySameOriginRequest,
} from "@/lib/security";
import { requireAnyApiRole } from "@/lib/supabase/auth";

interface ChangePasswordPayload {
  currentPassword?: string;
  newPassword?: string;
  confirmPassword?: string;
}

export async function POST(request: NextRequest) {
  const sameOrigin = verifySameOriginRequest(request);
  if (!sameOrigin.ok) {
    return sameOrigin.response;
  }

  const { context, response } = await requireAnyApiRole(["super_admin", "business_admin"], {
    includeCapacity: false,
  });
  if (response || !context) {
    return response;
  }

  const ip = extractTrustedClientIp(request);
  const allowed = await consumeMysqlRateLimit({
    scope: "auth_change_password",
    rateKey: hashRateLimitKey(`${context.userId}:${ip}`),
    maxAttempts: 10,
    windowMinutes: 15,
    failClosed: false,
  });

  if (!allowed) {
    return noStoreJson(
      { error: "Too many password change attempts. Please wait a few minutes and try again." },
      { status: 429 }
    );
  }

  const parsed = await readJsonBodyWithLimit<ChangePasswordPayload>(request, 8192);
  if (!parsed.ok) {
    return noStoreJson({ error: parsed.error }, { status: parsed.status });
  }

  const currentPassword =
    typeof parsed.data.currentPassword === "string" ? parsed.data.currentPassword : "";
  const newPassword =
    typeof parsed.data.newPassword === "string" ? parsed.data.newPassword : "";
  const confirmPassword =
    typeof parsed.data.confirmPassword === "string" ? parsed.data.confirmPassword : undefined;

  if (!currentPassword) {
    return noStoreJson({ error: "Current password is required." }, { status: 400 });
  }
  if (newPassword.length < 8 || newPassword.length > 128) {
    return noStoreJson(
      { error: "Use a strong password between 8 and 128 characters." },
      { status: 400 }
    );
  }
  if (confirmPassword !== undefined && newPassword !== confirmPassword) {
    return noStoreJson({ error: "Passwords do not match." }, { status: 400 });
  }

  if (isMysqlConfigured()) {
    const cookieStore = await cookies();
    const currentRawToken = cookieStore.get(APP_SESSION_COOKIE)?.value ?? null;
    const result = await changeMysqlPassword({
      userId: context.userId,
      currentPassword,
      newPassword,
      currentRawToken,
    });
    if (!result.ok) {
      return noStoreJson({ error: result.error }, { status: result.statusCode });
    }
    return noStoreJson({ ok: true, message: "Password updated successfully." });
  }

  if (isDevAuthEnabled()) {
    return noStoreJson(
      {
        error:
          "In local demo mode, update MEMSUBS_DEV_ADMIN_PASSWORD in .env.local or ask Super Admin to reset business passwords.",
      },
      { status: 400 }
    );
  }

  return noStoreJson({ error: "Password update service is not configured." }, { status: 503 });
}
