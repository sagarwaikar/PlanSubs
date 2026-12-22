import { NextRequest } from "next/server";
import {
  extractTrustedClientIp,
  hashRateLimitKey,
  logAndBuildSafeError,
  noStoreJson,
  readJsonBodyWithLimit,
  verifySameOriginRequest,
} from "@/lib/security";

const clientErrorBuckets = new Map<string, { count: number; resetAt: number }>();

function allowClientErrorReport(ipKey: string, maxPerMinute = 20): boolean {
  const now = Date.now();
  if (clientErrorBuckets.size > 5_000) {
    for (const [k, v] of clientErrorBuckets.entries()) {
      if (v.resetAt <= now) clientErrorBuckets.delete(k);
    }
  }
  const current = clientErrorBuckets.get(ipKey);
  if (!current || current.resetAt <= now) {
    clientErrorBuckets.set(ipKey, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  current.count += 1;
  return current.count <= maxPerMinute;
}

export async function POST(request: NextRequest) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const ipHash = hashRateLimitKey(`client-error:${extractTrustedClientIp(request)}`);
  if (!allowClientErrorReport(ipHash)) {
    return noStoreJson({ error: "Too many error reports." }, { status: 429 });
  }

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 4096);
  if (!parsed.ok) {
    return noStoreJson({ error: parsed.error }, { status: parsed.status });
  }

  const body = parsed.data;
  const boundary =
    typeof body.boundary === "string" && body.boundary.trim()
      ? body.boundary.trim().slice(0, 80)
      : "unknown";
  const pathname =
    typeof body.pathname === "string" && body.pathname.startsWith("/")
      ? body.pathname.slice(0, 200)
      : "/";
  const digest =
    typeof body.digest === "string" && body.digest.trim()
      ? body.digest.trim().slice(0, 80)
      : null;
  const rawMessage =
    typeof body.message === "string" && body.message.trim()
      ? body.message.trim().slice(0, 400)
      : "Client boundary triggered";

  // Reuse secret-redacting structured logger
  const safe = logAndBuildSafeError(
    `client:${boundary}:${pathname}${digest ? `:${digest}` : ""}`,
    new Error(rawMessage),
    "Error logged."
  );

  return noStoreJson({ ok: true, errorId: safe.errorId }, { status: 202 });
}
