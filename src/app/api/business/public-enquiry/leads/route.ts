import { requireApiRole } from "@/lib/supabase/auth";
import { noStoreJson } from "@/lib/security";
import { listBusinessPublicEnquiryLeads } from "@/lib/public-enquiry-server";

export async function GET() {
  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;
  const ctx = auth.context!;
  if (!ctx.businessId) {
    return noStoreJson({ error: "Business scope is required." }, { status: 403 });
  }
  if (ctx.business?.leads_management_enabled === false) {
    return noStoreJson({ error: "Leads Management is disabled for this business." }, { status: 403 });
  }

  const leads = await listBusinessPublicEnquiryLeads(ctx.businessId);
  return noStoreJson({ leads });
}
