import "server-only";

import nodemailer from "nodemailer";

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
}

export function getSmtpConfig(): SmtpConfig | null {
  const host = (process.env.SMTP_HOST || "").trim();
  const user = (process.env.SMTP_USER || "").trim();
  const pass = process.env.SMTP_PASS || "";
  if (!host || !user || !pass) {
    return null;
  }

  const parsedPort = Number(process.env.SMTP_PORT || "587");
  const port = Number.isFinite(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 587;
  const secureEnv = (process.env.SMTP_SECURE || "").trim().toLowerCase();
  const secure = secureEnv === "true" || secureEnv === "1" || (!secureEnv && port === 465);
  const from = (process.env.SMTP_FROM || "").trim() || user;

  return { host, port, secure, user, pass, from };
}

export function isSmtpConfigured(): boolean {
  return getSmtpConfig() !== null;
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function sendPasswordResetEmail(params: {
  to: string;
  resetUrl: string;
  expiresInMinutes: number;
  recipientName?: string | null;
}): Promise<{ sent: boolean; skipped?: boolean; error?: string }> {
  const config = getSmtpConfig();
  if (!config) {
    return { sent: false, skipped: true };
  }

  const greetingName = (params.recipientName || "").trim() || "Admin";
  const safeName = escapeHtml(greetingName);
  const safeUrl = escapeHtml(params.resetUrl);
  const ttl = Math.max(1, Math.floor(params.expiresInMinutes));

  const subject = "MemSubs – Reset your password";
  const text = [
    `Hello ${greetingName},`,
    "",
    "We received a request to reset your MemSubs password.",
    `Use the link below within ${ttl} minutes to create a new password:`,
    params.resetUrl,
    "",
    "This link can only be used once. If you did not request a password reset, you can safely ignore this email.",
    "",
    "— MemSubs Security",
  ].join("\n");

  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background-color:#FAFAFC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#18121F;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;margin:0 auto;background:#FFFFFF;border:1px solid #EAE5EF;border-radius:16px;overflow:hidden;">
      <tr>
        <td style="padding:24px 28px 16px;border-bottom:1px solid #EAE5EF;">
          <span style="display:inline-block;width:32px;height:32px;line-height:32px;text-align:center;border-radius:8px;background:#581C87;color:#FFFFFF;font-weight:700;font-size:16px;vertical-align:middle;margin-right:10px;">W</span>
          <span style="font-size:18px;font-weight:700;color:#18121F;vertical-align:middle;">MemSubs</span>
        </td>
      </tr>
      <tr>
        <td style="padding:24px 28px;">
          <p style="margin:0 0 12px;font-size:15px;">Hello ${safeName},</p>
          <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#716879;">
            We received a request to reset your MemSubs password. Click the button below within <strong>${ttl} minutes</strong> to choose a new password.
          </p>
          <p style="margin:0 0 20px;">
            <a href="${safeUrl}" style="display:inline-block;padding:12px 22px;background:#581C87;color:#FFFFFF;text-decoration:none;border-radius:10px;font-weight:600;font-size:14px;">
              Reset Password
            </a>
          </p>
          <p style="margin:0 0 12px;font-size:12px;line-height:1.5;color:#716879;word-break:break-all;">
            If the button does not work, copy and paste this link into your browser:<br />
            <a href="${safeUrl}" style="color:#6B21A8;">${safeUrl}</a>
          </p>
          <p style="margin:16px 0 0;font-size:12px;line-height:1.5;color:#716879;">
            This link is single-use and expires in ${ttl} minutes. If you did not request this reset, you can safely ignore this email.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  try {
    const transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: {
        user: config.user,
        pass: config.pass,
      },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });

    await transporter.sendMail({
      from: config.from,
      to: params.to,
      subject,
      text,
      html,
    });

    return { sent: true };
  } catch (err) {
    // Never log SMTP credentials or raw reset tokens
    const message = err instanceof Error ? err.message : "SMTP delivery failed";
    console.error("Password reset email delivery failed:", message);
    return { sent: false, error: message };
  }
}
