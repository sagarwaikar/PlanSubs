import { Router } from "express";
import type { ApiHealthResponse } from "@shared/types";
import { env } from "../config/env";

export const healthRouter = Router();

healthRouter.get("/", (_req, res) => {
  const payload: ApiHealthResponse = {
    ok: true,
    service: "memsubs-backend",
    version: "1.0.0",
    storageMode: env.hasDatabaseUrl ? "mysql" : "local-fallback",
    timezone: "Asia/Kolkata",
    timestamp: new Date().toISOString(),
  };

  res.status(200).setHeader("Cache-Control", "no-store").json(payload);
});
