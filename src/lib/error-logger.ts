"use client";

/**
 * Lightweight, privacy-safe client error reporter.
 * Sends only non-sensitive error metadata (boundary name, digest, message, pathname)
 * to POST /api/client-errors without ever sending cookies, tokens, or form values.
 */
export function reportClientError(
  boundary: string,
  error: Error & { digest?: string }
): void {
  if (typeof window === "undefined") return;

  const payload = {
    boundary: boundary.slice(0, 80),
    digest: typeof error.digest === "string" ? error.digest.slice(0, 80) : undefined,
    message: (error.message || "Unexpected client error").slice(0, 400),
    pathname: (window.location?.pathname || "/").slice(0, 200),
  };

  try {
    void fetch("/api/client-errors", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // Never throw from an error boundary reporter
  }
}
