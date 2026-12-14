import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import { isMysqlConfigured } from "@/lib/db";
import { mysqlRegenerateAttendanceQrToken } from "@/lib/mysql-attendance-server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { updateLocalBusinessAttendanceFeatures } from "@/lib/business-features-server";
import { allowLocalFallback, noStoreJson, verifySameOriginRequest } from "@/lib/security";

export async function POST(request: NextRequest) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;
  const businessId = auth.context?.businessId;
  if (!businessId) return noStoreJson({ error: "Business context is missing." }, { status: 403 });

  if (isMysqlConfigured()) {
    const regenerated = await mysqlRegenerateAttendanceQrToken(
      businessId,
      auth.context?.fullName || auth.context?.email || "Business Admin"
    );
    if (!regenerated.ok) {
      return noStoreJson({ error: regenerated.error }, { status: 500 });
    }
    return noStoreJson({ attendance_qr_token: regenerated.attendance_qr_token });
  }

  const nextToken = `qr_${crypto.randomBytes(16).toString("hex")}`;
  const admin = createSupabaseAdminClient();
  if (admin) {
    const { data, error } = await admin
      .from("businesses")
      .update({ attendance_qr_token: nextToken })
      .eq("id", businessId)
      .select("attendance_qr_token")
      .maybeSingle();
    if (error || !data) return noStoreJson({ error: "Could not regenerate the attendance QR." }, { status: 500 });
    await admin.from("activity_logs").insert({
      business_id: businessId,
      user_name: auth.context?.fullName || auth.context?.email || "Business Admin",
      entity_type: "business",
      entity_id: businessId,
      action: "Regenerated attendance QR",
      description: "Business Admin regenerated the attendance QR; the previous link was invalidated.",
    });
    return noStoreJson({ attendance_qr_token: data.attendance_qr_token });
  }

  if (!allowLocalFallback()) {
    return noStoreJson({ error: "Attendance QR service is unavailable." }, { status: 503 });
  }

  const updated = updateLocalBusinessAttendanceFeatures(businessId, { regenerateQrToken: true });
  return noStoreJson({ attendance_qr_token: updated.attendanceQrToken });
}
