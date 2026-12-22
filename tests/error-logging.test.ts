import { describe, it, expect, vi, afterEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

describe("POST /api/client-errors structured error logging", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("logs sanitized error metadata, redacts Bearer/JWT secrets, and returns an errorId", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { POST } = await import("@/app/api/client-errors/route");

    const req = new NextRequest("http://localhost:3000/api/client-errors", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        host: "localhost:3000",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        boundary: "business",
        pathname: "/business/members",
        digest: "DIGEST-123",
        message: "Failed with Bearer super-secret-token and eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc123",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(202);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.errorId).toMatch(/^WK-ERR-[0-9A-F]{8}$/);

    expect(errorSpy).toHaveBeenCalledTimes(1);
    const logged = String(errorSpy.mock.calls[0]?.[0] || "");
    expect(logged).toContain("client:business:/business/members:DIGEST-123");
    expect(logged).toContain("Bearer [REDACTED]");
    expect(logged).toContain("[JWT_REDACTED]");
    expect(logged).not.toContain("super-secret-token");
  });

  it("rejects cross-origin requests", async () => {
    const { POST } = await import("@/app/api/client-errors/route");
    const req = new NextRequest("http://localhost:3000/api/client-errors", {
      method: "POST",
      headers: {
        origin: "https://evil.example",
        host: "localhost:3000",
        "content-type": "application/json",
      },
      body: JSON.stringify({ boundary: "root", message: "test" }),
    });
    const res = await POST(req);
    expect(res.status).toBe(403);
  });
});
