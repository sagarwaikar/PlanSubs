import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env";

const MUTATING_METHODS = new Set(["POST", "PATCH", "PUT", "DELETE"]);

/**
 * Enforces same-origin CSRF protection for cookie-authenticated mutating requests.
 */
export function verifySameOrigin(req: Request, res: Response, next: NextFunction): void {
  if (!MUTATING_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }

  const originHeader = req.get("origin");
  const refererHeader = req.get("referer");
  const host = req.get("host");

  // Allow non-browser / same-server calls without Origin/Referer only in non-production tests
  if (!originHeader && !refererHeader) {
    if (!env.isProduction) {
      next();
      return;
    }
    res.status(403).setHeader("Cache-Control", "no-store").json({
      error: "Cross-site request blocked (missing Origin header).",
    });
    return;
  }

  const candidateOrigin = originHeader || (() => {
    try {
      return refererHeader ? new URL(refererHeader).origin : "";
    } catch {
      return "";
    }
  })();

  const expectedHostOrigins = host ? [`http://${host}`, `https://${host}`] : [];
  const allowed = new Set([...env.allowedOrigins, ...expectedHostOrigins]);

  if (candidateOrigin && allowed.has(candidateOrigin)) {
    next();
    return;
  }

  res.status(403).setHeader("Cache-Control", "no-store").json({
    error: "Cross-site request blocked.",
  });
}
