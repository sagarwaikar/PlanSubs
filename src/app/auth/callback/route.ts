import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { validateSafeRedirectPath } from "@/lib/security";

export async function GET(request: NextRequest) {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return NextResponse.redirect(new URL("/login?error=setup_required", request.url));

  const code = request.nextUrl.searchParams.get("code");
  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  const type = request.nextUrl.searchParams.get("type");
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) return NextResponse.redirect(new URL("/login?error=link_expired", request.url));
  } else if (tokenHash && (type === "invite" || type === "recovery" || type === "email")) {
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    if (error) return NextResponse.redirect(new URL("/login?error=link_expired", request.url));
  } else {
    return NextResponse.redirect(new URL("/login?error=link_expired", request.url));
  }

  const next = request.nextUrl.searchParams.get("next");
  const safeNext = validateSafeRedirectPath(next, request.url, "/reset-password");
  return NextResponse.redirect(new URL(safeNext, request.url));
}
