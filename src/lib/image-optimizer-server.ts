import "server-only";

import crypto from "node:crypto";
import {
  detectServerImageCapabilities,
  loadOptionalSharp,
  MAX_IMAGE_DIMENSION_PX,
  MAX_IMAGE_INPUT_BYTES,
  MAX_IMAGE_STORED_BYTES,
} from "@/lib/image-capabilities-server";

export type ImagePresetName =
  | "member_photo"
  | "business_logo"
  | "website_cover"
  | "website_gallery";

export interface ImagePresetConfig {
  maxWidth: number;
  maxHeight: number;
  generateThumbnail: boolean;
  thumbnailSize: number;
  preserveTransparency: boolean;
}

export const IMAGE_PRESETS: Record<ImagePresetName, ImagePresetConfig> = {
  member_photo: {
    maxWidth: 800,
    maxHeight: 800,
    generateThumbnail: true,
    thumbnailSize: 200,
    preserveTransparency: false,
  },
  business_logo: {
    maxWidth: 600,
    maxHeight: 600,
    generateThumbnail: false,
    thumbnailSize: 0,
    preserveTransparency: true,
  },
  website_cover: {
    maxWidth: 1600,
    maxHeight: 900,
    generateThumbnail: false,
    thumbnailSize: 0,
    preserveTransparency: false,
  },
  website_gallery: {
    maxWidth: 1200,
    maxHeight: 900,
    generateThumbnail: false,
    thumbnailSize: 0,
    preserveTransparency: false,
  },
};

export const ALLOWED_IMAGE_MIME_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export function isValidImageSignature(mimeType: string, bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  if (mimeType === "image/jpeg") {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mimeType === "image/png") {
    return (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (mimeType === "image/webp") {
    return (
      String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) === "RIFF" &&
      String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]) === "WEBP"
    );
  }
  return false;
}

/**
 * Pure-TS header parser to extract pixel dimensions from PNG, JPEG, or WebP
 * without requiring native image libraries (guards against decompression bombs).
 */
export function parseImageDimensions(
  mimeType: string,
  bytes: Uint8Array
): { width: number; height: number } | null {
  try {
    if (mimeType === "image/png" && bytes.length >= 24) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const width = view.getUint32(16, false);
      const height = view.getUint32(20, false);
      return width > 0 && height > 0 ? { width, height } : null;
    }

    if (mimeType === "image/jpeg") {
      let offset = 2;
      while (offset + 8 < bytes.length) {
        if (bytes[offset] !== 0xff) {
          offset += 1;
          continue;
        }
        const marker = bytes[offset + 1];
        // Standalone markers without length
        if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
          offset += 2;
          continue;
        }
        const segLen = (bytes[offset + 2] << 8) | bytes[offset + 3];
        if (segLen < 2 || offset + 2 + segLen > bytes.length) break;
        // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
        const isSof =
          (marker >= 0xc0 && marker <= 0xc3) ||
          (marker >= 0xc5 && marker <= 0xc7) ||
          (marker >= 0xc9 && marker <= 0xcb) ||
          (marker >= 0xcd && marker <= 0xcf);
        if (isSof && offset + 8 < bytes.length) {
          const height = (bytes[offset + 5] << 8) | bytes[offset + 6];
          const width = (bytes[offset + 7] << 8) | bytes[offset + 8];
          return width > 0 && height > 0 ? { width, height } : null;
        }
        offset += 2 + segLen;
      }
      return null;
    }

    if (mimeType === "image/webp" && bytes.length >= 30) {
      const chunk = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
      if (chunk === "VP8X" && bytes.length >= 30) {
        const width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
        const height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
        return width > 0 && height > 0 ? { width, height } : null;
      }
      if (chunk === "VP8 " && bytes.length >= 30) {
        const width = (bytes[26] | (bytes[27] << 8)) & 0x3fff;
        const height = (bytes[28] | (bytes[29] << 8)) & 0x3fff;
        return width > 0 && height > 0 ? { width, height } : null;
      }
      if (chunk === "VP8L" && bytes.length >= 25) {
        const bits = bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24);
        const width = (bits & 0x3fff) + 1;
        const height = ((bits >> 14) & 0x3fff) + 1;
        return width > 0 && height > 0 ? { width, height } : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Pure-TS JPEG EXIF/GPS/XMP/Comment stripper (removes APP1..APP15 and COM segments
 * while keeping JFIF APP0 and all image scan data intact).
 */
export function stripJpegMetadata(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return bytes;

  const chunks: Uint8Array[] = [bytes.slice(0, 2)];
  let offset = 2;

  while (offset + 1 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      chunks.push(bytes.slice(offset));
      break;
    }
    const marker = bytes[offset + 1];
    // Start of Scan (SOS) — remainder is compressed image payload + EOI
    if (marker === 0xda) {
      chunks.push(bytes.slice(offset));
      break;
    }
    if (marker === 0xd9) {
      chunks.push(bytes.slice(offset, offset + 2));
      break;
    }
    if (offset + 3 >= bytes.length) {
      chunks.push(bytes.slice(offset));
      break;
    }
    const segLen = (bytes[offset + 2] << 8) | bytes[offset + 3];
    const segEnd = offset + 2 + segLen;
    if (segLen < 2 || segEnd > bytes.length) {
      // Malformed segment length — return original bytes safely rather than corrupting
      return bytes;
    }

    // Strip APP1 (EXIF/GPS/XMP), APP2..APP15, and COM (0xFE)
    const shouldStrip = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!shouldStrip) {
      chunks.push(bytes.slice(offset, segEnd));
    }
    offset = segEnd;
  }

  const totalLen = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(totalLen);
  let cursor = 0;
  for (const chunk of chunks) {
    out.set(chunk, cursor);
    cursor += chunk.length;
  }
  return out;
}

export type OptimizeImageResult =
  | {
      ok: true;
      bytes: Uint8Array;
      thumbnailBytes: Uint8Array | null;
      mimeType: string;
      extension: string;
      filename: string;
      thumbnailFilename: string | null;
      engineUsed: "sharp" | "passthrough";
      metadataStripped: boolean;
    }
  | {
      ok: false;
      statusCode: number;
      error: string;
    };

/**
 * Reusable server-side image optimization pipeline for both Member Photos and Business Logos.
 * - Validates MIME type, magic bytes, file size, and image dimensions.
 * - Uses `sharp` when available on the host; falls back safely without losing valid uploads.
 * - Strips EXIF/GPS metadata on both sharp and passthrough JPEG paths.
 */
export async function optimizeUploadedImage(params: {
  bytes: Uint8Array;
  mimeType: string;
  preset: ImagePresetName;
}): Promise<OptimizeImageResult> {
  const mimeType = params.mimeType.toLowerCase().trim();
  const presetCfg = IMAGE_PRESETS[params.preset];

  if (mimeType === "image/heic" || mimeType === "image/heif") {
    if (params.bytes.byteLength === 0 || params.bytes.byteLength > MAX_IMAGE_INPUT_BYTES) {
      return {
        ok: false,
        statusCode: 413,
        error: "Please choose an image smaller than 10 MB.",
      };
    }

    const caps = await detectServerImageCapabilities();
    if (!caps.formats.heic || caps.engine !== "sharp") {
      return {
        ok: false,
        statusCode: 415,
        error:
          "HEIC/HEIF images are not supported directly by this server. Please select a JPG or PNG image, or convert the photo to JPG and try again.",
      };
    }

    // Server confirmed real HEVC/HEIC decode capability via sharp — transcode to JPEG/PNG
    try {
      const sharpFn = (await loadOptionalSharp()) as (input: Buffer) => {
        metadata: () => Promise<{ width?: number; height?: number }>;
        rotate: () => {
          resize: (opts: {
            width: number;
            height: number;
            fit: "inside";
            withoutEnlargement: boolean;
          }) => {
            jpeg: (opts: { quality: number }) => { toBuffer: () => Promise<Buffer> };
            png: (opts: { compressionLevel: number }) => { toBuffer: () => Promise<Buffer> };
          };
        };
      };
      const inputBuf = Buffer.from(params.bytes);
      const meta = await sharpFn(inputBuf).metadata();
      if (
        !meta.width ||
        !meta.height ||
        meta.width > MAX_IMAGE_DIMENSION_PX ||
        meta.height > MAX_IMAGE_DIMENSION_PX ||
        meta.width * meta.height > 40_000_000
      ) {
        return {
          ok: false,
          statusCode: 400,
          error: `Image dimensions exceed the maximum allowed size of ${MAX_IMAGE_DIMENSION_PX}×${MAX_IMAGE_DIMENSION_PX} pixels.`,
        };
      }

      const baseId = crypto.randomUUID();
      const outExt = presetCfg.preserveTransparency ? "png" : "jpg";
      const outMime = outExt === "png" ? "image/png" : "image/jpeg";
      const resized = sharpFn(inputBuf)
        .rotate()
        .resize({
          width: presetCfg.maxWidth,
          height: presetCfg.maxHeight,
          fit: "inside",
          withoutEnlargement: true,
        });
      const mainBuf =
        outExt === "png"
          ? await resized.png({ compressionLevel: 8 }).toBuffer()
          : await resized.jpeg({ quality: 84 }).toBuffer();

      if (mainBuf.byteLength > MAX_IMAGE_STORED_BYTES) {
        return {
          ok: false,
          statusCode: 413,
          error: "Optimized image is still larger than 1 MB. Please choose a smaller image.",
        };
      }

      let thumbBytes: Uint8Array | null = null;
      let thumbFilename: string | null = null;
      if (presetCfg.generateThumbnail) {
        const thumbBuf = await sharpFn(inputBuf)
          .rotate()
          .resize({
            width: presetCfg.thumbnailSize,
            height: presetCfg.thumbnailSize,
            fit: "inside",
            withoutEnlargement: true,
          })
          .jpeg({ quality: 80 })
          .toBuffer();
        thumbBytes = new Uint8Array(thumbBuf);
        thumbFilename = `${baseId}_thumb.jpg`;
      }

      return {
        ok: true,
        bytes: new Uint8Array(mainBuf),
        thumbnailBytes: thumbBytes,
        mimeType: outMime,
        extension: outExt,
        filename: `${baseId}.${outExt}`,
        thumbnailFilename: thumbFilename,
        engineUsed: "sharp",
        metadataStripped: true,
      };
    } catch {
      return {
        ok: false,
        statusCode: 415,
        error:
          "Could not convert this HEIC/HEIF photo on the server. Please select a JPG or PNG image, or convert the photo to JPG and try again.",
      };
    }
  }

  const extension = ALLOWED_IMAGE_MIME_EXTENSIONS[mimeType];
  if (!extension) {
    return {
      ok: false,
      statusCode: 400,
      error: "Please choose a valid JPG, PNG, or WebP image.",
    };
  }

  if (params.bytes.byteLength === 0 || params.bytes.byteLength > MAX_IMAGE_INPUT_BYTES) {
    return {
      ok: false,
      statusCode: 413,
      error: "Please choose an image smaller than 10 MB.",
    };
  }

  if (!isValidImageSignature(mimeType, params.bytes)) {
    return {
      ok: false,
      statusCode: 400,
      error: "The selected file is corrupted or is not a valid image.",
    };
  }

  const dims = parseImageDimensions(mimeType, params.bytes);
  if (!dims) {
    return {
      ok: false,
      statusCode: 400,
      error: "Could not read image dimensions. Please choose a valid JPG, PNG, or WebP image.",
    };
  }

  if (
    dims.width > MAX_IMAGE_DIMENSION_PX ||
    dims.height > MAX_IMAGE_DIMENSION_PX ||
    dims.width * dims.height > 40_000_000
  ) {
    return {
      ok: false,
      statusCode: 400,
      error: `Image dimensions (${dims.width}×${dims.height}) exceed the maximum allowed size of ${MAX_IMAGE_DIMENSION_PX}×${MAX_IMAGE_DIMENSION_PX} pixels.`,
    };
  }

  const baseId = crypto.randomUUID();
  const caps = await detectServerImageCapabilities();

  if (caps.engine === "sharp") {
    try {
      const sharpFn = (await loadOptionalSharp()) as (input: Buffer) => {
        rotate: () => {
          resize: (opts: {
            width: number;
            height: number;
            fit: "inside";
            withoutEnlargement: boolean;
          }) => {
            jpeg: (opts: { quality: number; mozjpeg?: boolean }) => { toBuffer: () => Promise<Buffer> };
            png: (opts: { compressionLevel: number }) => { toBuffer: () => Promise<Buffer> };
            webp: (opts: { quality: number }) => { toBuffer: () => Promise<Buffer> };
          };
        };
      };

      const inputBuf = Buffer.from(params.bytes);
      const resized = sharpFn(inputBuf)
        .rotate() // auto-orient and drop EXIF/GPS metadata by default in sharp
        .resize({
          width: presetCfg.maxWidth,
          height: presetCfg.maxHeight,
          fit: "inside",
          withoutEnlargement: true,
        });

      const outExt =
        mimeType === "image/png" && presetCfg.preserveTransparency
          ? "png"
          : mimeType === "image/webp"
            ? "webp"
            : "jpg";
      const outMime =
        outExt === "png" ? "image/png" : outExt === "webp" ? "image/webp" : "image/jpeg";

      const mainBuf =
        outExt === "png"
          ? await resized.png({ compressionLevel: 8 }).toBuffer()
          : outExt === "webp"
            ? await resized.webp({ quality: 84 }).toBuffer()
            : await resized.jpeg({ quality: 84 }).toBuffer();

      let thumbBytes: Uint8Array | null = null;
      let thumbFilename: string | null = null;
      if (presetCfg.generateThumbnail) {
        const thumbResized = sharpFn(inputBuf)
          .rotate()
          .resize({
            width: presetCfg.thumbnailSize,
            height: presetCfg.thumbnailSize,
            fit: "inside",
            withoutEnlargement: true,
          });
        const thumbBuf = await thumbResized.jpeg({ quality: 80 }).toBuffer();
        thumbBytes = new Uint8Array(thumbBuf);
        thumbFilename = `${baseId}_thumb.jpg`;
      }

      if (mainBuf.byteLength <= MAX_IMAGE_STORED_BYTES) {
        return {
          ok: true,
          bytes: new Uint8Array(mainBuf),
          thumbnailBytes: thumbBytes,
          mimeType: outMime,
          extension: outExt,
          filename: `${baseId}.${outExt}`,
          thumbnailFilename: thumbFilename,
          engineUsed: "sharp",
          metadataStripped: true,
        };
      }
    } catch {
      // Fall through safely to validated passthrough so we never lose a valid upload
    }
  }

  // Hosting-compatible validated passthrough fallback (zero native binaries required)
  const sanitizedBytes = mimeType === "image/jpeg" ? stripJpegMetadata(params.bytes) : params.bytes;
  if (sanitizedBytes.byteLength > MAX_IMAGE_STORED_BYTES) {
    return {
      ok: false,
      statusCode: 413,
      error: "Optimized image is still larger than 1 MB. Please choose a smaller image.",
    };
  }

  return {
    ok: true,
    bytes: sanitizedBytes,
    thumbnailBytes: null,
    mimeType,
    extension,
    filename: `${baseId}.${extension}`,
    thumbnailFilename: null,
    engineUsed: "passthrough",
    metadataStripped: mimeType === "image/jpeg",
  };
}
