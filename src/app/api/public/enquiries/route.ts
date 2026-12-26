import { NextRequest } from "next/server";
import { submitPublicEnquiryServer } from "@/lib/public-enquiry-server";
import {
  extractTrustedClientIp,
  noStoreJson,
  readJsonBodyWithLimit,
  verifySameOriginRequest,
} from "@/lib/security";

export async function POST(request: NextRequest) {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) return originCheck.response;

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 10_000);
  if (!parsed.ok) {
    return noStoreJson({ error: parsed.error }, { status: parsed.status });
  }
  const body = parsed.data;

  // Basic honeypot spam protection
  const honeypot = typeof body.website === "string" ? body.website.trim() : "";
  if (honeypot) {
    return noStoreJson(
      {
        success: true,
        message:
          "Thank you! Your enquiry has been submitted successfully. Our team will contact you soon.",
      },
      { status: 201 }
    );
  }

  const username = typeof body.username === "string" ? body.username : "";
  const slug = typeof body.slug === "string" ? body.slug : username;
  const fullName = typeof body.fullName === "string" ? body.fullName : "";
  const phone = typeof body.phone === "string" ? body.phone : "";
  const email = typeof body.email === "string" ? body.email : "";
  const interestedIn =
    typeof body.interestedIn === "string"
      ? body.interestedIn
      : typeof body.service === "string"
        ? body.service
        : "";
  const message = typeof body.message === "string" ? body.message : "";

  const clientIp = extractTrustedClientIp(request);

  const result = await submitPublicEnquiryServer({
    slug,
    username: username || undefined,
    fullName,
    phone,
    email: email || undefined,
    interestedIn,
    message,
    clientIp,
  });

  if (!result.ok) {
    return noStoreJson({ error: result.error }, { status: result.statusCode });
  }

  return noStoreJson(
    {
      success: true,
      message:
        "Thank you! Your enquiry has been submitted successfully. Our team will contact you soon.",
    },
    { status: 201 }
  );
}
