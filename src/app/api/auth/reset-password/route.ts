import { NextRequest } from "next/server";
import { isMysqlConfigured } from "@/lib/db";
import { APP_SESSION_COOKIE, completeMysqlPasswordReset } from "@/lib/mysql-auth-server";
import { consumeMysqlRateLimit } from "@/lib/rate-limit-server";
import {
  extractTrustedClientIp,
  hashRateLimitKey,
  noStoreJson,
  readJsonBodyWithLimit,
  verifySameOriginRequest,
} from "@/lib/security";

interface ResetPasswordPayload {
  token?: string;
  password?: string;
  confirmPassword?: string;
}

export async function POST(request: NextRequest) {
  const sameOrigin = verifySameOriginRequest(request);
  if (!sameOrigin.ok) {
    return sameOrigin.response;
  }

  const ip = extractTrustedClientIp(request);
  const allowed = await consumeMysqlRateLimit({
    scope: "auth_reset_password",
    rateKey: hashRateLimitKey(ip),
    maxAttempts: 10,
    windowMinutes: 15,
    failClosed: false,
  });

  if (!allowed) {
    return noStoreJson(
      { error: "Too many reset attempts. Please try again later." },
      { status: 429 }
    );
  }

  const parsed = await readJsonBodyWithLimit<ResetPasswordPayload>(request, 8192);
  if (!parsed.ok) {
    return noStoreJson({ error: parsed.error }, { status: parsed.status });
  }

  const token = typeof parsed.data.token === "string" ? parsed.data.token.trim() : "";
  const password = typeof parsed.data.password === "string" ? parsed.data.password : "";
  const confirmPassword =
    typeof parsed.data.confirmPassword === "string" ? parsed.data.confirmPassword : undefined;

  if (password.length < 10 || password.length > 128) {
    return noStoreJson(
      { error: "Use at least 10 characters for your password." },
      { status: 400 }
    );
  }
  if (confirmPassword !== undefined && password !== confirmPassword) {
    return noStoreJson({ error: "The passwords do not match." }, { status: 400 });
  }

  if (isMysqlConfigured()) {
    if (!token) {
      return noStoreJson(
        {
          error:
            "A valid password reset token is required. Request a new reset link or contact your administrator.",
        },
        { status: 400 }
      );
    }

    const result = await completeMysqlPasswordReset({
      rawToken: token,
      newPassword: password,
    });
    if (!result.ok) {
      return noStoreJson({ error: result.error }, { status: 400 });
    }

    const response = noStoreJson({
      ok: true,
      message: "Password updated successfully.",
    });
    response.cookies.set(APP_SESSION_COOKIE, "", {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 0,
    });
    return response;
  }

  return noStoreJson(
    { error: "Password update is not configured. Please contact your administrator." },
    { status: 503 }
  );
}
