import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { requireApiRole } from "@/lib/supabase/auth";
import { getPrismaClient, isMysqlConfigured } from "@/lib/db";
import { getAdminBusinessDetails } from "@/lib/admin-server";
import {
  allowLocalFallback,
  logAndBuildSafeError,
  noStoreJson,
  readJsonBodyWithLimit,
  verifySameOriginRequest,
} from "@/lib/security";

export interface AdminMemberErasureRow {
  id: string;
  member_code: string;
  full_name: string;
  phone: string;
  lifecycle_status: "active" | "archived";
  deleted_at: string | null;
  created_at: string;
}

function resolveMemberPhotoRoot(): string {
  const configured = process.env.MEMSUBS_UPLOAD_DIR?.trim();
  return configured
    ? path.resolve(configured)
    : path.resolve(process.cwd(), ".memsubs-local-data", "member-photos");
}

function resolveContainedPhotoPath(storagePath: string): string | null {
  if (!storagePath || storagePath.includes("..") || path.isAbsolute(storagePath)) {
    return null;
  }
  const root = resolveMemberPhotoRoot();
  const resolved = path.resolve(root, storagePath);
  if (!resolved.startsWith(`${root}${path.sep}`)) {
    return null;
  }
  return resolved;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiRole("super_admin");
  if (auth.response) return auth.response;

  const { id: businessId } = await context.params;
  const prisma = getPrismaClient();

  const rawLimit = Number(request.nextUrl.searchParams.get("limit") || "100");
  const rawOffset = Number(request.nextUrl.searchParams.get("offset") || "0");
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(1, Math.floor(rawLimit)), 500) : 100;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.floor(rawOffset)) : 0;

  if (isMysqlConfigured() && prisma) {
    try {
      const [rows, total] = await Promise.all([
        prisma.member.findMany({
          where: { businessId },
          orderBy: [{ lifecycleStatus: "desc" }, { createdAt: "desc" }],
          skip: offset,
          take: limit,
          select: {
            id: true,
            memberCode: true,
            fullName: true,
            phone: true,
            lifecycleStatus: true,
            archivedAt: true,
            createdAt: true,
          },
        }),
        prisma.member.count({ where: { businessId } }),
      ]);
      const members: AdminMemberErasureRow[] = rows.map((row) => ({
        id: row.id,
        member_code: row.memberCode,
        full_name: row.fullName,
        phone: row.phone,
        lifecycle_status: row.lifecycleStatus === "archived" ? "archived" : "active",
        deleted_at: row.archivedAt ? row.archivedAt.toISOString() : null,
        created_at: row.createdAt.toISOString(),
      }));
      return noStoreJson({ members, total, limit, offset, databaseConnected: true });
    } catch (err) {
      const safe = logAndBuildSafeError("admin:list-business-members", err);
      return noStoreJson({ error: safe.publicMessage }, { status: 500 });
    }
  }

  return noStoreJson({ members: [], total: 0, limit, offset, databaseConnected: false });
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const originCheck = verifySameOriginRequest(request, { requireOriginInProd: true });
  if (!originCheck.ok) return originCheck.response;

  const auth = await requireApiRole("super_admin");
  if (auth.response) return auth.response;

  const { id: businessId } = await context.params;
  const parsed = await readJsonBodyWithLimit<Record<string, unknown>>(request, 500_000);
  if (!parsed.ok) {
    return noStoreJson({ error: parsed.error }, { status: parsed.status });
  }
  const body = parsed.data;

  const scope =
    body.scope === "selected" || body.scope === "archived" || body.scope === "all"
      ? body.scope
      : "selected";
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  const confirmBusinessCode =
    typeof body.confirmBusinessCode === "string"
      ? body.confirmBusinessCode.trim().toUpperCase()
      : "";
  const rawIds = Array.isArray(body.memberIds)
    ? body.memberIds.filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    : [];

  if (reason.length < 5) {
    return noStoreJson(
      { error: "Please provide a compliance reason (at least 5 characters)." },
      { status: 400 }
    );
  }
  if (scope === "selected" && rawIds.length === 0) {
    return noStoreJson(
      { error: "Select at least one member to permanently delete." },
      { status: 400 }
    );
  }

  const details = await getAdminBusinessDetails(businessId);
  if (!details) {
    return noStoreJson({ error: "Business not found." }, { status: 404 });
  }
  if (confirmBusinessCode !== details.business.business_code.toUpperCase()) {
    return noStoreJson(
      {
        error: `Confirmation failed. Enter business code "${details.business.business_code}" exactly.`,
      },
      { status: 400 }
    );
  }

  const actorName = auth.context?.fullName || auth.context?.email || "Platform Super Admin";
  const prisma = getPrismaClient();

  if (isMysqlConfigured() && prisma) {
    try {
      const whereClause =
        scope === "selected"
          ? { businessId, id: { in: rawIds } }
          : scope === "archived"
            ? { businessId, lifecycleStatus: "archived" as const }
            : { businessId };

      const targetMembers = await prisma.member.findMany({
        where: whereClause,
        select: { id: true, photoStoragePath: true },
      });

      if (targetMembers.length === 0) {
        return noStoreJson(
          { error: "No matching member records found to permanently delete." },
          { status: 404 }
        );
      }

      const targetIds = targetMembers.map((m) => m.id);
      const photoPathsToDelete = targetMembers
        .map((m) => (m.photoStoragePath ? resolveContainedPhotoPath(m.photoStoragePath) : null))
        .filter((p): p is string => Boolean(p));

      await prisma.$transaction(async (tx) => {
        // Delete Restrict-referenced child tables before deleting Member records
        await tx.memberAttendanceAuditLog.deleteMany({
          where: { businessId, memberId: { in: targetIds } },
        });
        await tx.memberAttendance.deleteMany({
          where: { businessId, memberId: { in: targetIds } },
        });
        await tx.membershipPause.deleteMany({
          where: { businessId, memberId: { in: targetIds } },
        });

        // Deleting Member cascades Memberships, MemberPayments, MemberFollowups
        await tx.member.deleteMany({
          where: { businessId, id: { in: targetIds } },
        });

        // Non-PII compliance audit log (no member names, phones, or emails stored)
        await tx.activityLog.create({
          data: {
            businessId,
            userName: actorName,
            entityType: "member",
            entityId: businessId,
            action: "Member Data Hard Deleted (DPDP Erasure)",
            description: `Permanently erased ${targetIds.length} member record(s) (scope: ${scope}) for ${details.business.business_code}. Reason: ${reason}`,
          },
        });
      });

      // Unlink member photo files ONLY AFTER the DB transaction has committed
      let photoDeleteFailures = 0;
      for (const fullPath of photoPathsToDelete) {
        try {
          if (fs.existsSync(fullPath)) {
            fs.unlinkSync(fullPath);
          }
        } catch (unlinkErr) {
          photoDeleteFailures++;
          logAndBuildSafeError("admin:purge-member-photo", unlinkErr);
        }
      }

      return noStoreJson({
        deletedCount: targetIds.length,
        scope,
        ...(photoDeleteFailures > 0 ? { photoDeleteFailures } : {}),
      });
    } catch (err) {
      const safe = logAndBuildSafeError("admin:purge-business-members", err);
      return noStoreJson({ error: safe.publicMessage }, { status: 500 });
    }
  }

  if (allowLocalFallback()) {
    return noStoreJson({
      deletedCount: rawIds.length,
      scope,
      note: "Local demo mode: no persistent MySQL member records to purge.",
    });
  }

  return noStoreJson({ error: "Database service unavailable." }, { status: 503 });
}
