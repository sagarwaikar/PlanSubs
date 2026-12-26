"use client";

export type ClientImagePreset =
  | "member_photo"
  | "business_logo"
  | "website_cover"
  | "website_gallery";

const CLIENT_PRESETS: Record<
  ClientImagePreset,
  { maxDim: number; preserveTransparency: boolean; maxStoredBytes: number }
> = {
  member_photo: {
    maxDim: 800,
    preserveTransparency: false,
    maxStoredBytes: 1024 * 1024,
  },
  business_logo: {
    maxDim: 600,
    preserveTransparency: true,
    maxStoredBytes: 1024 * 1024,
  },
  website_cover: {
    maxDim: 1600,
    preserveTransparency: false,
    maxStoredBytes: 1024 * 1024,
  },
  website_gallery: {
    maxDim: 1200,
    preserveTransparency: false,
    maxStoredBytes: 1024 * 1024,
  },
};

const MAX_RAW_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB before client resize
const SUPPORTED_DIRECT_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);

export function isHeicOrHeifFile(file: File): boolean {
  const mime = (file.type || "").toLowerCase();
  const name = (file.name || "").toLowerCase();
  return (
    mime === "image/heic" ||
    mime === "image/heif" ||
    mime === "image/heic-sequence" ||
    mime === "image/heif-sequence" ||
    name.endsWith(".heic") ||
    name.endsWith(".heif")
  );
}

async function convertHeicInBrowser(
  file: File,
  targetMime: "image/jpeg" | "image/png"
): Promise<{ ok: true; blob: Blob } | { ok: false; error: string }> {
  try {
    const mod = await import("heic2any");
    const heic2any = (mod as { default?: unknown }).default ?? mod;
    if (typeof heic2any !== "function") {
      return {
        ok: false,
        error:
          "Automatic HEIC conversion is unavailable in this browser. Please select or convert the image to JPG and try again.",
      };
    }
    const converted = await (
      heic2any as (opts: { blob: Blob; toType: string; quality?: number }) => Promise<Blob | Blob[]>
    )({
      blob: file,
      toType: targetMime,
      quality: 0.88,
    });
    const outBlob = Array.isArray(converted) ? converted[0] : converted;
    if (!(outBlob instanceof Blob) || outBlob.size === 0) {
      return {
        ok: false,
        error:
          "Could not convert this HEIC photo automatically. Please select or convert the image to JPG and try again.",
      };
    }
    return { ok: true, blob: outBlob };
  } catch {
    return {
      ok: false,
      error:
        "Could not convert this HEIC photo automatically. Please select or convert the image to JPG and try again.",
    };
  }
}

function renderBlobToOptimizedCanvas(
  blob: Blob,
  outMime: "image/jpeg" | "image/png" | "image/webp",
  maxDim: number
): Promise<{ ok: true; blob: Blob; dataUrl: string } | { ok: false; error: string }> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(blob);
    const img = new Image();

    img.onload = () => {
      try {
        const srcW = img.naturalWidth || img.width || 1;
        const srcH = img.naturalHeight || img.height || 1;
        const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
        const targetW = Math.max(1, Math.round(srcW * scale));
        const targetH = Math.max(1, Math.round(srcH * scale));

        const canvas = document.createElement("canvas");
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          resolve({ ok: false, error: "Canvas optimization unavailable." });
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);

        // Re-encoding via canvas strips EXIF/GPS metadata automatically
        const quality = outMime === "image/png" ? undefined : 0.86;
        canvas.toBlob(
          (outBlob) => {
            URL.revokeObjectURL(objectUrl);
            if (!outBlob || outBlob.size === 0) {
              resolve({ ok: false, error: "Could not optimize the selected image." });
              return;
            }
            const dataUrl = canvas.toDataURL(outMime, quality);
            resolve({ ok: true, blob: outBlob, dataUrl });
          },
          outMime,
          quality
        );
      } catch {
        URL.revokeObjectURL(objectUrl);
        resolve({ ok: false, error: "Could not process the selected image." });
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({ ok: false, error: "Invalid or corrupted image file." });
    };

    img.src = objectUrl;
  });
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error("Could not read image."));
    reader.onerror = () => reject(new Error("Could not read image."));
    reader.readAsDataURL(blob);
  });
}

/**
 * Shared client-side image pre-processor for Member Photos (max 800x800) and Business Logos (max 600x600).
 * - Converts iPhone HEIC/HEIF photos in the browser automatically.
 * - Resizes oversized phone camera images and strips EXIF/GPS metadata via canvas.
 * - Preserves transparency for PNG/WebP business logos.
 * - Falls back safely to the validated original if optimization fails without losing the upload.
 */
export async function prepareImageForUpload(
  file: File,
  preset: ClientImagePreset
): Promise<
  | { ok: true; file: File; dataUrl: string; convertedFromHeic: boolean }
  | { ok: false; error: string }
> {
  const cfg = CLIENT_PRESETS[preset];
  const isHeic = isHeicOrHeifFile(file);
  const mime = (file.type || "").toLowerCase();

  if (!isHeic && !SUPPORTED_DIRECT_MIMES.has(mime)) {
    return {
      ok: false,
      error: "Please choose a JPG, PNG, WebP, or HEIC image (SVG files are blocked for security).",
    };
  }

  if (file.size === 0 || file.size > MAX_RAW_UPLOAD_BYTES) {
    return {
      ok: false,
      error: "Please choose an image smaller than 10 MB.",
    };
  }

  let workingBlob: Blob = file;
  let targetMime: "image/jpeg" | "image/png" | "image/webp" =
    cfg.preserveTransparency && (mime === "image/png" || mime === "image/webp")
      ? (mime as "image/png" | "image/webp")
      : "image/jpeg";

  if (isHeic) {
    const heicTarget = cfg.preserveTransparency ? "image/png" : "image/jpeg";
    const converted = await convertHeicInBrowser(file, heicTarget);
    if (!converted.ok) {
      return converted;
    }
    workingBlob = converted.blob;
    targetMime = heicTarget;
  }

  const optimized = await renderBlobToOptimizedCanvas(workingBlob, targetMime, cfg.maxDim);
  if (optimized.ok && optimized.blob.size <= cfg.maxStoredBytes) {
    const ext = targetMime === "image/png" ? "png" : targetMime === "image/webp" ? "webp" : "jpg";
    const outFile = new File([optimized.blob], `${preset}-${Date.now()}.${ext}`, {
      type: targetMime,
    });
    return {
      ok: true,
      file: outFile,
      dataUrl: optimized.dataUrl,
      convertedFromHeic: isHeic,
    };
  }

  // Fallback: never lose a valid original upload if it is already within stored size limits
  if (!isHeic && file.size <= cfg.maxStoredBytes) {
    try {
      const dataUrl = await readBlobAsDataUrl(file);
      return { ok: true, file, dataUrl, convertedFromHeic: false };
    } catch {
      return { ok: false, error: "Could not read the selected image." };
    }
  }

  return {
    ok: false,
    error: "Image is too large after optimization. Please choose a smaller JPG or PNG image.",
  };
}
