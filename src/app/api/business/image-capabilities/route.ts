import { requireApiRole } from "@/lib/supabase/auth";
import { noStoreJson } from "@/lib/security";
import { detectServerImageCapabilities } from "@/lib/image-capabilities-server";
import { IMAGE_PRESETS } from "@/lib/image-optimizer-server";

export async function GET() {
  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;

  const capabilities = await detectServerImageCapabilities();
  return noStoreJson({
    capabilities,
    presets: IMAGE_PRESETS,
  });
}
