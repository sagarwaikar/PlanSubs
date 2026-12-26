import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import { requireApiRole } from "@/lib/supabase/auth";
import { isMysqlConfigured } from "@/lib/db";
import {
  mysqlGetMemberPhotoRecord,
  mysqlSetMemberPhotoStoragePath,
} from "@/lib/mysql-business-server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { logAndBuildSafeError, noStoreJson, verifySameOriginRequest } from "@/lib/security";
import { MAX_IMAGE_INPUT_BYTES } from "@/lib/image-capabilities-server";
import { optimizeUploadedImage } from "@/lib/image-optimizer-server";

const BUCKET = "member-photos";
const EXT_MIMES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

function deriveThumbnailStoragePath(storagePath: string): string {
  const ext = path.extname(storagePath);
  const base = ext ? storagePath.slice(0, -ext.length) : storagePath;
  return `${base}_thumb.jpg`;
}

function resolveUploadRoot(): string {
  const configured = process.env.MEMSUBS_UPLOAD_DIR?.trim();
  const base = configured
    ? path.resolve(configured)
    : path.resolve(process.cwd(), ".memsubs-local-data", "member-photos");
  return base;
}

function resolveContainedPhotoPath(storagePath: string): string | null {
  if (!storagePath || storagePath.includes("..") || storagePath.startsWith("/")) {
    return null;
  }
  const root = resolveUploadRoot();
  const resolved = path.resolve(root, storagePath);
  if (!resolved.startsWith(`${root}${path.sep}`)) {
    return null;
  }
  return resolved;
}

async function unlinkQuietly(diskPath: string | null) {
  if (!diskPath) return;
  try {
    await fs.unlink(diskPath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") {
      console.error("Could not clean up old member photo file:", err);
    }
  }
}

async function getAuthorizedMember(memberId: string) {
  const auth = await requireApiRole("business_admin");
  if (auth.response) return { response: auth.response } as const;
  const businessId = auth.context?.businessId;
  if (!businessId) {
    return { response: noStoreJson({ error: "Business workspace not found." }, { status: 403 }) } as const;
  }

  if (isMysqlConfigured()) {
    const record = await mysqlGetMemberPhotoRecord(businessId, memberId);
    if (!record) {
      return { response: noStoreJson({ error: "Member not found or access denied." }, { status: 404 }) } as const;
    }
    return {
      backend: "mysql" as const,
      auth: auth.context,
      businessId,
      member: {
        id: record.id,
        photo_url: record.photoUrl,
        photo_storage_path: record.photoStoragePath,
      },
    } as const;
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
  return { backend: "supabase" as const, auth: auth.context, admin, businessId, member } as const;
}

export async function GET(
  request: NextRequest,
  context: RouteContext<"/api/business/members/[id]/photo">
) {
  const { id } = await context.params;
  const authorized = await getAuthorizedMember(id);
  if ("response" in authorized) return authorized.response;
  const storagePath = authorized.member.photo_storage_path;
  if (!storagePath || !storagePath.startsWith(`${authorized.businessId}/${id}/`)) {
    return noStoreJson({ error: "No managed photo is available." }, { status: 404 });
  }

  if (authorized.backend === "mysql") {
    const wantsThumb = request.nextUrl.searchParams.get("variant") === "thumb";
    const primaryDiskPath = resolveContainedPhotoPath(storagePath);
    if (!primaryDiskPath) {
      return noStoreJson({ error: "Invalid photo path." }, { status: 400 });
    }
    const thumbDiskPath = wantsThumb
      ? resolveContainedPhotoPath(deriveThumbnailStoragePath(storagePath))
      : null;

    let fileBytes: Buffer | null = null;
    let servedPath = primaryDiskPath;
    if (thumbDiskPath) {
      try {
        fileBytes = await fs.readFile(/*turbopackIgnore: true*/ thumbDiskPath);
        servedPath = thumbDiskPath;
      } catch {
        fileBytes = null;
      }
    }
    if (!fileBytes) {
      try {
        fileBytes = await fs.readFile(/*turbopackIgnore: true*/ primaryDiskPath);
        servedPath = primaryDiskPath;
      } catch {
        return noStoreJson({ error: "Member photo file could not be read." }, { status: 404 });
      }
    }

    const ext = path.extname(servedPath).toLowerCase();
    const contentType = EXT_MIMES[ext] || "application/octet-stream";
    return new NextResponse(new Uint8Array(fileBytes), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(fileBytes.byteLength),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  const { data, error } = await authorized.admin.storage.from(BUCKET).createSignedUrl(storagePath, 300);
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
  if (Number.isFinite(declaredLength) && declaredLength > MAX_IMAGE_INPUT_BYTES + 32_768) {
    return noStoreJson({ error: "Choose an image smaller than 10 MB." }, { status: 413 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return noStoreJson({ error: "Could not read the selected image." }, { status: 400 });
  }
  const file = formData.get("photo");
  if (!(file instanceof File)) return noStoreJson({ error: "Choose an image file." }, { status: 400 });

  const rawBytes = new Uint8Array(await file.arrayBuffer());
  const optimized = await optimizeUploadedImage({
    bytes: rawBytes,
    mimeType: file.type,
    preset: "member_photo",
  });
  if (!optimized.ok) {
    return noStoreJson({ error: optimized.error }, { status: optimized.statusCode });
  }

  const storagePath = `${authorized.businessId}/${id}/${optimized.filename}`;
  const thumbStoragePath = optimized.thumbnailFilename
    ? `${authorized.businessId}/${id}/${optimized.thumbnailFilename}`
    : null;

  if (authorized.backend === "mysql") {
    const diskPath = resolveContainedPhotoPath(storagePath);
    const thumbDiskPath = thumbStoragePath ? resolveContainedPhotoPath(thumbStoragePath) : null;
    if (!diskPath) {
      return noStoreJson({ error: "Invalid destination path." }, { status: 500 });
    }
    try {
      await fs.mkdir(path.dirname(diskPath), { recursive: true });
      await fs.writeFile(diskPath, optimized.bytes);
      if (thumbDiskPath && optimized.thumbnailBytes) {
        await fs.writeFile(thumbDiskPath, optimized.thumbnailBytes);
      }
    } catch (err) {
      await unlinkQuietly(diskPath);
      await unlinkQuietly(thumbDiskPath);
      const safe = logAndBuildSafeError("api/business/members/photo:disk-write", err, "Could not save member photo.");
      return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 500 });
    }

    const updated = await mysqlSetMemberPhotoStoragePath(authorized.businessId, id, storagePath);
    if (!updated) {
      await unlinkQuietly(diskPath);
      await unlinkQuietly(thumbDiskPath);
      return noStoreJson({ error: "Could not save member photo." }, { status: 400 });
    }

    const previousPath = authorized.member.photo_storage_path;
    if (previousPath && previousPath.startsWith(`${authorized.businessId}/${id}/`)) {
      await unlinkQuietly(resolveContainedPhotoPath(previousPath));
      await unlinkQuietly(resolveContainedPhotoPath(deriveThumbnailStoragePath(previousPath)));
    }
    return noStoreJson({
      ok: true,
      mode: "database",
      engine: optimized.engineUsed,
      hasThumbnail: Boolean(thumbDiskPath && optimized.thumbnailBytes),
    });
  }

  const { error: uploadError } = await authorized.admin.storage.from(BUCKET).upload(storagePath, optimized.bytes, {
    contentType: optimized.mimeType,
    upsert: false,
    cacheControl: "300",
  });
  if (uploadError) {
    const safe = logAndBuildSafeError("api/business/members/photo:upload", uploadError, "Could not upload member photo.");
    return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 400 });
  }

  const { error: updateError } = await authorized.admin
    .from("members")
    .update({ photo_storage_path: storagePath })
    .eq("id", id)
    .eq("business_id", authorized.businessId);
  if (updateError) {
    const { error: cleanupError } = await authorized.admin.storage.from(BUCKET).remove([storagePath]);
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

  const storagePath = authorized.member.photo_storage_path;

  if (authorized.backend === "mysql") {
    const ok = await mysqlSetMemberPhotoStoragePath(authorized.businessId, id, null, true);
    if (!ok) {
      return noStoreJson({ error: "Could not remove member photo." }, { status: 400 });
    }
    if (storagePath && storagePath.startsWith(`${authorized.businessId}/${id}/`)) {
      await unlinkQuietly(resolveContainedPhotoPath(storagePath));
      await unlinkQuietly(resolveContainedPhotoPath(deriveThumbnailStoragePath(storagePath)));
    }
    return noStoreJson({ ok: true, mode: "database" });
  }

  const { error: updateError } = await authorized.admin
    .from("members")
    .update({ photo_storage_path: null, photo_url: null })
    .eq("id", id)
    .eq("business_id", authorized.businessId);
  if (updateError) {
    const safe = logAndBuildSafeError("api/business/members/photo:remove", updateError, "Could not remove member photo.");
    return noStoreJson({ error: safe.publicMessage, errorId: safe.errorId }, { status: 400 });
  }
  if (storagePath && storagePath.startsWith(`${authorized.businessId}/${id}/`)) {
    const { error: cleanupError } = await authorized.admin.storage.from(BUCKET).remove([storagePath]);
    if (cleanupError) console.error("Removed member photo object could not be cleaned up", cleanupError);
  }
  return noStoreJson({ ok: true, mode: "database" });
}
