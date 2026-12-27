import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.middleware";
import {
  changeUserPassword,
  clearSessionCookie,
  completePasswordReset,
  createPasswordResetToken,
  loginWithPassword,
  revokeSession,
  SESSION_COOKIE_NAME,
  setSessionCookie,
} from "../services/auth.service";
import { consumeRateLimit } from "../utils/rate-limit";

export const authRouter = Router();

const loginSchema = z.object({
  identifier: z.string().trim().min(2, "Username or email is required.").max(191),
  password: z.string().min(1, "Password is required.").max(128),
  rememberMe: z.boolean().optional().default(false),
  portal: z.enum(["business", "admin"]).optional(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required."),
  newPassword: z.string().min(8, "New password must be at least 8 characters.").max(128),
});

const forgotPasswordSchema = z.object({
  identifier: z.string().trim().min(2, "Username or email is required.").max(191),
});

const resetPasswordSchema = z.object({
  token: z.string().trim().min(16, "Invalid reset token."),
  newPassword: z.string().min(8, "New password must be at least 8 characters.").max(128),
});

authRouter.get("/me", requireAuth, (req, res) => {
  const ctx = req.auth!;
  res.status(200).setHeader("Cache-Control", "no-store").json({
    authenticated: true,
    user: ctx.user,
    business: ctx.business,
  });
});

authRouter.post("/login", async (req, res, next) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).setHeader("Cache-Control", "no-store").json({
        error: parsed.error.issues[0]?.message || "Invalid login input.",
      });
      return;
    }

    const ip = req.ip || "unknown";
    const limit = await consumeRateLimit({
      scope: "auth_login",
      key: `${ip}:${parsed.data.identifier.toLowerCase()}`,
      maxAttempts: 10,
      windowMs: 15 * 60 * 1000,
    });
    if (!limit.allowed) {
      res
        .status(429)
        .setHeader("Retry-After", String(limit.retryAfterSec))
        .setHeader("Cache-Control", "no-store")
        .json({
          error: "Too many login attempts. Please try again in a few minutes.",
        });
      return;
    }

    const result = await loginWithPassword(parsed.data);
    if (!result.ok) {
      res.status(result.status).setHeader("Cache-Control", "no-store").json({
        error: result.error,
      });
      return;
    }

    setSessionCookie(res, result.rawToken, result.rememberMe);
    res.status(200).setHeader("Cache-Control", "no-store").json({
      ok: true,
      user: result.user,
      business: result.business,
      redirectTo: result.redirectTo,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post("/logout", async (req, res, next) => {
  try {
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    await revokeSession(rawToken);
    clearSessionCookie(res);
    res.status(200).setHeader("Cache-Control", "no-store").json({ ok: true });
  } catch (err) {
    next(err);
  }
});

authRouter.post("/change-password", requireAuth, async (req, res, next) => {
  try {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).setHeader("Cache-Control", "no-store").json({
        error: parsed.error.issues[0]?.message || "Invalid password input.",
      });
      return;
    }

    const result = await changeUserPassword({
      userId: req.auth!.user.id,
      currentPassword: parsed.data.currentPassword,
      newPassword: parsed.data.newPassword,
      keepSessionId: req.auth!.sessionId,
    });
    if (!result.ok) {
      res.status(result.status).setHeader("Cache-Control", "no-store").json({
        error: result.error,
      });
      return;
    }

    res.status(200).setHeader("Cache-Control", "no-store").json({ ok: true });
  } catch (err) {
    next(err);
  }
});

authRouter.post("/forgot-password", async (req, res, next) => {
  try {
    const parsed = forgotPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).setHeader("Cache-Control", "no-store").json({
        error: parsed.error.issues[0]?.message || "Please enter a valid username or email.",
      });
      return;
    }

    const ip = req.ip || "unknown";
    const limit = await consumeRateLimit({
      scope: "auth_forgot_password",
      key: `${ip}:${parsed.data.identifier.toLowerCase()}`,
      maxAttempts: 5,
      windowMs: 15 * 60 * 1000,
    });
    if (!limit.allowed) {
      res.status(429).setHeader("Cache-Control", "no-store").json({
        error: "Too many reset requests. Please try again later.",
      });
      return;
    }

    await createPasswordResetToken(parsed.data.identifier);
    res.status(200).setHeader("Cache-Control", "no-store").json({
      ok: true,
      message: "If an account matches those details, a password reset link has been issued.",
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post("/reset-password", async (req, res, next) => {
  try {
    const parsed = resetPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).setHeader("Cache-Control", "no-store").json({
        error: parsed.error.issues[0]?.message || "Invalid reset request.",
      });
      return;
    }

    const result = await completePasswordReset(parsed.data);
    if (!result.ok) {
      res.status(result.status).setHeader("Cache-Control", "no-store").json({
        error: result.error,
      });
      return;
    }

    res.status(200).setHeader("Cache-Control", "no-store").json({ ok: true });
  } catch (err) {
    next(err);
  }
});
