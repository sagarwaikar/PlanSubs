import { NextResponse, type NextRequest } from "next/server";
import { AUTH_SESSION_COOKIE, DEV_AUTH_COOKIE } from "@/lib/dev-auth";
import { isMysqlConfigured } from "@/lib/db";
import { APP_SESSION_COOKIE, revokeMysqlSessionByToken } from "@/lib/mysql-auth-server";
import { verifySameOriginRequest } from "@/lib/security";

export async function POST(request: NextRequest) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  if (isMysqlConfigured()) {
    await revokeMysqlSessionByToken(request.cookies.get(APP_SESSION_COOKIE)?.value);
  }

  const isProd = process.env.NODE_ENV === "production";
  const response = NextResponse.json(
    { ok: true },
    { headers: { "Cache-Control": "private, no-store, max-age=0" } }
  );
  response.cookies.set(APP_SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: isProd,
    path: "/",
    maxAge: 0,
  });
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
