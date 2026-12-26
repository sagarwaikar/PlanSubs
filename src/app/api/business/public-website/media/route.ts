import fs from "node:fs";
import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import { noStoreJson, verifySameOriginRequest } from "@/lib/security";
import { optimizeUploadedImage } from "@/lib/image-optimizer-server";
import {
  buildPublicWebsiteMediaUrl,
  isValidWebsiteMediaFilename,
  MAX_WEBSITE_GALLERY_ITEMS,
} from "@/lib/public-website";
import {
  getBusinessPublicWebsiteSettings,
  getBusinessWebsiteMediaDir,
  getWebsiteMediaFilePath,
  updateBusinessPublicWebsiteSettings,
} from "@/lib/public-website-server";

export async function POST(request: NextRequest) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;
  const ctx = auth.context!;
  if (!ctx.businessId) {
    return noStoreJson({ error: "Business scope is required." }, { status: 403 });
  }
  if (ctx.business?.public_website_enabled !== true) {
    return noStoreJson(
      { error: "Public Website is disabled for this business by the platform administrator." },
      { status: 403 }
    );
  }

  const formData = await request.formData().catch(() => null);
  if (!formData) {
    return noStoreJson({ error: "Invalid multipart upload request." }, { status: 400 });
  }

  const kind = String(formData.get("kind") || "").trim();
  if (kind !== "cover" && kind !== "gallery") {
    return noStoreJson({ error: "Upload kind must be 'cover' or 'gallery'." }, { status: 400 });
  }

  const replaceId = String(formData.get("replaceId") || "").trim() || null;
  const caption = String(formData.get("caption") || "").trim().slice(0, 140);
  const file = formData.get("file");
  if (!(file instanceof File)) {
    return noStoreJson({ error: "Please select an image file to upload." }, { status: 400 });
  }

  const currentSettings = await getBusinessPublicWebsiteSettings({
    businessId: ctx.businessId,
    fallbackBusiness: ctx.business,
    origin: request.nextUrl.origin,
  });
  if (!currentSettings) {
    return noStoreJson({ error: "Public Website settings unavailable." }, { status: 404 });
  }

  const existingGallery = currentSettings.config.gallery || [];
  if (kind === "gallery" && !replaceId && existingGallery.length >= MAX_WEBSITE_GALLERY_ITEMS) {
    return noStoreJson(
      { error: `You can upload up to ${MAX_WEBSITE_GALLERY_ITEMS} gallery photos.` },
      { status: 400 }
    );
  }

  const rawBytes = new Uint8Array(await file.arrayBuffer());
  const optimized = await optimizeUploadedImage({
    bytes: rawBytes,
    mimeType: file.type || "image/jpeg",
    preset: kind === "cover" ? "website_cover" : "website_gallery",
  });
  if (!optimized.ok) {
    // Existing cover/gallery image is preserved untouched on validation/optimization failure
    return noStoreJson({ error: optimized.error }, { status: optimized.statusCode });
  }

  const dir = getBusinessWebsiteMediaDir(ctx.businessId);
  fs.mkdirSync(dir, { recursive: true });
  const filePath = getWebsiteMediaFilePath(ctx.businessId, optimized.filename);
  if (!filePath) {
    return noStoreJson({ error: "Could not resolve upload file path." }, { status: 500 });
  }

  fs.writeFileSync(filePath, optimized.bytes);

  let oldFilenameToDelete: string | null = null;
  const nextConfig = { ...currentSettings.config };

  if (kind === "cover") {
    oldFilenameToDelete = currentSettings.config.cover_image_filename || null;
    nextConfig.cover_image_filename = optimized.filename;
  } else {
    const nextGallery = [...existingGallery];
    if (replaceId) {
      const idx = nextGallery.findIndex((item) => item.id === replaceId);
      if (idx >= 0) {
        oldFilenameToDelete = nextGallery[idx].filename;
        nextGallery[idx] = {
          ...nextGallery[idx],
          filename: optimized.filename,
          caption: caption || nextGallery[idx].caption,
          uploaded_at: new Date().toISOString(),
        };
      } else {
        nextGallery.push({
          id: crypto.randomUUID(),
          filename: optimized.filename,
          caption: caption || undefined,
          uploaded_at: new Date().toISOString(),
        });
      }
    } else {
      nextGallery.push({
        id: crypto.randomUUID(),
        filename: optimized.filename,
        caption: caption || undefined,
        uploaded_at: new Date().toISOString(),
      });
    }
    nextConfig.gallery = nextGallery;
  }

  const saved = await updateBusinessPublicWebsiteSettings({
    businessId: ctx.businessId,
    fallbackBusiness: ctx.business,
    origin: request.nextUrl.origin,
    updates: { config: nextConfig },
  });

  if (!saved.ok) {
    // Roll back newly written file if DB save failed
    try {
      fs.unlinkSync(filePath);
    } catch {
      // Ignore cleanup failure
    }
    return noStoreJson({ error: saved.error }, { status: saved.statusCode });
  }

  // Safely unlink replaced file only AFTER DB commit succeeded
  if (oldFilenameToDelete && oldFilenameToDelete !== optimized.filename) {
    const oldPath = getWebsiteMediaFilePath(ctx.businessId, oldFilenameToDelete);
    if (oldPath && fs.existsSync(oldPath)) {
      try {
        fs.unlinkSync(oldPath);
      } catch {
        // Non-fatal cleanup error
      }
    }
  }

  return noStoreJson(
    {
      ok: true,
      filename: optimized.filename,
      url: buildPublicWebsiteMediaUrl(ctx.businessId, optimized.filename),
      settings: saved.settings,
    },
    { status: 201 }
  );
}

export async function DELETE(request: NextRequest) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;
  const ctx = auth.context!;
  if (!ctx.businessId) {
    return noStoreJson({ error: "Business scope is required." }, { status: 403 });
  }
  if (ctx.business?.public_website_enabled !== true) {
    return noStoreJson(
      { error: "Public Website is disabled for this business by the platform administrator." },
      { status: 403 }
    );
  }

  const kind = request.nextUrl.searchParams.get("kind") || "";
  const filename = request.nextUrl.searchParams.get("filename") || "";

  const currentSettings = await getBusinessPublicWebsiteSettings({
    businessId: ctx.businessId,
    fallbackBusiness: ctx.business,
    origin: request.nextUrl.origin,
  });
  if (!currentSettings) {
    return noStoreJson({ error: "Public Website settings unavailable." }, { status: 404 });
  }

  let targetFilename: string | null = null;
  const nextConfig = { ...currentSettings.config };

  if (kind === "cover") {
    targetFilename = currentSettings.config.cover_image_filename || null;
    nextConfig.cover_image_filename = null;
  } else if (kind === "gallery" && isValidWebsiteMediaFilename(filename)) {
    const existing = currentSettings.config.gallery || [];
    const found = existing.find((g) => g.filename === filename);
    if (!found) {
      return noStoreJson({ error: "Gallery image not found." }, { status: 404 });
    }
    targetFilename = found.filename;
    nextConfig.gallery = existing.filter((g) => g.filename !== filename);
  } else {
    return noStoreJson({ error: "Invalid delete parameters." }, { status: 400 });
  }

  const saved = await updateBusinessPublicWebsiteSettings({
    businessId: ctx.businessId,
    fallbackBusiness: ctx.business,
    origin: request.nextUrl.origin,
    updates: { config: nextConfig },
  });
  if (!saved.ok) {
    return noStoreJson({ error: saved.error }, { status: saved.statusCode });
  }

  if (targetFilename) {
    const filePath = getWebsiteMediaFilePath(ctx.businessId, targetFilename);
    if (filePath && fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch {
        // Non-fatal
      }
    }
  }

  return noStoreJson({ ok: true, settings: saved.settings });
}
