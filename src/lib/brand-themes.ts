import type React from "react";
import type { BrandThemeConfig } from "@/types";

export interface BrandThemePreset extends BrandThemeConfig {
  id: string;
  label: string;
  tagline: string;
}

export const DEFAULT_BRAND_THEME: BrandThemeConfig = {
  preset: "waikora-purple",
  primary: "#581C87",
  primaryHover: "#3B0764",
  secondary: "#9333EA",
  accent: "#A855F7",
  sidebar: "#241238",
  mode: "default",
};

export const CURATED_BRAND_THEMES: BrandThemePreset[] = [
  {
    id: "waikora-purple",
    preset: "waikora-purple",
    label: "WAIKORA Purple",
    tagline: "Default signature SaaS palette",
    primary: "#581C87",
    primaryHover: "#3B0764",
    secondary: "#9333EA",
    accent: "#A855F7",
    sidebar: "#241238",
    mode: "default",
  },
  {
    id: "crimson-power",
    preset: "crimson-power",
    label: "Crimson Power",
    tagline: "Bold energy for gyms & CrossFit",
    primary: "#9F1239",
    primaryHover: "#881337",
    secondary: "#E11D48",
    accent: "#FB7185",
    sidebar: "#2B0F19",
    mode: "preset",
  },
  {
    id: "ocean-cobalt",
    preset: "ocean-cobalt",
    label: "Ocean Cobalt",
    tagline: "Focused clarity for coaching & academies",
    primary: "#1D4ED8",
    primaryHover: "#1E3A8A",
    secondary: "#2563EB",
    accent: "#60A5FA",
    sidebar: "#0F1D3A",
    mode: "preset",
  },
  {
    id: "emerald-wellness",
    preset: "emerald-wellness",
    label: "Emerald Wellness",
    tagline: "Calm balance for yoga & wellness studios",
    primary: "#047857",
    primaryHover: "#065F46",
    secondary: "#059669",
    accent: "#34D399",
    sidebar: "#0B2920",
    mode: "preset",
  },
  {
    id: "amber-rhythm",
    preset: "amber-rhythm",
    label: "Amber Rhythm",
    tagline: "Warm vitality for dance, music & sports",
    primary: "#B45309",
    primaryHover: "#92400E",
    secondary: "#D97706",
    accent: "#F59E0B",
    sidebar: "#2B180B",
    mode: "preset",
  },
  {
    id: "obsidian-slate",
    preset: "obsidian-slate",
    label: "Obsidian Slate",
    tagline: "Minimal elegance for libraries & studios",
    primary: "#334155",
    primaryHover: "#1E293B",
    secondary: "#475569",
    accent: "#94A3B8",
    sidebar: "#131A24",
    mode: "preset",
  },
];

const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

export function isValidHexColor(value: unknown): value is string {
  return typeof value === "string" && HEX_RE.test(value.trim());
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace("#", "");
  const num = parseInt(clean, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    "#" +
    [clamp(r), clamp(g), clamp(b)]
      .map((c) => c.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}

export function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      case bn:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }

  return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}

export function hslToHex(h: number, s: number, l: number): string {
  const hn = ((h % 360) + 360) % 360 / 360;
  const sn = Math.max(0, Math.min(100, s)) / 100;
  const ln = Math.max(0, Math.min(100, l)) / 100;

  if (sn === 0) {
    const val = Math.round(ln * 255);
    return rgbToHex(val, val, val);
  }

  const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
  const p = 2 * ln - q;
  const hue2rgb = (t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };

  return rgbToHex(
    hue2rgb(hn + 1 / 3) * 255,
    hue2rgb(hn) * 255,
    hue2rgb(hn - 1 / 3) * 255
  );
}

export function getRelativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function getContrastRatio(hexA: string, hexB: string): number {
  const lumA = getRelativeLuminance(hexA);
  const lumB = getRelativeLuminance(hexB);
  const bright = Math.max(lumA, lumB);
  const dark = Math.min(lumA, lumB);
  return Number(((bright + 0.05) / (dark + 0.05)).toFixed(2));
}

export function getReadableTextColor(bgHex: string): "#FFFFFF" | "#18121F" {
  const safeBg = isValidHexColor(bgHex) ? bgHex : DEFAULT_BRAND_THEME.primary;
  const whiteContrast = getContrastRatio(safeBg, "#FFFFFF");
  const darkContrast = getContrastRatio(safeBg, "#18121F");
  return whiteContrast >= darkContrast ? "#FFFFFF" : "#18121F";
}

/**
 * Generates a full harmonious, dark-sidebar-clamped palette from a primary hex
 * and optional secondary/accent hex.
 */
export function derivePaletteFromPrimary(
  primaryHex: string,
  accentHex?: string,
  mode: BrandThemeConfig["mode"] = "custom",
  preset = "custom"
): BrandThemeConfig {
  const safePrimary = isValidHexColor(primaryHex)
    ? primaryHex.toUpperCase()
    : DEFAULT_BRAND_THEME.primary;
  const { r, g, b } = hexToRgb(safePrimary);
  const hsl = rgbToHsl(r, g, b);

  const primaryHover = hslToHex(hsl.h, Math.min(90, hsl.s + 6), Math.max(16, hsl.l - 10));
  const computedSecondary = isValidHexColor(accentHex)
    ? accentHex.toUpperCase()
    : hslToHex((hsl.h + 12) % 360, Math.min(88, Math.max(45, hsl.s)), Math.min(58, hsl.l + 14));
  const secRgb = hexToRgb(computedSecondary);
  const secHsl = rgbToHsl(secRgb.r, secRgb.g, secRgb.b);
  const computedAccent = hslToHex(
    secHsl.h,
    Math.min(90, Math.max(50, secHsl.s)),
    Math.min(68, Math.max(52, secHsl.l + 8))
  );
  // Subtle matched dark sidebar (always sleek, readable, low-glare L: 13%)
  const sidebar = hslToHex(hsl.h, Math.min(48, Math.max(18, Math.round(hsl.s * 0.65))), 13);

  return {
    preset,
    primary: safePrimary,
    primaryHover,
    secondary: computedSecondary,
    accent: computedAccent,
    sidebar,
    mode,
  };
}

export function sanitizeBrandTheme(raw: unknown): BrandThemeConfig {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_BRAND_THEME };
  }
  const obj = raw as Record<string, unknown>;
  const presetId = typeof obj.preset === "string" ? obj.preset.trim() : "";

  if (obj.mode === "default" || presetId === "waikora-purple") {
    const matched = CURATED_BRAND_THEMES[0];
    if (!isValidHexColor(obj.primary) || obj.primary.toUpperCase() === matched.primary) {
      return { ...DEFAULT_BRAND_THEME };
    }
  }

  const primary = isValidHexColor(obj.primary)
    ? obj.primary.trim().toUpperCase()
    : DEFAULT_BRAND_THEME.primary;
  const derived = derivePaletteFromPrimary(
    primary,
    isValidHexColor(obj.secondary) ? obj.secondary.trim().toUpperCase() : undefined,
    obj.mode === "logo" || obj.mode === "preset" || obj.mode === "custom" ? obj.mode : "custom",
    presetId || "custom"
  );

  return {
    preset: presetId || derived.preset,
    primary,
    primaryHover: isValidHexColor(obj.primaryHover)
      ? obj.primaryHover.trim().toUpperCase()
      : derived.primaryHover,
    secondary: isValidHexColor(obj.secondary)
      ? obj.secondary.trim().toUpperCase()
      : derived.secondary,
    accent: isValidHexColor(obj.accent)
      ? obj.accent.trim().toUpperCase()
      : derived.accent,
    sidebar: isValidHexColor(obj.sidebar)
      ? obj.sidebar.trim().toUpperCase()
      : derived.sidebar,
    mode:
      obj.mode === "default" ||
      obj.mode === "preset" ||
      obj.mode === "logo" ||
      obj.mode === "custom"
        ? obj.mode
        : "custom",
  };
}

export function buildBrandThemeCssVars(theme?: BrandThemeConfig | null): React.CSSProperties {
  const safe = sanitizeBrandTheme(theme);
  const { r, g, b } = hexToRgb(safe.primary);
  const hsl = rgbToHsl(r, g, b);
  const softBg = hslToHex(hsl.h, Math.min(45, Math.max(18, Math.round(hsl.s * 0.45))), 96);
  const softBorder = hslToHex(hsl.h, Math.min(42, Math.max(16, Math.round(hsl.s * 0.42))), 88);
  const sidebarAccent = hslToHex(hsl.h, Math.min(92, Math.max(60, hsl.s)), 74);
  const primaryFg = getReadableTextColor(safe.primary);

  return {
    "--brand-primary": safe.primary,
    "--brand-primary-hover": safe.primaryHover,
    "--brand-primary-fg": primaryFg,
    "--brand-secondary": safe.secondary,
    "--brand-accent": safe.accent,
    "--brand-soft": softBg,
    "--brand-soft-border": softBorder,
    "--brand-sidebar": safe.sidebar,
    "--brand-sidebar-accent": sidebarAccent,
  } as React.CSSProperties;
}

/**
 * Local, zero-API HTML5 Canvas logo colour extraction.
 * Returns a WCAG-safe suggested BrandThemeConfig + top raw extracted swatches.
 */
export async function extractBrandPaletteFromImage(imageSrc: string): Promise<{
  suggested: BrandThemeConfig;
  swatches: string[];
}> {
  if (typeof window === "undefined") {
    return { suggested: { ...DEFAULT_BRAND_THEME }, swatches: [DEFAULT_BRAND_THEME.primary] };
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const size = 64;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve({ suggested: { ...DEFAULT_BRAND_THEME }, swatches: [DEFAULT_BRAND_THEME.primary] });
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        // Cluster non-neutral pixels into 12 hue buckets (30deg each)
        const buckets = new Map<
          number,
          { count: number; rSum: number; gSum: number; bSum: number; sSum: number }
        >();

        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3];
          if (a < 180) continue;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const { h, s, l } = rgbToHsl(r, g, b);
          // Skip near-white, near-black, and dull grey pixels
          if (l > 88 || l < 12 || s < 14) continue;
          const bin = Math.floor(h / 30) % 12;
          const cur = buckets.get(bin) || { count: 0, rSum: 0, gSum: 0, bSum: 0, sSum: 0 };
          cur.count += 1;
          cur.rSum += r;
          cur.gSum += g;
          cur.bSum += b;
          cur.sSum += s;
          buckets.set(bin, cur);
        }

        const ranked = Array.from(buckets.values()).sort(
          (a, b) => b.count * (1 + b.sSum / (b.count * 100)) - a.count * (1 + a.sSum / (a.count * 100))
        );

        if (ranked.length === 0) {
          // Monochrome / neutral logo -> suggest refined Obsidian Slate
          const slate = CURATED_BRAND_THEMES.find((t) => t.id === "obsidian-slate")!;
          resolve({
            suggested: {
              preset: "logo-suggested",
              primary: slate.primary,
              primaryHover: slate.primaryHover,
              secondary: slate.secondary,
              accent: slate.accent,
              sidebar: slate.sidebar,
              mode: "logo",
            },
            swatches: [slate.primary, slate.secondary, slate.accent],
          });
          return;
        }

        const swatches = ranked.slice(0, 4).map((b) =>
          rgbToHex(b.rSum / b.count, b.gSum / b.count, b.bSum / b.count)
        );

        // Clamp primary lightness into rich accessible SaaS primary band (L: 28%..43%) so white text passes WCAG AA
        const top = ranked[0];
        const topHsl = rgbToHsl(top.rSum / top.count, top.gSum / top.count, top.bSum / top.count);
        let safePrimary = hslToHex(
          topHsl.h,
          Math.min(85, Math.max(42, topHsl.s)),
          Math.min(43, Math.max(28, topHsl.l))
        );
        // Guarantee >= 4.5:1 contrast with white
        let lTry = Math.min(43, Math.max(28, topHsl.l));
        while (getContrastRatio(safePrimary, "#FFFFFF") < 4.5 && lTry > 18) {
          lTry -= 3;
          safePrimary = hslToHex(topHsl.h, Math.min(85, Math.max(42, topHsl.s)), lTry);
        }

        let safeSecondary: string | undefined;
        if (ranked.length > 1) {
          const sec = ranked[1];
          const secHsl = rgbToHsl(sec.rSum / sec.count, sec.gSum / sec.count, sec.bSum / sec.count);
          safeSecondary = hslToHex(
            secHsl.h,
            Math.min(85, Math.max(45, secHsl.s)),
            Math.min(54, Math.max(38, secHsl.l))
          );
        }

        const suggested = derivePaletteFromPrimary(
          safePrimary,
          safeSecondary,
          "logo",
          "logo-suggested"
        );
        resolve({ suggested, swatches });
      } catch {
        resolve({ suggested: { ...DEFAULT_BRAND_THEME }, swatches: [DEFAULT_BRAND_THEME.primary] });
      }
    };
    img.onerror = () => {
      resolve({ suggested: { ...DEFAULT_BRAND_THEME }, swatches: [DEFAULT_BRAND_THEME.primary] });
    };
    img.src = imageSrc;
  });
}

/**
 * Validates and downscales an uploaded logo file (PNG, JPEG, WEBP only; blocks SVG).
 */
export async function processSafeLogoUpload(
  file: File,
  label = "Logo"
): Promise<{ ok: true; dataUrl: string } | { ok: false; error: string }> {
  const allowed = ["image/png", "image/jpeg", "image/webp"];
  if (!allowed.includes(file.type.toLowerCase())) {
    return {
      ok: false,
      error: `Please upload a PNG, JPG, or WEBP ${label.toLowerCase()} image (SVG files are blocked for security).`,
    };
  }
  if (file.size > 2 * 1024 * 1024) {
    return { ok: false, error: `${label} file must be smaller than 2 MB.` };
  }

  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = typeof reader.result === "string" ? reader.result : "";
      if (!rawUrl) {
        resolve({ ok: false, error: `Could not read ${label.toLowerCase()} image.` });
        return;
      }
      const img = new Image();
      img.onload = () => {
        const maxDim = 512;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve({ ok: true, dataUrl: rawUrl });
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const outType = file.type === "image/jpeg" ? "image/jpeg" : "image/png";
        const compressed = canvas.toDataURL(outType, 0.9);
        resolve({ ok: true, dataUrl: compressed });
      };
      img.onerror = () => resolve({ ok: false, error: "Invalid or corrupted image file." });
      img.src = rawUrl;
    };
    reader.onerror = () => resolve({ ok: false, error: "Failed to read file." });
    reader.readAsDataURL(file);
  });
}
