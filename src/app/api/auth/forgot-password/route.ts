import { NextRequest } from "next/server";
import { isMysqlConfigured } from "@/lib/db";
import { isSmtpConfigured, sendPasswordResetEmail } from "@/lib/email-server";
import {
  createMysqlPasswordResetToken,
  PASSWORD_RESET_TOKEN_TTL_MINUTES,
} from "@/lib/mysql-auth-server";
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

function resolvePublicAppBaseUrl(request: NextRequest): string {
  const configured = (
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.APP_ORIGIN ||
    ""
  )
    .trim()
    .replace(/\/+$/, "");
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      // Fall back to request origin below
    }
  }
  return new URL(request.url).origin;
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
    const tokenResult = await createMysqlPasswordResetToken(rawIdentifier);

    if (
      tokenResult.created &&
      tokenResult.rawToken &&
      tokenResult.recipientEmail &&
      isSmtpConfigured()
    ) {
      const baseUrl = resolvePublicAppBaseUrl(request);
      const resetUrl = `${baseUrl}/reset-password?token=${encodeURIComponent(tokenResult.rawToken)}`;
      await sendPasswordResetEmail({
        to: tokenResult.recipientEmail,
        resetUrl,
        expiresInMinutes: PASSWORD_RESET_TOKEN_TTL_MINUTES,
        recipientName: tokenResult.recipientName,
      });
    }

    // Always return the same generic response so account existence is never revealed.
    return noStoreJson({
      ok: true,
      message: isSmtpConfigured()
        ? "If a matching account with an email address exists, a password reset link has been sent."
        : "If a matching account exists, recovery instructions have been recorded. Contact your MemSubs platform administrator if outbound email delivery is not enabled.",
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
