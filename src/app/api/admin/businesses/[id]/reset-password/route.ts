import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import { resetAdminBusinessPassword } from "@/lib/admin-server";
import { noStoreJson, readJsonBodyWithLimit, verifySameOriginRequest } from "@/lib/security";

export async function POST(
  request: NextRequest,
  context: RouteContext<"/api/admin/businesses/[id]/reset-password">
) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const auth = await requireApiRole("super_admin");
  if (auth.response) return auth.response;

  const { id } = await context.params;
  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 8_192);
  if (!parsed.ok) {
    return noStoreJson({ error: parsed.error }, { status: parsed.status });
  }
  const body = parsed.data;

  const password =
    typeof body.password === "string"
      ? body.password
      : typeof body.newPassword === "string"
        ? body.newPassword
        : "";
  const passwordConfirm =
    typeof body.passwordConfirm === "string"
      ? body.passwordConfirm
      : typeof body.confirmPassword === "string"
        ? body.confirmPassword
        : "";

  if (password.length < 8) {
    return noStoreJson(
      { error: "New password must be at least 8 characters." },
      { status: 400 }
    );
  }
  if (passwordConfirm && password !== passwordConfirm) {
    return noStoreJson(
      { error: "Password and confirmation do not match." },
      { status: 400 }
    );
  }

  const result = await resetAdminBusinessPassword({
    businessId: id,
    password,
    actorName: auth.context?.fullName || auth.context?.email || "Platform Super Admin",
  });

  if (!result.ok) {
    return noStoreJson({ error: result.error }, { status: result.statusCode });
  }

  return noStoreJson({ ok: true, message: result.message });
}
