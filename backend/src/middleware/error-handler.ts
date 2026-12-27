import crypto from "crypto";
import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env";

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  const errorId = `WK-ERR-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const message = err instanceof Error ? err.message : "Unexpected server error";

  if (!env.isProduction) {
    console.error(`[${errorId}]`, err);
  } else {
    console.error(`[${errorId}] ${message}`);
  }

  if (res.headersSent) {
    return;
  }

  res.status(500).setHeader("Cache-Control", "no-store").json({
    error: "Something went wrong on our side. Please try again.",
    errorId,
  });
}
