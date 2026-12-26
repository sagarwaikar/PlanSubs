import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import { isMysqlConfigured } from "@/lib/db";
import { mysqlUpdateBusinessMember } from "@/lib/mysql-business-server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { validateDateOfBirth } from "@/lib/member-validation";
import { DEFAULT_BUSINESS_TIMEZONE } from "@/lib/attendance-utils";
import {
  isStrictCalendarDate,
  logAndBuildSafeError,
  noStoreJson,
  readJsonBodyWithLimit,
  validateSafeImageUrl,
  verifySameOriginRequest,
} from "@/lib/security";

const ALLOWED_BLOOD_GROUPS = new Set(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]);

/**
 * Server-side member update validation & persistence endpoint.
 * Enforces business_admin authentication, strict business_id isolation,
 * allowlist photo validation, and rejects future Date of Birth values.
 */
export async function PATCH(
  request: NextRequest,
  context: RouteContext<"/api/business/members/[id]">
) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;
  const businessId = auth.context?.businessId;
  if (!businessId) {
    return noStoreJson({ error: "Business workspace not found." }, { status: 403 });
  }

  const { id } = await context.params;
  if (!id || !id.trim() || id.trim().length > 64) {
    return noStoreJson({ error: "Valid Member ID is required." }, { status: 400 });
  }

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 2_000_000);
  if (!parsed.ok) {
    return noStoreJson({ error: parsed.error }, { status: parsed.status });
  }
  const body = parsed.data;

  const hasDobField = "date_of_birth" in body || "dateOfBirth" in body;
  const rawDob =
    typeof body.date_of_birth === "string"
      ? body.date_of_birth
      : typeof body.dateOfBirth === "string"
        ? body.dateOfBirth
        : "";

  const timezone =
    auth.context?.business?.timezone ||
    (typeof body.timezone === "string" && body.timezone.trim()
      ? body.timezone.trim()
      : DEFAULT_BUSINESS_TIMEZONE);

  if (hasDobField) {
    const dobCheck = validateDateOfBirth(rawDob, { timezone });
    if (!dobCheck.ok) {
      return noStoreJson({ error: dobCheck.error, field: "date_of_birth" }, { status: 400 });
    }
  }

  const hasPhotoField = "photo_url" in body;
  let sanitizedPhoto: string | null = null;
  if (hasPhotoField) {
    if (body.photo_url !== null && typeof body.photo_url !== "string") {
      return noStoreJson({ error: "Invalid photo URL format.", field: "photo_url" }, { status: 400 });
    }
    const photoCheck = validateSafeImageUrl(body.photo_url as string | null);
    if (!photoCheck.ok) {
      return noStoreJson({ error: photoCheck.error, field: "photo_url" }, { status: 400 });
    }
    sanitizedPhoto = photoCheck.value;
  }

  if (isMysqlConfigured()) {
    const result = await mysqlUpdateBusinessMember({
      businessId,
      memberId: id.trim(),
      actorName: auth.context?.fullName || auth.context?.email || "Business Admin",
      body,
      hasDobField,
      rawDob,
      hasPhotoField,
      sanitizedPhoto,
    });
    if (!result.ok) {
      return noStoreJson({ error: result.error }, { status: result.statusCode });
    }
    return noStoreJson({ ok: true, mode: "database", member: result.member });
  }

  const admin = createSupabaseAdminClient();
  if (admin) {
    const { data: existing } = await admin
      .from("members")
      .select("id")
      .eq("id", id.trim())
      .eq("business_id", businessId)
      .maybeSingle();

    if (!existing) {
      return noStoreJson({ error: "Member not found or access denied." }, { status: 404 });
    }

    const updates: Record<string, unknown> = {};
    if (typeof body.full_name === "string" && body.full_name.trim()) {
      updates.full_name = body.full_name.trim().slice(0, 120);
    }
    if (typeof body.phone === "string" && body.phone.trim()) {
      updates.phone = body.phone.trim().slice(0, 25);
    }
    if (typeof body.email === "string") {
      const email = body.email.trim();
      if (email && (email.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
        return noStoreJson({ error: "Please enter a valid email address." }, { status: 400 });
      }
      updates.email = email || null;
    }
    if (hasPhotoField) {
      updates.photo_url = sanitizedPhoto;
    }
    if (hasDobField) {
      updates.date_of_birth = rawDob.trim() || null;
    }
    if (typeof body.blood_group === "string") {
      const bg = body.blood_group.trim();
      updates.blood_group = bg && ALLOWED_BLOOD_GROUPS.has(bg) ? bg : null;
    }
    if (body.gender === "male" || body.gender === "female" || body.gender === "other") {
      updates.gender = body.gender;
    } else if (body.gender === "") {
      updates.gender = null;
    }
    if (typeof body.address === "string") updates.address = body.address.trim().slice(0, 300) || null;
    if (typeof body.city === "string") updates.city = body.city.trim().slice(0, 100) || null;
    if (typeof body.emergency_contact_name === "string") {
      updates.emergency_contact_name = body.emergency_contact_name.trim().slice(0, 120) || null;
    }
    if (typeof body.emergency_contact_phone === "string") {
      updates.emergency_contact_phone = body.emergency_contact_phone.trim().slice(0, 25) || null;
    }
    if (typeof body.join_date === "string" && isStrictCalendarDate(body.join_date.trim())) {
      updates.join_date = body.join_date.trim();
    }
    if (typeof body.notes === "string") updates.notes = body.notes.trim().slice(0, 2000) || null;

    if (Object.keys(updates).length === 0) {
      return noStoreJson({ error: "No valid member updates were supplied." }, { status: 400 });
    }

    const { data: updated, error } = await admin
      .from("members")
      .update(updates)
      .eq("id", id.trim())
      .eq("business_id", businessId)
      .select("*")
      .single();

    if (error) {
      const safe = logAndBuildSafeError(
        "api/business/members/[id]:PATCH",
        error,
        "Could not update member profile."
      );
      return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 400 });
    }
    const changedFields = Object.keys(updates).map((field) => field.replace(/_/g, " "));
    if (changedFields.length > 0) {
      const { error: logError } = await admin.from("activity_logs").insert({
        business_id: businessId,
        user_name: auth.context?.fullName || auth.context?.email || "Business Admin",
        entity_type: "member",
        entity_id: id.trim(),
        action: "Profile Updated",
        description: `Updated ${String(updated.full_name)}'s details (${changedFields.join(", ")})`,
      });
      if (logError) console.error("Member profile activity log could not be saved", logError);
    }
    return noStoreJson({ ok: true, mode: "database", member: updated });
  }

  return noStoreJson({
    ok: true,
    mode: "local",
    validated: {
      id: id.trim(),
      business_id: businessId,
      date_of_birth: hasDobField ? rawDob.trim() || null : undefined,
    },
  });
}
