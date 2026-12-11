import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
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
  escapeIlikePattern,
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
  const admin = createSupabaseAdminClient();
  if (admin) {
    try {
      const { data, error } = await admin.rpc("consume_auth_rate_limit", {
        p_rate_key: rateKey,
        p_max_attempts: maxAttempts,
        p_window_minutes: windowMinutes,
      });
      if (!error && typeof data === "boolean") {
        return data;
      }
    } catch {
      // Fall through to bounded local bucket if RPC migration is not yet applied
    }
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

  // 1. Supabase Authentication (authoritative in production)
  if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    const admin = createSupabaseAdminClient();
    const supabase = await createServerSupabaseClient();

    if (supabase) {
      let emailToAuth = rawIdentifier;

      if (admin && !rawIdentifier.includes("@")) {
        const escaped = escapeIlikePattern(rawIdentifier.toLowerCase());
        const { data: profile } = await admin
          .from("profiles")
          .select("id,email,username,role,business_id")
          .ilike("username", escaped)
          .maybeSingle();

        if (profile?.email) {
          emailToAuth = profile.email;
        }
      }

      const { data, error } = await supabase.auth.signInWithPassword({
        email: emailToAuth,
        password,
      });

      if (!error && data.user) {
        // Require a verified profiles record (never silently default to business_admin/biz-1)
        const profileLookupClient = admin ?? supabase;
        const { data: profile } = await profileLookupClient
          .from("profiles")
          .select("role,business_id,full_name,username")
          .eq("id", data.user.id)
          .maybeSingle();

        if (
          !profile ||
          (profile.role !== "super_admin" && profile.role !== "business_admin") ||
          (profile.role === "business_admin" && !profile.business_id)
        ) {
          await supabase.auth.signOut().catch(() => undefined);
          return NextResponse.json(
            { error: "This account is not linked to an active WAIKORA workspace." },
            { status: 403, headers: { "Cache-Control": "private, no-store, max-age=0" } }
          );
        }

        const role = profile.role as "super_admin" | "business_admin";
        let accountStatus: "active" | "suspended" = "active";

        if (role === "business_admin" && profile.business_id) {
          const { data: biz } = await profileLookupClient
            .from("businesses")
            .select("account_status,account_lifecycle_status,subscription_end_date")
            .eq("id", profile.business_id)
            .maybeSingle();
          if (biz?.account_lifecycle_status === "archived") {
            await supabase.auth.signOut().catch(() => undefined);
            return NextResponse.json(
              { error: "This business account is archived and unavailable." },
              { status: 403, headers: { "Cache-Control": "private, no-store, max-age=0" } }
            );
          }
          if (biz?.account_status === "suspended") {
            accountStatus = "suspended";
          }
        }

        const isProd = process.env.NODE_ENV === "production";
        const response = NextResponse.json(
          { ok: true, role, accountStatus },
          { headers: { "Cache-Control": "private, no-store, max-age=0" } }
        );
        // Set remember preference cookie for Supabase SSR session TTL
        response.cookies.set("waikora-remember", rememberMe ? "1" : "0", {
          httpOnly: false,
          sameSite: "lax",
          secure: isProd,
          path: "/",
          maxAge: rememberMe ? 60 * 60 * 24 * 30 : 60 * 60 * 24,
        });
        // Clear any leftover stateless dev cookie so revocable Supabase SSR session is authoritative
        response.cookies.set(AUTH_SESSION_COOKIE, "", {
          httpOnly: true,
          sameSite: "lax",
          secure: isProd,
          path: "/",
          maxAge: 0,
        });
        return response;
      }
    }
  }

  // 2. Local / Dev Accounts (strictly disabled in production when Supabase is configured)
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
