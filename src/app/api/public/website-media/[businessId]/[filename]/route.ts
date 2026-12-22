import fs from "node:fs";
import { NextRequest, NextResponse } from "next/server";
import { getAuthContext } from "@/lib/supabase/auth";
import { isValidWebsiteMediaFilename } from "@/lib/public-website";
import {
  getBusinessPublicWebsiteSettings,
  getWebsiteMediaFilePath,
} from "@/lib/public-website-server";

const MIME_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ businessId: string; filename: string }> }
) {
  const { businessId, filename } = await context.params;
  if (!businessId || !isValidWebsiteMediaFilename(filename)) {
    return new NextResponse("Not Found", { status: 404 });
  }

  const settings = await getBusinessPublicWebsiteSettings({ businessId });
  if (!settings) {
    return new NextResponse("Not Found", { status: 404 });
  }

  const belongsToBusiness =
    settings.config.cover_image_filename === filename ||
    (settings.config.gallery || []).some((g) => g.filename === filename);
  if (!belongsToBusiness) {
    return new NextResponse("Not Found", { status: 404 });
  }

  const isPubliclyVisible =
    settings.public_website_enabled && settings.public_website_published;

  if (!isPubliclyVisible) {
    // Allow authenticated Super Admin or owning Business Admin to preview unpublished media
    const authCtx = await getAuthContext({ includeCapacity: false }).catch(() => null);
    const canPreview =
      authCtx?.role === "super_admin" ||
      (authCtx?.role === "business_admin" && authCtx.businessId === businessId);
    if (!canPreview) {
      return new NextResponse("Not Found", { status: 404 });
    }
  }

  const filePath = getWebsiteMediaFilePath(businessId, filename);
  if (!filePath || !fs.existsSync(filePath)) {
    return new NextResponse("Not Found", { status: 404 });
  }

  const ext = filename.split(".").pop()?.toLowerCase() || "jpg";
  const contentType = MIME_BY_EXT[ext] || "image/jpeg";
  const bytes = fs.readFileSync(filePath);

  return new NextResponse(bytes, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": isPubliclyVisible
        ? "public, max-age=3600, stale-while-revalidate=86400"
        : "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
