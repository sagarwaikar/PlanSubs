import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import { isMysqlConfigured } from "@/lib/db";
import { mysqlListMessageTemplates, mysqlSaveMessageTemplate } from "@/lib/mysql-business-server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  allowLocalFallback,
  noStoreJson,
  readJsonBodyWithLimit,
  verifySameOriginRequest,
} from "@/lib/security";

export async function GET() {
  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;
  const businessId = auth.context?.businessId;
  if (!businessId) {
    return noStoreJson({ error: "Business workspace not found." }, { status: 403 });
  }

  if (isMysqlConfigured()) {
    const templates = await mysqlListMessageTemplates(businessId);
    return noStoreJson({ ok: true, mode: "database", templates });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    if (!allowLocalFallback()) {
      return noStoreJson({ error: "Database service unavailable." }, { status: 503 });
    }
    return noStoreJson({ ok: true, mode: "local", templates: [] });
  }

  const { data, error } = await admin
    .from("message_templates")
    .select("*")
    .eq("business_id", businessId)
    .order("template_key", { ascending: true });
  if (error) {
    return noStoreJson({ error: "Could not load message templates." }, { status: 500 });
  }
  return noStoreJson({ ok: true, mode: "database", templates: data ?? [] });
}

export async function PATCH(request: NextRequest) {
  const origin = verifySameOriginRequest(request);
  if (!origin.ok) return origin.response;

  const auth = await requireApiRole("business_admin");
  if (auth.response) return auth.response;
  const businessId = auth.context?.businessId;
  if (!businessId) {
    return noStoreJson({ error: "Business workspace not found." }, { status: 403 });
  }

  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 16_384);
  if (!parsed.ok) return noStoreJson({ error: parsed.error }, { status: parsed.status });
  const body = parsed.data;

  const templateId = typeof body.id === "string" ? body.id.trim() : undefined;
  const templateKey =
    typeof body.template_key === "string" ? body.template_key.trim().slice(0, 64) : undefined;
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 160) : undefined;
  const content = typeof body.content === "string" ? body.content.slice(0, 4000) : "";

  if (!content.trim()) {
    return noStoreJson({ error: "Template content cannot be empty." }, { status: 400 });
  }

  if (isMysqlConfigured()) {
    const result = await mysqlSaveMessageTemplate({
      businessId,
      templateId,
      templateKey,
      title,
      content,
    });
    if (!result.ok) return noStoreJson({ error: result.error }, { status: result.statusCode });
    return noStoreJson({ ok: true, mode: "database", template: result.template });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    if (!allowLocalFallback()) {
      return noStoreJson({ error: "Database service unavailable." }, { status: 503 });
    }
    return noStoreJson({ ok: true, mode: "local" });
  }

  if (templateId) {
    const { data, error } = await admin
      .from("message_templates")
      .update({ content, ...(title ? { title } : {}) })
      .eq("id", templateId)
      .eq("business_id", businessId)
      .select("*")
      .maybeSingle();
    if (error || !data) {
      return noStoreJson({ error: "Message template not found." }, { status: 404 });
    }
    return noStoreJson({ ok: true, mode: "database", template: data });
  }

  return noStoreJson({ error: "Template ID is required." }, { status: 400 });
}
