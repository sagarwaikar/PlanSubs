import { NextRequest } from "next/server";
import { submitQrAttendanceCheckIn } from "@/lib/attendance-server";
import {
  extractTrustedClientIp,
  noStoreJson,
  readJsonBodyWithLimit,
  verifySameOriginRequest,
} from "@/lib/security";

export async function POST(request: NextRequest) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 2048);
  if (!parsed.ok) {
    return noStoreJson({ error: parsed.error }, { status: parsed.status });
  }
  const body = parsed.data;

  // Honeypot field for simple bots
  if (typeof body.website === "string" && body.website.trim().length > 0) {
    return noStoreJson({ ok: true }, { status: 200 });
  }

  const qrToken = typeof body.qrToken === "string" ? body.qrToken : "";
  const phone = typeof body.phone === "string" ? body.phone : "";
  const verificationCode =
    typeof body.verificationCode === "string" && body.verificationCode.trim()
      ? body.verificationCode
      : typeof body.pin === "string"
        ? body.pin
        : "";
  const latitude = typeof body.latitude === "number" ? body.latitude : Number.NaN;
  const longitude = typeof body.longitude === "number" ? body.longitude : Number.NaN;
  const accuracy = typeof body.accuracy === "number" ? body.accuracy : Number.NaN;

  const ipAddress = extractTrustedClientIp(request);

  const result = await submitQrAttendanceCheckIn({
    qrToken,
    phone,
    pin: verificationCode,
    ipAddress,
    latitude,
    longitude,
    accuracy,
  });

  if (!result.ok) {
    return noStoreJson(
      {
        error: result.error,
        alreadyCheckedIn: Boolean(result.alreadyCheckedIn),
      },
      { status: result.statusCode }
    );
  }

  return noStoreJson(result, { status: 201 });
}
