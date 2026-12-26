import "server-only";

export interface ServerImageCapabilities {
  engine: "sharp" | "passthrough";
  formats: {
    jpeg: boolean;
    png: boolean;
    webp: boolean;
    heic: boolean;
  };
  maxInputBytes: number;
  maxStoredBytes: number;
  maxDimensionPx: number;
}

export const MAX_IMAGE_INPUT_BYTES = 10 * 1024 * 1024; // 10 MB raw upload cap
export const MAX_IMAGE_STORED_BYTES = 1024 * 1024; // 1 MB stored output cap
export const MAX_IMAGE_DIMENSION_PX = 8000;

type SharpLike = ((input: unknown) => {
  heif?: (opts: { compression: "hevc" }) => { toBuffer: () => Promise<Buffer> };
  raw?: () => { toBuffer: () => Promise<Buffer> };
}) & {
  format?: {
    jpeg?: { input?: { buffer?: boolean } };
    png?: { input?: { buffer?: boolean } };
    webp?: { input?: { buffer?: boolean } };
    heif?: { input?: { buffer?: boolean } };
  };
};

let cachedCapabilities: ServerImageCapabilities | null = null;
let cachedSharpLoader: Promise<unknown | null> | null = null;

/**
 * Dynamically probes whether optional native `sharp` is available on the host.
 * Uses a runtime module name so builds succeed on cPanel shared hosts where `sharp` is not installed.
 */
export async function loadOptionalSharp(): Promise<unknown | null> {
  if (!cachedSharpLoader) {
    cachedSharpLoader = (async () => {
      try {
        const modName = "sharp";
        const mod = await import(/* webpackIgnore: true */ modName);
        return (mod as { default?: unknown }).default ?? mod;
      } catch {
        return null;
      }
    })();
  }
  return cachedSharpLoader;
}

/**
 * Verifies actual HEIC/HEVC codec support at runtime instead of trusting `format.heif.input.buffer`
 * (prebuilt sharp/libvips binaries typically link libheif for AVIF only, without the HEVC codec).
 */
async function probeActualHeicSupport(sharpMod: SharpLike): Promise<boolean> {
  if (!sharpMod.format?.heif?.input?.buffer) return false;
  try {
    const heicBuf = await sharpMod({
      create: { width: 2, height: 2, channels: 3, background: { r: 0, g: 0, b: 0 } },
    })
      .heif?.({ compression: "hevc" })
      .toBuffer();
    if (!heicBuf || heicBuf.byteLength === 0) return false;
    await sharpMod(heicBuf).raw?.().toBuffer();
    return true;
  } catch {
    return false;
  }
}

/**
 * Detects actual server-side image-processing capabilities without assuming HEIC support.
 */
export async function detectServerImageCapabilities(): Promise<ServerImageCapabilities> {
  if (cachedCapabilities) return cachedCapabilities;

  const sharpMod = (await loadOptionalSharp()) as SharpLike | null;
  if (sharpMod && sharpMod.format) {
    const fmt = sharpMod.format;
    const heicSupported = await probeActualHeicSupport(sharpMod);
    cachedCapabilities = {
      engine: "sharp",
      formats: {
        jpeg: Boolean(fmt.jpeg?.input?.buffer),
        png: Boolean(fmt.png?.input?.buffer),
        webp: Boolean(fmt.webp?.input?.buffer),
        // Verified via actual HEVC runtime probe; never assumed from libheif presence alone
        heic: heicSupported,
      },
      maxInputBytes: MAX_IMAGE_INPUT_BYTES,
      maxStoredBytes: MAX_IMAGE_STORED_BYTES,
      maxDimensionPx: MAX_IMAGE_DIMENSION_PX,
    };
    return cachedCapabilities;
  }

  cachedCapabilities = {
    engine: "passthrough",
    formats: {
      jpeg: true,
      png: true,
      webp: true,
      heic: false,
    },
    maxInputBytes: MAX_IMAGE_INPUT_BYTES,
    maxStoredBytes: MAX_IMAGE_STORED_BYTES,
    maxDimensionPx: MAX_IMAGE_DIMENSION_PX,
  };
  return cachedCapabilities;
}

export function resetImageCapabilitiesCacheForTests() {
  cachedCapabilities = null;
  cachedSharpLoader = null;
}
