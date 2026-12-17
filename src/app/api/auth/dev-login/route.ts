import { NextResponse, type NextRequest } from "next/server";
import {
  AUTH_SESSION_COOKIE,
  isDevAdminCredentials,
  isDevAuthEnabled,
  serializeSession,
} from "@/lib/dev-auth";
import {
  extractTrustedClientIp,
  noStoreJson,
  readJsonBodyWithLimit,
  verifySameOriginRequest,
} from "@/lib/security";

const devLoginAttempts = new Map<string, { count: number; resetAt: number }>();

function checkDevRateLimit(ip: string): boolean {
  const now = Date.now();
  if (devLoginAttempts.size > 2000) {
    for (const [k, v] of devLoginAttempts.entries()) {
      if (v.resetAt <= now) devLoginAttempts.delete(k);
    }
  }
  const current = devLoginAttempts.get(ip);
  if (!current || current.resetAt <= now) {
    devLoginAttempts.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  current.count += 1;
  return current.count <= 10;
}

export async function POST(request: NextRequest) {
  if (!isDevAuthEnabled()) {
    return noStoreJson(
      { error: "Development login is disabled in production." },
      { status: 404 }
    );
  }

  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const ip = extractTrustedClientIp(request);
  if (!checkDevRateLimit(ip)) {
    return noStoreJson(
      { error: "Too many login attempts. Please wait a minute." },
      { status: 429 }
    );
  }

  const parsed = await readJsonBodyWithLimit<{ email?: unknown; password?: unknown }>(
    request,
    2048
  );
  if (!parsed.ok) {
    return noStoreJson({ error: parsed.error }, { status: parsed.status });
  }
  const body = parsed.data;

  if (
    typeof body.email !== "string" ||
    typeof body.password !== "string" ||
    !isDevAdminCredentials(body.email, body.password)
  ) {
    return noStoreJson({ error: "Email or password is incorrect." }, { status: 401 });
  }

  const maxAge = 60 * 60 * 24 * 7;
  const token = serializeSession(
    {
      userId: "demo-admin",
      username: "admin",
      email: "admin@memsubs.plansubs.com",
      fullName: "Platform Super Admin",
      role: "super_admin",
      accountStatus: "active",
    },
    maxAge
  );

  const response = NextResponse.json(
    { ok: true, role: "super_admin" },
    { headers: { "Cache-Control": "private, no-store, max-age=0" } }
  );
  response.cookies.set(AUTH_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge,
  });
  return response;
}
