import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Shared security helpers for server route handlers, auth guards, and input sanitization.
 * Note: Kept free of "server-only" where pure helpers are unit-tested, while request/response
 * helpers are only invoked from server route handlers.
 */

export const MAX_IMAGE_DATA_URL_CHARS = 1_500_000; // ~1.1 MB decoded binary

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  );
}

export function isSupabaseAdminConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  );
}

export function isMysqlDatabaseConfigured(): boolean {
  const raw = process.env.DATABASE_URL?.trim();
  return Boolean(raw && /^mysqls?:\/\//i.test(raw));
}

/**
 * Local filesystem JSON fallback (.memsubs-local-data) is ONLY permitted when
 * neither MySQL nor Supabase is configured AND we are outside production (or explicitly opted in
 * for dev/demo evaluation). Never fall back silently when MySQL or Supabase IS configured.
 */
export function allowLocalFallback(): boolean {
  if (isMysqlDatabaseConfigured() || isSupabaseConfigured() || isSupabaseAdminConfigured()) {
    return false;
  }
  if (process.env.MEMSUBS_ENABLE_DEMO_AUTH === "true") return true;
  if (process.env.MEMSUBS_ENABLE_DEMO_AUTH === "false") return false;
  return process.env.NODE_ENV !== "production";
}

/**
 * Validates a relative redirect path (`next` query param) against open redirects,
 * including backslash normalization attacks like `/\evil.com` under WHATWG URL parsing.
 */
export function validateSafeRedirectPath(
  rawNext: string | null | undefined,
  requestUrl: string | URL,
  fallback = "/reset-password"
): string {
  if (!rawNext || typeof rawNext !== "string") return fallback;
  const trimmed = rawNext.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return fallback;
  }
  // Reject control characters (CR, LF, NUL, tabs)
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) {
    return fallback;
  }
  try {
    const base = new URL(typeof requestUrl === "string" ? requestUrl : requestUrl.toString());
    const resolved = new URL(trimmed, base);
    if (resolved.origin !== base.origin) {
      return fallback;
    }
    return `${resolved.pathname}${resolved.search}${resolved.hash}`;
  } catch {
    return fallback;
  }
}

/**
 * Escapes PostgREST / PostgreSQL ILIKE wildcards (`%`, `_`, `\`) so user input
 * cannot perform wildcard injection in `.ilike()` queries.
 */
export function escapeIlikePattern(input: string): string {
  return input.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/**
 * Strict allowlist validation for member photos and business logos.
 * Only permits `https://` URLs or base64-encoded raster images (PNG, JPEG, WebP)
 * within an explicit length cap. Blocks `javascript:`, `data:image/svg+xml`, `http://`, etc.
 */
export function validateSafeImageUrl(
  raw: string | null | undefined,
  maxChars = MAX_IMAGE_DATA_URL_CHARS
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };

  if (trimmed.length > maxChars) {
    return {
      ok: false,
      error: "Image is too large. Please upload a JPG, PNG, or WebP image under 1 MB.",
    };
  }

  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return { ok: true, value: trimmed };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:") {
      return { ok: true, value: trimmed };
    }
  } catch {
    // Not a valid URL
  }

  return {
    ok: false,
    error: "Invalid image URL. Only HTTPS image URLs or JPG/PNG/WebP uploads are allowed.",
  };
}

/**
 * Escapes HTML special characters for safe text rendering.
 */
export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Safely reads and parses a JSON request body enforcing an actual byte limit
 * (defeats `Transfer-Encoding: chunked` bypasses of `Content-Length`).
 */
export async function readJsonBodyWithLimit<T = Record<string, unknown>>(
  request: Request,
  maxBytes: number
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  const declaredLen = Number(request.headers.get("content-length") || "0");
  if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
    return { ok: false, status: 413, error: "Request payload too large." };
  }

  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    return { ok: false, status: 400, error: "Unable to read request body." };
  }

  if (Buffer.byteLength(rawText, "utf8") > maxBytes) {
    return { ok: false, status: 413, error: "Request payload too large." };
  }

  if (!rawText.trim()) {
    return { ok: false, status: 400, error: "Request body is required." };
  }

  try {
    const parsed = JSON.parse(rawText) as T;
    if (!parsed || typeof parsed !== "object") {
      return { ok: false, status: 400, error: "Invalid JSON object payload." };
    }
    return { ok: true, data: parsed };
  } catch {
    return { ok: false, status: 400, error: "Invalid JSON request payload." };
  }
}

/**
 * Verifies Origin/Referer matches the application Host to defend state-changing routes
 * against cross-site request forgery (CSRF).
 */
export function verifySameOriginRequest(
  request: NextRequest,
  options?: { requireOriginInProd?: boolean }
): { ok: true } | { ok: false; response: NextResponse } {
  const host = (request.headers.get("host") || "").trim().toLowerCase();
  const origin = request.headers.get("origin");
  const referer = request.headers.get("referer");

  const allowedHosts = new Set<string>();
  if (host) allowedHosts.add(host);
  for (const envUrl of [process.env.APP_ORIGIN, process.env.NEXT_PUBLIC_APP_URL]) {
    if (!envUrl) continue;
    try {
      allowedHosts.add(new URL(envUrl.trim()).host.toLowerCase());
    } catch {
      // Ignore malformed env URL
    }
  }

  if (allowedHosts.size === 0) {
    return options?.requireOriginInProd && process.env.NODE_ENV === "production"
      ? {
          ok: false,
          response: NextResponse.json(
            { error: "Missing required Origin header." },
            { status: 403 }
          ),
        }
      : { ok: true };
  }

  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (!allowedHosts.has(originHost)) {
        return {
          ok: false,
          response: NextResponse.json(
            { error: "Cross-origin requests are not allowed." },
            { status: 403 }
          ),
        };
      }
      return { ok: true };
    } catch {
      return {
        ok: false,
        response: NextResponse.json({ error: "Invalid request origin." }, { status: 403 }),
      };
    }
  }

  if (referer) {
    try {
      const refererHost = new URL(referer).host.toLowerCase();
      if (!allowedHosts.has(refererHost)) {
        return {
          ok: false,
          response: NextResponse.json(
            { error: "Cross-origin requests are not allowed." },
            { status: 403 }
          ),
        };
      }
      return { ok: true };
    } catch {
      return {
        ok: false,
        response: NextResponse.json({ error: "Invalid request referer." }, { status: 403 }),
      };
    }
  }

  if (options?.requireOriginInProd && process.env.NODE_ENV === "production") {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Missing required Origin header." },
        { status: 403 }
      ),
    };
  }

  return { ok: true };
}

/**
 * Extracts a normalized client IP string for rate-limiting behind Nginx (`X-Real-IP`).
 * In production behind Nginx, Nginx sets `proxy_set_header X-Real-IP $remote_addr;`
 * (overwriting any client-supplied value). We prefer `x-real-ip`, then the last entry
 * appended by the reverse proxy in `x-forwarded-for`.
 */
export function extractTrustedClientIp(request: NextRequest): string {
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp && /^[a-fA-F0-9:.]{3,45}$/.test(realIp)) {
    return realIp;
  }

  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded
      .split(",")
      .map((s) => s.trim())
      .filter((s) => /^[a-fA-F0-9:.]{3,45}$/.test(s));
    if (parts.length > 0) {
      // Behind a single trusted proxy (Nginx), the rightmost entry is the peer IP seen by Nginx.
      return parts[parts.length - 1];
    }
  }

  return "127.0.0.1";
}

/**
 * Computes a keyed HMAC-SHA256 rate-limit identifier using a dedicated salt
 * (never reusing SUPABASE_SERVICE_ROLE_KEY).
 */
export function hashRateLimitKey(rawKey: string): string {
  const salt =
    process.env.MEMSUBS_RATE_LIMIT_SALT?.trim() ||
    process.env.MEMSUBS_SESSION_SECRET?.trim() ||
    "memsubs-dev-rate-limit-salt";
  return crypto.createHmac("sha256", salt).update(rawKey).digest("hex").slice(0, 32);
}

/**
 * Returns a JSON response with private, non-cacheable headers for authenticated APIs.
 */
export function noStoreJson(
  body: unknown,
  init?: { status?: number; headers?: HeadersInit }
): NextResponse {
  const headers = new Headers(init?.headers);
  headers.set("Cache-Control", "private, no-store, max-age=0");
  headers.set("Pragma", "no-cache");
  headers.set("Vary", "Cookie");
  return NextResponse.json(body, { status: init?.status ?? 200, headers });
}

/**
 * Logs a server error with a unique support correlation ID while redacting any sensitive fields,
 * and returns a safe client error message (never exposing stack traces or raw SQL errors).
 */
export function logAndBuildSafeError(
  scope: string,
  err: unknown,
  publicMessage = "An unexpected error occurred. Please try again."
): { errorId: string; publicMessage: string } {
  const errorId = `WK-ERR-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const message = err instanceof Error ? err.message : String(err);
  // Redact Bearer tokens, JWTs, or obvious secret assignments from logs
  const sanitized = message
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[JWT_REDACTED]")
    .slice(0, 500);
  console.error(`[${errorId}] [${scope}] ${sanitized}`);
  return { errorId, publicMessage };
}

/**
 * Validates strict YYYY-MM-DD calendar date (rejects invalid dates like 2026-02-31 or 2026-99-99).
 */
export function isStrictCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * Constant-time string comparison for secrets/passwords/tokens.
 */
export function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  const maxLen = Math.max(bufA.length, bufB.length, 1);
  const paddedA = Buffer.alloc(maxLen);
  const paddedB = Buffer.alloc(maxLen);
  bufA.copy(paddedA);
  bufB.copy(paddedB);
  const same = crypto.timingSafeEqual(paddedA, paddedB);
  return same && bufA.length === bufB.length;
}
