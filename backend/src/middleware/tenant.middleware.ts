import type { NextFunction, Request, Response } from "express";
import { requireRole } from "./auth.middleware";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      tenantId?: string;
    }
  }
}

/**
 * Enforces `business_admin` role + active workspace, and derives `req.tenantId`
 * exclusively from the server-side authenticated session.
 * Rejects any attempt to spoof a different `businessId` in query or body.
 */
export function requireTenant(req: Request, res: Response, next: NextFunction): void {
  const roleGuard = requireRole("business_admin");
  void roleGuard(req, res, () => {
    const sessionBusinessId = req.auth?.businessId;
    if (!sessionBusinessId) {
      res.status(403).setHeader("Cache-Control", "no-store").json({
        error: "Business workspace not found.",
      });
      return;
    }

    const queryBizId =
      typeof req.query?.businessId === "string"
        ? req.query.businessId
        : typeof req.query?.business_id === "string"
          ? req.query.business_id
          : undefined;
    const bodyBizId =
      req.body && typeof req.body === "object"
        ? typeof (req.body as Record<string, unknown>).businessId === "string"
          ? ((req.body as Record<string, unknown>).businessId as string)
          : typeof (req.body as Record<string, unknown>).business_id === "string"
            ? ((req.body as Record<string, unknown>).business_id as string)
            : undefined
        : undefined;

    if (
      (queryBizId && queryBizId !== sessionBusinessId) ||
      (bodyBizId && bodyBizId !== sessionBusinessId)
    ) {
      res.status(403).setHeader("Cache-Control", "no-store").json({
        error: "Cross-tenant access denied.",
        code: "TENANT_ISOLATION_VIOLATION",
      });
      return;
    }

    req.tenantId = sessionBusinessId;
    next();
  });
}

/**
 * Verifies a loaded record belongs to the authenticated tenant.
 */
export function assertTenantOwnership(
  recordBusinessId: string | null | undefined,
  sessionBusinessId: string
): boolean {
  return Boolean(recordBusinessId && recordBusinessId === sessionBusinessId);
}
