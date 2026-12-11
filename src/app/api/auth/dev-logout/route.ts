import { NextResponse, type NextRequest } from "next/server";
import { AUTH_SESSION_COOKIE, DEV_AUTH_COOKIE, isDevAuthEnabled } from "@/lib/dev-auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { noStoreJson, verifySameOriginRequest } from "@/lib/security";

export async function POST(request: NextRequest) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  if (!isDevAuthEnabled()) {
    return noStoreJson(
      { error: "Development logout is disabled in production." },
      { status: 404 }
    );
  }

  const supabase = await createServerSupabaseClient();
  if (supabase) {
    try {
      await supabase.auth.signOut();
    } catch {
      // Ignore
    }
  }

  const isProd = process.env.NODE_ENV === "production";
  const response = NextResponse.json(
    { ok: true },
    { headers: { "Cache-Control": "private, no-store, max-age=0" } }
  );
  response.cookies.set(AUTH_SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: isProd,
    path: "/",
    maxAge: 0,
  });
  response.cookies.set(DEV_AUTH_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: isProd,
    path: "/",
    maxAge: 0,
  });
  response.cookies.set("waikora-remember", "", {
    sameSite: "lax",
    secure: isProd,
    path: "/",
    maxAge: 0,
  });
  return response;
}
