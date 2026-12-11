import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { requireApiRole } from "@/lib/supabase/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { logAndBuildSafeError, noStoreJson, verifySameOriginRequest } from "@/lib/security";

const BUCKET = "member-photos";
const MAX_PHOTO_BYTES = 1024 * 1024;
const MIME_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

function isImageSignature(type: string, bytes: Uint8Array) {
  if (type === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (type === "image/png") {
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
  if (type === "image/webp") {
    return (
      String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
      String.fromCharCode(...bytes.slice(8, 12)) === "WEBP"
    );
  }
  return false;
}

async function getAuthorizedMember(memberId: string) {
  const auth = await requireApiRole("business_admin");
  if (auth.response) return { response: auth.response } as const;
  const businessId = auth.context?.businessId;
  if (!businessId) {
    return { response: noStoreJson({ error: "Business workspace not found." }, { status: 403 }) } as const;
  }
  const admin = createSupabaseAdminClient();
  if (!admin) return { response: noStoreJson({ error: "Managed photo storage is unavailable in local mode." }, { status: 501 }) } as const;
  const { data: member, error } = await admin
    .from("members")
    .select("id,photo_url,photo_storage_path")
    .eq("id", memberId)
    .eq("business_id", businessId)
    .maybeSingle();
  if (error) {
    const safe = logAndBuildSafeError("api/business/members/photo:load", error, "Could not load member photo.");
    return { response: noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 500 }) } as const;
  }
  if (!member) return { response: noStoreJson({ error: "Member not found or access denied." }, { status: 404 }) } as const;
  return { auth: auth.context, admin, businessId, member } as const;
}

export async function GET(
  _request: NextRequest,
  context: RouteContext<"/api/business/members/[id]/photo">
) {
  const { id } = await context.params;
  const authorized = await getAuthorizedMember(id);
  if ("response" in authorized) return authorized.response;
  const path = authorized.member.photo_storage_path;
  if (!path || !path.startsWith(`${authorized.businessId}/${id}/`)) {
    return noStoreJson({ error: "No managed photo is available." }, { status: 404 });
  }
  const { data, error } = await authorized.admin.storage.from(BUCKET).createSignedUrl(path, 300);
  if (error || !data?.signedUrl) {
    const safe = logAndBuildSafeError("api/business/members/photo:sign", error, "Could not load member photo.");
    return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 500 });
  }
  return NextResponse.redirect(data.signedUrl, {
    status: 302,
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function POST(
  request: NextRequest,
  context: RouteContext<"/api/business/members/[id]/photo">
) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;
  const { id } = await context.params;
  const authorized = await getAuthorizedMember(id);
  if ("response" in authorized) return authorized.response;

  const declaredLength = Number(request.headers.get("content-length") || "0");
  if (Number.isFinite(declaredLength) && declaredLength > MAX_PHOTO_BYTES + 16_384) {
    return noStoreJson({ error: "Choose an image smaller than 1 MB." }, { status: 413 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return noStoreJson({ error: "Could not read the selected image." }, { status: 400 });
  }
  const file = formData.get("photo");
  if (!(file instanceof File)) return noStoreJson({ error: "Choose an image file." }, { status: 400 });
  const extension = MIME_EXTENSIONS[file.type.toLowerCase()];
  if (!extension) {
    return noStoreJson({ error: "Please choose a JPG, PNG, or WebP image." }, { status: 400 });
  }
  if (file.size === 0 || file.size > MAX_PHOTO_BYTES) {
    return noStoreJson({ error: "Choose an image smaller than 1 MB." }, { status: 400 });
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isImageSignature(file.type.toLowerCase(), bytes)) {
    return noStoreJson({ error: "The selected file is not a valid image." }, { status: 400 });
  }

  const path = `${authorized.businessId}/${id}/${crypto.randomUUID()}.${extension}`;
  const { error: uploadError } = await authorized.admin.storage.from(BUCKET).upload(path, bytes, {
    contentType: file.type,
    upsert: false,
    cacheControl: "300",
  });
  if (uploadError) {
    const safe = logAndBuildSafeError("api/business/members/photo:upload", uploadError, "Could not upload member photo.");
    return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 400 });
  }

  const { error: updateError } = await authorized.admin
    .from("members")
    .update({ photo_storage_path: path })
    .eq("id", id)
    .eq("business_id", authorized.businessId);
  if (updateError) {
    const { error: cleanupError } = await authorized.admin.storage.from(BUCKET).remove([path]);
    if (cleanupError) console.error("New member photo cleanup failed after profile update error", cleanupError);
    const safe = logAndBuildSafeError("api/business/members/photo:attach", updateError, "Could not save member photo.");
    return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 400 });
  }

  const previousPath = authorized.member.photo_storage_path;
  if (previousPath && previousPath.startsWith(`${authorized.businessId}/${id}/`)) {
    const { error: cleanupError } = await authorized.admin.storage.from(BUCKET).remove([previousPath]);
    if (cleanupError) console.error("Replaced member photo cleanup failed", cleanupError);
  }
  return noStoreJson({ ok: true, mode: "database" });
}

export async function DELETE(
  request: NextRequest,
  context: RouteContext<"/api/business/members/[id]/photo">
) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;
  const { id } = await context.params;
  const authorized = await getAuthorizedMember(id);
  if ("response" in authorized) return authorized.response;

  const path = authorized.member.photo_storage_path;
  const { error: updateError } = await authorized.admin
    .from("members")
    .update({ photo_storage_path: null, photo_url: null })
    .eq("id", id)
    .eq("business_id", authorized.businessId);
  if (updateError) {
    const safe = logAndBuildSafeError("api/business/members/photo:remove", updateError, "Could not remove member photo.");
    return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 400 });
  }
  if (path && path.startsWith(`${authorized.businessId}/${id}/`)) {
    const { error: cleanupError } = await authorized.admin.storage.from(BUCKET).remove([path]);
    if (cleanupError) console.error("Removed member photo object could not be cleaned up", cleanupError);
  }
  return noStoreJson({ ok: true, mode: "database" });
}
