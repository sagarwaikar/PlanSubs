import { NextResponse, type NextRequest } from "next/server";
import {
  AUTH_SESSION_COOKIE,
  deserializeSession,
  DEMO_BUSINESSES,
  isDevAuthEnabled,
} from "@/lib/dev-auth";
import { isMysqlConfigured } from "@/lib/db";
import { APP_SESSION_COOKIE, getMysqlAuthContext } from "@/lib/mysql-auth-server";

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const loginUrl = new URL("/login", request.url);

  // 0. Application-Managed MySQL Session verification (authoritative when DATABASE_URL is configured)
  if (isMysqlConfigured()) {
    const rawSessionToken = request.cookies.get(APP_SESSION_COOKIE)?.value;
    if (rawSessionToken) {
      try {
        const ctx = await getMysqlAuthContext({
          includeCapacity: false,
          rawTokenOverride: rawSessionToken,
        });
        if (ctx) {
          const isAdminPath = pathname.startsWith("/super-admin");
          if (ctx.role === "super_admin") {
            if (!isAdminPath) {
              return NextResponse.redirect(new URL("/super-admin", request.url));
            }
            return NextResponse.next();
          }

          if (ctx.role === "business_admin") {
            if (isAdminPath) {
              return NextResponse.redirect(new URL("/business", request.url));
            }
            if (!ctx.businessId) {
              return NextResponse.redirect(new URL("/login?error=account_unavailable", request.url));
            }

            const today = new Date().toISOString().slice(0, 10);
            const expired = Boolean(ctx.subscriptionEndDate && ctx.subscriptionEndDate < today);
            const notStarted = Boolean(ctx.subscriptionStartDate && ctx.subscriptionStartDate > today);
            const archived = ctx.accountLifecycleStatus === "archived";
            const suspended = ctx.accountStatus === "suspended";
            const blocked =
              archived ||
              suspended ||
              ctx.subscriptionStatus === "expired" ||
              expired ||
              notStarted;

            if (blocked && pathname !== "/account-status") {
              const reason = archived
                ? "archived"
                : suspended
                  ? "suspended"
                  : notStarted
                    ? "not_started"
                    : "expired";
              return NextResponse.redirect(
                new URL(`/account-status?reason=${reason}`, request.url)
              );
            }
            return NextResponse.next();
          }
        }
      } catch {
        // Fall through to login redirect on DB error (fail closed)
      }
    }

    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  // 1. Local/Dev HMAC-signed session cookie fallback (strictly disabled in production when MySQL is configured)
  if (isDevAuthEnabled()) {
    const sessionToken = request.cookies.get(AUTH_SESSION_COOKIE)?.value;
    if (sessionToken) {
      const session = deserializeSession(sessionToken);
      if (session) {
        if (session.role === "super_admin") {
          if (!pathname.startsWith("/super-admin")) {
            return NextResponse.redirect(new URL("/super-admin", request.url));
          }
          return NextResponse.next();
        }

        if (session.role === "business_admin") {
          if (pathname.startsWith("/super-admin")) {
            return NextResponse.redirect(new URL("/business", request.url));
          }

          const biz = session.businessId ? DEMO_BUSINESSES[session.businessId] : undefined;
          const isSuspended = session.accountStatus === "suspended" || biz?.status === "suspended";
          const isExpired =
            session.subscriptionEndDate &&
            session.subscriptionEndDate < new Date().toISOString().slice(0, 10);

          if (isSuspended || isExpired) {
            if (pathname !== "/account-status") {
              const reason = isSuspended ? "suspended" : "expired";
              return NextResponse.redirect(
                new URL(`/account-status?reason=${reason}`, request.url)
              );
            }
          }
          return NextResponse.next();
        }
      }
    }
  }

  // 3. Unauthenticated: redirect to login with original destination
  loginUrl.searchParams.set("next", pathname);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/business/:path*", "/super-admin/:path*", "/account-status"],
};
