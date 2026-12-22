import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import { noStoreJson } from "@/lib/security";
import { checkPublicUsernameAvailability } from "@/lib/public-website-server";

export async function GET(request: NextRequest) {
  const auth = await requireApiRole("super_admin");
  if (auth.response) return auth.response;

  const username = request.nextUrl.searchParams.get("username") || "";
  const excludeBusinessId = request.nextUrl.searchParams.get("excludeBusinessId") || undefined;

  const result = await checkPublicUsernameAvailability({
    username,
    excludeBusinessId,
  });

  return noStoreJson(result);
}
