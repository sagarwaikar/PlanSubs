import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  AUTH_SESSION_COOKIE,
  deserializeSession,
  DEMO_BUSINESSES,
  isDevAuthEnabled,
} from "@/lib/dev-auth";

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const loginUrl = new URL("/login", request.url);

  // 1. Always verify real Supabase SSR session FIRST when configured (live suspension/expiry checks)
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (url && anonKey) {
    let response = NextResponse.next({ request });
    const supabase = createServerClient(url, anonKey, {
      cookieOptions: {
        maxAge:
          request.cookies.get("waikora-remember")?.value === "1"
            ? 30 * 24 * 60 * 60
            : undefined,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
      },
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    });

    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        const { data: profile } = await supabase
          .from("profiles")
          .select("role,business_id")
          .eq("id", user.id)
          .maybeSingle();

        const isAdminPath = pathname.startsWith("/super-admin");
        if (profile?.role === "super_admin") {
          if (!isAdminPath) {
            return NextResponse.redirect(new URL("/super-admin", request.url));
          }
          return response;
        }

        if (profile?.role === "business_admin") {
          if (isAdminPath) {
            return NextResponse.redirect(new URL("/business", request.url));
          }

          if (!profile.business_id) {
            return NextResponse.redirect(new URL("/login?error=account_unavailable", request.url));
          }

          const { data: business } = await supabase
            .from("businesses")
            .select(
              "account_status,subscription_status,subscription_start_date,subscription_end_date"
            )
            .eq("id", profile.business_id)
            .maybeSingle();

          const today = new Date().toISOString().slice(0, 10);
          const expired =
            business?.subscription_end_date && business.subscription_end_date < today;
          const notStarted =
            business?.subscription_start_date && business.subscription_start_date > today;
          const blocked =
            !business ||
            business.account_status === "suspended" ||
            business.subscription_status === "expired" ||
            expired ||
            notStarted;

          if (blocked && pathname !== "/account-status") {
            const reason =
              business?.account_status === "suspended"
                ? "suspended"
                : notStarted
                  ? "not_started"
                  : "expired";
            return NextResponse.redirect(
              new URL(`/account-status?reason=${reason}`, request.url)
            );
          }
          return response;
        }
      }
    } catch {
      // Supabase error, fall through to dev check (only outside production) or redirect
    }
  }

  // 2. Local/Dev HMAC-signed session cookie fallback (strictly disabled in production with Supabase)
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
