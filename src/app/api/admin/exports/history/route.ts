import { requireApiRole } from "@/lib/supabase/auth";
import { listExportLogs } from "@/lib/export-server";
import { noStoreJson } from "@/lib/security";

export async function GET() {
  const auth = await requireApiRole("super_admin");
  if (auth.response) return auth.response;

  const logs = await listExportLogs({ scope: "platform", limit: 50 });
  return noStoreJson({ logs });
}
