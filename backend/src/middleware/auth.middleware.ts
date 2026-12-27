import type { NextFunction, Request, Response } from "express";
import type { BusinessFeatureFlags, UserRole } from "@shared/types";
import {
  resolveSession,
  SESSION_COOKIE_NAME,
  type ResolvedAuthContext,
} from "../services/auth.service";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: ResolvedAuthContext;
    }
  }
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const ctx = await resolveSession(rawToken);
    if (!ctx) {
      res.status(401).setHeader("Cache-Control", "no-store").json({
        error: "Authentication required.",
      });
      return;
    }
    req.auth = ctx;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(role: UserRole) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    await requireAuth(req, res, () => {
      const ctx = req.auth;
      if (!ctx || ctx.user.role !== role) {
        res.status(403).setHeader("Cache-Control", "no-store").json({
          error: "You do not have permission to access this resource.",
        });
        return;
      }

      if (role === "business_admin") {
        if (!ctx.businessId || !ctx.business) {
          res.status(403).setHeader("Cache-Control", "no-store").json({
            error: "Business workspace not found.",
          });
          return;
        }
        if (ctx.user.accountStatus !== "active") {
          res.status(403).setHeader("Cache-Control", "no-store").json({
            error: "This business account is currently suspended.",
            code: "ACCOUNT_SUSPENDED",
          });
          return;
        }
      }

      next();
    });
  };
}

/**
 * Enforces Super Admin Feature Access flags on Express business endpoints.
 */
export function requireFeature(flag: keyof BusinessFeatureFlags, label: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const features = req.auth?.business?.features;
    if (!features || features[flag] !== true) {
      res.status(403).setHeader("Cache-Control", "no-store").json({
        error: `${label} is disabled for this business.`,
        code: "FEATURE_DISABLED",
      });
      return;
    }
    next();
  };
}
