import { NextRequest } from "next/server";
import { isMysqlConfigured } from "@/lib/db";
import { createMysqlPasswordResetToken } from "@/lib/mysql-auth-server";
import { consumeMysqlRateLimit } from "@/lib/rate-limit-server";
import {
  extractTrustedClientIp,
  hashRateLimitKey,
  noStoreJson,
  readJsonBodyWithLimit,
  verifySameOriginRequest,
} from "@/lib/security";

interface ForgotPasswordPayload {
  identifier?: string;
  email?: string;
}

export async function POST(request: NextRequest) {
  const sameOrigin = verifySameOriginRequest(request);
  if (!sameOrigin.ok) {
    return sameOrigin.response;
  }

  const parsed = await readJsonBodyWithLimit<ForgotPasswordPayload>(request, 4096);
  if (!parsed.ok) {
    return noStoreJson({ error: parsed.error }, { status: parsed.status });
  }

  const rawIdentifier = (parsed.data.identifier ?? parsed.data.email ?? "").trim();
  if (!rawIdentifier || rawIdentifier.length > 254) {
    return noStoreJson({ error: "Username or email address is required." }, { status: 400 });
  }

  const ip = extractTrustedClientIp(request);
  const allowed = await consumeMysqlRateLimit({
    scope: "auth_forgot_password",
    rateKey: hashRateLimitKey(`${ip}:${rawIdentifier.toLowerCase()}`),
    maxAttempts: 5,
    windowMinutes: 15,
    failClosed: false,
  });

  if (!allowed) {
    return noStoreJson(
      { error: "Too many password reset requests. Please try again later." },
      { status: 429 }
    );
  }

  if (isMysqlConfigured()) {
    await createMysqlPasswordResetToken(rawIdentifier);
    return noStoreJson({
      ok: true,
      message:
        "If a matching account exists, recovery instructions have been recorded. Contact your MemSubs platform administrator if outbound email delivery is not enabled.",
    });
  }

  return noStoreJson(
    {
      error:
        "Password reset email delivery is not configured in this environment. Please contact your MemSubs platform administrator for assistance.",
    },
    { status: 503 }
  );
}
