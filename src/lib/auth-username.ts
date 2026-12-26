export const USERNAME_PATTERN = /^[a-z0-9](?:[a-z0-9._-]{2,31})$/;
export const INTERNAL_AUTH_EMAIL_DOMAIN = "@auth.memsubs.local";
export const INDIAN_MOBILE_10_PATTERN = /^\d{10}$/;

export function normalizeUsername(value: string) {
  return value.trim().toLowerCase();
}

export function isValidUsername(value: string) {
  return USERNAME_PATTERN.test(normalizeUsername(value));
}

export function usernameToAuthEmail(username: string) {
  return `${normalizeUsername(username)}${INTERNAL_AUTH_EMAIL_DOMAIN}`;
}

export function isInternalAuthEmail(email?: string | null): boolean {
  if (!email) return false;
  return email.trim().toLowerCase().endsWith(INTERNAL_AUTH_EMAIL_DOMAIN);
}

/**
 * Masks internal Supabase auth mapping emails (`@auth.memsubs.local`) so they
 * are never exposed in API payloads, UI components, or audit logs.
 */
export function sanitizePublicEmail(email?: string | null): string {
  const trimmed = (email || "").trim();
  if (!trimmed || isInternalAuthEmail(trimmed)) return "";
  return trimmed;
}

/**
 * Removes spaces, hyphens, parentheses, dots, and formatting separators from a
 * mobile number string before validating exact 10-digit Indian mobile format.
 */
export function sanitizeIndianMobile(raw: string): string {
  return raw.replace(/[\s().-]+/g, "").trim();
}

export type IndianMobileValidationResult =
  | { ok: true; digits: string }
  | { ok: false; error: string };

/**
 * Validates that the cleaned mobile number contains strictly 10 numeric digits
 * (Indian default format). Rejects empty, too short, too long, or non-numeric input.
 */
export function validateIndianMobile10(raw: string): IndianMobileValidationResult {
  const cleaned = sanitizeIndianMobile(raw);
  if (!cleaned) {
    return { ok: false, error: "Registered mobile number is required." };
  }
  if (!INDIAN_MOBILE_10_PATTERN.test(cleaned)) {
    return {
      ok: false,
      error: "Registered mobile number must be exactly 10 digits (e.g. 8600872507).",
    };
  }
  return { ok: true, digits: cleaned };
}

/**
 * Generates the automatic Business Admin username (`W` + 10-digit mobile number),
 * e.g. `8600872507` -> `W8600872507`. Returns `null` if the mobile number is invalid.
 */
export function generateBusinessUsernameFromMobile(rawPhone: string): string | null {
  const result = validateIndianMobile10(rawPhone);
  if (!result.ok) return null;
  return `W${result.digits}`;
}
