import { requireApiRole } from "@/lib/supabase/auth";
import { noStoreJson } from "@/lib/security";
import { listExportLogs } from "@/lib/export-server";

export async function GET() {
  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;
  const businessId = auth.context?.businessId;
  if (!businessId) {
    return noStoreJson({ error: "Business workspace not found." }, { status: 403 });
  }

  const logs = await listExportLogs({ scope: "business", businessId, limit: 50 });
  return noStoreJson({ logs });
}
