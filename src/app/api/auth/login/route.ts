import { NextResponse, type NextRequest } from "next/server";
import { isMysqlConfigured } from "@/lib/db";
import { APP_SESSION_COOKIE, authenticateWithMysql } from "@/lib/mysql-auth-server";
import { consumeMysqlRateLimit } from "@/lib/rate-limit-server";
import {
  AUTH_SESSION_COOKIE,
  findDemoAccount,
  isDevAuthEnabled,
  serializeSession,
  verifyDemoAccountPassword,
  type SessionData,
} from "@/lib/dev-auth";
import { verifyLocalAdminCreatedAccount } from "@/lib/admin-server";
import { sanitizePublicEmail } from "@/lib/auth-username";
import {
  extractTrustedClientIp,
  hashRateLimitKey,
  readJsonBodyWithLimit,
  verifySameOriginRequest,
} from "@/lib/security";

const MAX_LOCAL_BUCKETS = 10_000;
const localAttempts = new Map<string, { count: number; resetAt: number }>();

function consumeLocalLoginRateLimit(key: string, maxAttempts = 15, windowMs = 60_000): boolean {
  const now = Date.now();
  // Prune expired buckets when map grows large to prevent memory exhaustion
  if (localAttempts.size >= MAX_LOCAL_BUCKETS) {
    for (const [k, v] of localAttempts.entries()) {
      if (v.resetAt <= now) localAttempts.delete(k);
    }
    if (localAttempts.size >= MAX_LOCAL_BUCKETS) {
      const oldestKey = localAttempts.keys().next().value;
      if (oldestKey) localAttempts.delete(oldestKey);
    }
  }

  const current = localAttempts.get(key);
  if (!current || current.resetAt <= now) {
    localAttempts.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  current.count += 1;
  return current.count <= maxAttempts;
}

async function consumeLoginRateLimit(
  rateKey: string,
  maxAttempts: number,
  windowMinutes: number
): Promise<boolean> {
  if (isMysqlConfigured()) {
    return consumeMysqlRateLimit({
      scope: "auth_login",
      rateKey,
      maxAttempts,
      windowMinutes,
      failClosed: false,
    });
  }
  return consumeLocalLoginRateLimit(rateKey, maxAttempts, windowMinutes * 60_000);
}

function attachDevSignedSessionCookie(
  response: NextResponse,
  sessionData: SessionData,
  rememberMe: boolean
) {
  const maxAge = rememberMe ? 60 * 60 * 24 * 30 : 60 * 60 * 24;
  const token = serializeSession(sessionData, maxAge);
  const isProd = process.env.NODE_ENV === "production";
  response.cookies.set(AUTH_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProd,
    path: "/",
    maxAge,
  });
  response.cookies.set("waikora-remember", rememberMe ? "1" : "0", {
    httpOnly: false,
    sameSite: "lax",
    secure: isProd,
    path: "/",
    maxAge,
  });
}

export async function POST(request: NextRequest) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const clientIp = extractTrustedClientIp(request);
  const ipAllowed = await consumeLoginRateLimit(
    `login:ip:${hashRateLimitKey(clientIp)}`,
    15,
    1
  );
  if (!ipAllowed) {
    return NextResponse.json(
      { error: "Too many login attempts. Please wait a minute and try again." },
      { status: 429, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }

  const parsed = await readJsonBodyWithLimit<{
    username?: unknown;
    email?: unknown;
    password?: unknown;
    rememberMe?: unknown;
  }>(request, 4096);
  if (!parsed.ok) {
    return NextResponse.json(
      { error: parsed.error },
      { status: parsed.status, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }
  const body = parsed.data;

  const rawIdentifier =
    typeof body.username === "string" && body.username.trim()
      ? body.username.trim()
      : typeof body.email === "string" && body.email.trim()
        ? body.email.trim()
        : "";

  const password = typeof body.password === "string" ? body.password : "";
  const rememberMe = body.rememberMe !== false;

  if (!rawIdentifier || !password || rawIdentifier.length > 160 || password.length > 256) {
    return NextResponse.json(
      { error: "Please enter both username or email and password." },
      { status: 400, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }

  // Secondary per-account lockout to slow distributed credential stuffing
  const accountAllowed = await consumeLoginRateLimit(
    `login:acct:${hashRateLimitKey(rawIdentifier.toLowerCase())}`,
    20,
    5
  );
  if (!accountAllowed) {
    return NextResponse.json(
      { error: "Too many failed sign-in attempts for this account. Please try again in a few minutes." },
      { status: 429, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }

  // 0. MySQL Application-Managed Authentication (authoritative when DATABASE_URL is configured)
  if (isMysqlConfigured()) {
    const authRes = await authenticateWithMysql({
      identifier: rawIdentifier,
      password,
      rememberMe,
    });

    if (!authRes.ok) {
      return NextResponse.json(
        { error: authRes.error },
        { status: authRes.statusCode, headers: { "Cache-Control": "private, no-store, max-age=0" } }
      );
    }

    const isProd = process.env.NODE_ENV === "production";
    const response = NextResponse.json(
      { ok: true, role: authRes.role, accountStatus: authRes.accountStatus },
      { headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
    response.cookies.set(APP_SESSION_COOKIE, authRes.token, {
      httpOnly: true,
      sameSite: "lax",
      secure: isProd,
      path: "/",
      maxAge: authRes.maxAgeSeconds,
    });
    response.cookies.set("waikora-remember", rememberMe ? "1" : "0", {
      httpOnly: false,
      sameSite: "lax",
      secure: isProd,
      path: "/",
      maxAge: authRes.maxAgeSeconds,
    });
    response.cookies.set(AUTH_SESSION_COOKIE, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: isProd,
      path: "/",
      maxAge: 0,
    });
    return response;
  }

  // 1. Local / Dev Accounts (strictly disabled in production when MySQL is configured)
  if (isDevAuthEnabled()) {
    const localCreated = verifyLocalAdminCreatedAccount(rawIdentifier, password);
    if (localCreated) {
      const { credential, business } = localCreated;
      if (business.account_lifecycle_status === "archived") {
        return NextResponse.json(
          { error: "This business account is archived and unavailable." },
          { status: 403, headers: { "Cache-Control": "private, no-store, max-age=0" } }
        );
      }
      const response = NextResponse.json(
        {
          ok: true,
          role: "business_admin",
          accountStatus: business.account_status,
        },
        { headers: { "Cache-Control": "private, no-store, max-age=0" } }
      );
      attachDevSignedSessionCookie(
        response,
        {
          userId: business.business_admin.user_id || `local-${credential.username}`,
          username: credential.username,
          email: sanitizePublicEmail(credential.email),
          fullName: credential.fullName,
          role: "business_admin",
          businessId: business.id,
          accountStatus: business.account_status,
          subscriptionEndDate: business.subscription_end_date,
        },
        rememberMe
      );
      return response;
    }

    const demo = findDemoAccount(rawIdentifier);
    if (demo && verifyDemoAccountPassword(demo, password)) {
      if (demo.business?.account_lifecycle_status === "archived") {
        return NextResponse.json(
          { error: "This business account is archived and unavailable." },
          { status: 403, headers: { "Cache-Control": "private, no-store, max-age=0" } }
        );
      }
      const response = NextResponse.json(
        {
          ok: true,
          role: demo.role,
          accountStatus: demo.accountStatus,
        },
        { headers: { "Cache-Control": "private, no-store, max-age=0" } }
      );
      attachDevSignedSessionCookie(
        response,
        {
          userId: `demo-${demo.username}`,
          username: demo.username,
          email: demo.email,
          fullName: demo.fullName,
          role: demo.role,
          businessId: demo.businessId,
          accountStatus: demo.accountStatus,
          subscriptionEndDate: demo.business?.subscription_end_date,
        },
        rememberMe
      );
      return response;
    }
  }

  return NextResponse.json(
    { error: "Invalid username or password. Please check your credentials and try again." },
    { status: 401, headers: { "Cache-Control": "private, no-store, max-age=0" } }
  );
}
