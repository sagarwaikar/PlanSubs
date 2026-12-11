import { requireApiRole } from "@/lib/supabase/auth";
import { getAdminOverview } from "@/lib/admin-server";
import { noStoreJson } from "@/lib/security";

export async function GET() {
  const auth = await requireApiRole("super_admin");
  if (auth.response) return auth.response;

  const overview = await getAdminOverview();
  return noStoreJson(overview);
}
