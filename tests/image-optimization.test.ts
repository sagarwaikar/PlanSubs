import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));

import {
  detectServerImageCapabilities,
  resetImageCapabilitiesCacheForTests,
} from "@/lib/image-capabilities-server";
import {
  IMAGE_PRESETS,
  isValidImageSignature,
  optimizeUploadedImage,
  parseImageDimensions,
  stripJpegMetadata,
} from "@/lib/image-optimizer-server";

// Minimal valid 1x1 PNG bytes
const VALID_PNG_1X1 = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
  0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
  0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
]);

// Minimal JPEG with an EXIF APP1 segment containing fake GPS bytes + SOF0 (640x480) + SOS + EOI
function makeTestJpegWithExif(width = 640, height = 480): Uint8Array {
  const exifPayload = new TextEncoder().encode("Exif\0\0GPS_LAT_12.9716");
  const app1Len = exifPayload.length + 2;
  return new Uint8Array([
    0xff, 0xd8, // SOI
    0xff, 0xe1, (app1Len >> 8) & 0xff, app1Len & 0xff, ...exifPayload, // APP1 (EXIF/GPS)
    0xff, 0xc0, 0x00, 0x0b, 0x08, // SOF0 header
    (height >> 8) & 0xff, height & 0xff,
    (width >> 8) & 0xff, width & 0xff,
    0x01, 0x01, 0x11, 0x00,
    0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, // SOS
    0x00, 0x00,
    0xff, 0xd9, // EOI
  ]);
}

describe("Automatic Image Capability Detection & Hosting-Compatible Optimizer", () => {
  beforeEach(() => {
    resetImageCapabilitiesCacheForTests();
  });

  it("detects server image capabilities safely without assuming HEIC support", async () => {
    const caps = await detectServerImageCapabilities();
    expect(["sharp", "passthrough"]).toContain(caps.engine);
    expect(caps.formats.jpeg).toBe(true);
    expect(caps.formats.png).toBe(true);
    expect(caps.formats.webp).toBe(true);
    expect(typeof caps.formats.heic).toBe("boolean");
  });

  it("enforces member_photo (800x800 + thumb) and business_logo (600x600 + transparency) preset limits", () => {
    expect(IMAGE_PRESETS.member_photo.maxWidth).toBe(800);
    expect(IMAGE_PRESETS.member_photo.maxHeight).toBe(800);
    expect(IMAGE_PRESETS.member_photo.generateThumbnail).toBe(true);

    expect(IMAGE_PRESETS.business_logo.maxWidth).toBe(600);
    expect(IMAGE_PRESETS.business_logo.maxHeight).toBe(600);
    expect(IMAGE_PRESETS.business_logo.preserveTransparency).toBe(true);
  });

  it("strips EXIF/GPS metadata from JPEG bytes in pure-TS fallback mode", () => {
    const raw = makeTestJpegWithExif(640, 480);
    expect(new TextDecoder().decode(raw)).toContain("GPS_LAT_12.9716");

    const stripped = stripJpegMetadata(raw);
    expect(isValidImageSignature("image/jpeg", stripped)).toBe(true);
    expect(parseImageDimensions("image/jpeg", stripped)).toEqual({ width: 640, height: 480 });
    expect(new TextDecoder().decode(stripped)).not.toContain("GPS_LAT_12.9716");
  });

  it("rejects corrupted bytes, SVG/unsupported MIME types, and oversized dimension bombs", async () => {
    const fakeJpg = new TextEncoder().encode("<svg onload=alert(1)></svg>");
    const resFake = await optimizeUploadedImage({
      bytes: fakeJpg,
      mimeType: "image/jpeg",
      preset: "member_photo",
    });
    expect(resFake.ok).toBe(false);

    const resSvg = await optimizeUploadedImage({
      bytes: fakeJpg,
      mimeType: "image/svg+xml",
      preset: "business_logo",
    });
    expect(resSvg.ok).toBe(false);

    const bombJpg = makeTestJpegWithExif(12000, 12000);
    const resBomb = await optimizeUploadedImage({
      bytes: bombJpg,
      mimeType: "image/jpeg",
      preset: "member_photo",
    });
    expect(resBomb.ok).toBe(false);
    if (!resBomb.ok) {
      expect(resBomb.error).toContain("exceed the maximum allowed size");
    }
  });

  it("returns a clear JPG fallback message when HEIC is sent directly to a server without HEIC decoding", async () => {
    const res = await optimizeUploadedImage({
      bytes: new Uint8Array(64),
      mimeType: "image/heic",
      preset: "member_photo",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.statusCode).toBe(415);
      expect(res.error.toLowerCase()).toContain("jpg");
    }
  });

  it("optimizes or safely preserves valid PNG and JPEG uploads with unique UUID filenames", async () => {
    const pngRes = await optimizeUploadedImage({
      bytes: VALID_PNG_1X1,
      mimeType: "image/png",
      preset: "business_logo",
    });
    expect(pngRes.ok).toBe(true);
    if (pngRes.ok) {
      expect(pngRes.filename).toMatch(/^[0-9a-f-]{36}\.png$/);
      expect(pngRes.mimeType).toBe("image/png");
    }

    const jpgRes = await optimizeUploadedImage({
      bytes: makeTestJpegWithExif(640, 480),
      mimeType: "image/jpeg",
      preset: "member_photo",
    });
    expect(jpgRes.ok).toBe(true);
    if (jpgRes.ok) {
      expect(jpgRes.metadataStripped).toBe(true);
      expect(new TextDecoder().decode(jpgRes.bytes)).not.toContain("GPS_LAT_12.9716");
      expect(jpgRes.filename).toMatch(/^[0-9a-f-]{36}\.jpg$/);
    }
  });
});
