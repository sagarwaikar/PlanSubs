import fs from "fs";
import path from "path";
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { env } from "./config/env";
import { healthRouter } from "./routes/health.routes";
import { authRouter } from "./routes/auth.routes";
import { adminRouter } from "./routes/admin.routes";
import { businessSecurityRouter } from "./routes/business-security.routes";
import { businessRouter } from "./routes/business.routes";
import { paymentsReceiptsRouter } from "./routes/payments-receipts.routes";
import { birthdaysRouter, notificationsRouter } from "./routes/birthdays-notifications.routes";
import { publicWebsiteRouter } from "./routes/public-website.routes";
import { adminClosureRouter, businessExitRouter } from "./routes/exit-export.routes";
import { verifySameOrigin } from "./middleware/csrf";
import { errorHandler } from "./middleware/error-handler";

export function createApp() {
  const app = express();

  // Required behind Nginx / cPanel reverse proxy for secure cookies & IP rate limiting
  app.set("trust proxy", 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    })
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || env.allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new Error("Origin not allowed by CORS"));
      },
      credentials: true,
    })
  );

  app.use(cookieParser());
  app.use(express.json({ limit: "8mb" }));
  app.use(express.urlencoded({ extended: true, limit: "8mb" }));

  // API routes (CSRF same-origin enforced on all mutating API requests)
  app.use("/api", verifySameOrigin);
  app.use("/api/health", healthRouter);
  app.use("/api/auth", authRouter);
  app.use("/api/admin", adminRouter);
  app.use("/api/admin/closure-requests", adminClosureRouter);
  app.use("/api/business", businessSecurityRouter);
  app.use("/api/business", businessRouter);
  app.use("/api/business", paymentsReceiptsRouter);
  app.use("/api/business", businessExitRouter);
  app.use("/api/business/birthdays", birthdaysRouter);
  app.use("/api/notifications", notificationsRouter);
  app.use("/api/public", publicWebsiteRouter);

  // Unknown API routes return clean JSON 404
  app.use("/api", (_req, res) => {
    res.status(404).setHeader("Cache-Control", "no-store").json({
      error: "API endpoint not found.",
    });
  });

  // In production, serve the built Vite frontend bundle from frontend/dist
  const candidateDistDirs = [
    path.resolve(__dirname, "../../..", "frontend", "dist"),
    path.resolve(__dirname, "../../../..", "frontend", "dist"),
  ];
  const frontendDistDir = candidateDistDirs.find((dir) => fs.existsSync(dir));
  if (frontendDistDir) {
    app.use(express.static(frontendDistDir, { index: false }));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(frontendDistDir, "index.html"));
    });
  }

  app.use(errorHandler);
  return app;
}
