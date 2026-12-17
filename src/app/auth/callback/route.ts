import { NextRequest, NextResponse } from "next/server";
import { validateSafeRedirectPath } from "@/lib/security";

/**
 * Legacy OAuth/recovery callback redirect handler.
 * MemSubs uses application-managed MySQL authentication and token-based password reset
 * at `/reset-password?token=...`.
 */
export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token");
  if (token) {
    const resetUrl = new URL("/reset-password", request.url);
    resetUrl.searchParams.set("token", token);
    return NextResponse.redirect(resetUrl);
  }

  const next = request.nextUrl.searchParams.get("next");
  const safeNext = validateSafeRedirectPath(next, request.url, "/login");
  return NextResponse.redirect(new URL(safeNext, request.url));
}
