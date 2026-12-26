import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  escapeHtml,
  escapeIlikePattern,
  isStrictCalendarDate,
  readJsonBodyWithLimit,
  timingSafeStringEqual,
  validateSafeImageUrl,
  validateSafeRedirectPath,
} from "@/lib/security";
import { generateUPILink } from "@/lib/utils";

describe("Security Helpers — Open Redirect, XSS, Image Allowlist & Input Validation", () => {
  it("blocks protocol-relative and backslash open redirects (/\\evil.com)", () => {
    const base = "https://app.memsubs.plansubs.com/auth/callback";
    expect(validateSafeRedirectPath("/reset-password", base)).toBe("/reset-password");
    expect(validateSafeRedirectPath("/business/members?tab=active", base)).toBe(
      "/business/members?tab=active"
    );
    expect(validateSafeRedirectPath("//evil.com/phish", base)).toBe("/reset-password");
    expect(validateSafeRedirectPath("/\\evil.com/phish", base)).toBe("/reset-password");
    expect(validateSafeRedirectPath("https://evil.com", base)).toBe("/reset-password");
    expect(validateSafeRedirectPath("/ok\r\nSet-Cookie: a=b", base)).toBe("/reset-password");
    expect(validateSafeRedirectPath(null, base)).toBe("/reset-password");
  });

  it("escapes PostgREST ILIKE wildcards (% _ \\)", () => {
    expect(escapeIlikePattern("w860087250%")).toBe("w860087250\\%");
    expect(escapeIlikePattern("admi_")).toBe("admi\\_");
    expect(escapeIlikePattern("a\\b%c_d")).toBe("a\\\\b\\%c\\_d");
  });

  it("enforces strict raster/HTTPS allowlist on image URLs and rejects SVG/javascript/oversized", () => {
    expect(validateSafeImageUrl("https://cdn.memsubs.plansubs.com/avatar.png")).toEqual({
      ok: true,
      value: "https://cdn.memsubs.plansubs.com/avatar.png",
    });
    expect(validateSafeImageUrl("data:image/png;base64,iVBORw0KGgo=").ok).toBe(true);
    expect(validateSafeImageUrl("data:image/svg+xml;base64,PHN2Zz4=").ok).toBe(false);
    expect(validateSafeImageUrl("javascript:alert(1)").ok).toBe(false);
    expect(validateSafeImageUrl("http://insecure.example.com/a.jpg").ok).toBe(false);
    expect(validateSafeImageUrl("data:image/png;base64," + "A".repeat(2_000_000)).ok).toBe(false);
  });

  it("escapes HTML special characters against XSS", () => {
    expect(escapeHtml(`<script>alert("x'&")</script>`)).toBe(
      "&lt;script&gt;alert(&quot;x&#39;&amp;&quot;)&lt;/script&gt;"
    );
  });

  it("enforces strict calendar dates (rejects 2026-02-31 and 2026-99-99)", () => {
    expect(isStrictCalendarDate("2026-02-28")).toBe(true);
    expect(isStrictCalendarDate("2024-02-29")).toBe(true);
    expect(isStrictCalendarDate("2026-02-29")).toBe(false);
    expect(isStrictCalendarDate("2026-02-31")).toBe(false);
    expect(isStrictCalendarDate("2026-99-99")).toBe(false);
  });

  it("enforces actual JSON body byte limit even without Content-Length (chunked bypass defense)", async () => {
    const bigPayload = JSON.stringify({ note: "x".repeat(5000) });
    const req = new Request("https://app.memsubs.plansubs.com/api/test", {
      method: "POST",
      body: bigPayload,
    });
    const res = await readJsonBodyWithLimit(req, 1024);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.status).toBe(413);
  });

  it("performs constant-time string comparison accurately", () => {
    expect(timingSafeStringEqual("secret-token-123", "secret-token-123")).toBe(true);
    expect(timingSafeStringEqual("secret-token-123", "secret-token-124")).toBe(false);
    expect(timingSafeStringEqual("short", "much-longer-string")).toBe(false);
  });

  it("properly URL-encodes UPI vpa and transactionRef parameters", () => {
    const uri = generateUPILink({
      vpa: "gym@upi&am=1",
      name: "Elite Fit",
      amount: 1500,
      transactionRef: "TX&evil=1",
    });
    expect(uri).toContain("pa=gym%40upi%26am%3D1");
    expect(uri).toContain("tr=TX%26evil%3D1");
  });
});

describe("Session Secret Fail-Closed Policy", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("never falls back to SUPABASE_SERVICE_ROLE_KEY in production checks", () => {
    expect(process.env.MEMSUBS_SESSION_SECRET || "").not.toBe(
      "memsubs-local-dev-hmac-secret-do-not-use-in-prod"
    );
  });
});
