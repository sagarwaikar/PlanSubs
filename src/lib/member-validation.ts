import {
  DEFAULT_BUSINESS_TIMEZONE,
  getBusinessLocalDateString,
} from "@/lib/attendance-utils";

export const DOB_FUTURE_ERROR = "Date of birth cannot be in the future.";
export const DOB_INVALID_FORMAT_ERROR = "Please enter a valid date of birth (YYYY-MM-DD).";

const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Returns today's YYYY-MM-DD date in the business timezone (defaults to Asia/Kolkata).
 */
export function getMaxDobDate(timezone?: string | null): string {
  return getBusinessLocalDateString(new Date(), timezone || DEFAULT_BUSINESS_TIMEZONE);
}

function isValidCalendarIsoDate(value: string): boolean {
  const match = value.match(ISO_DATE_REGEX);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

export type DobValidationResult =
  | { ok: true; value: string | undefined }
  | { ok: false; error: string };

/**
 * Validates an optional Date of Birth string against today's date (`todayIso`).
 * - Empty/null/undefined values are allowed (DOB is optional).
 * - Dates strictly after today are rejected with DOB_FUTURE_ERROR.
 * - Today's date and past dates are allowed.
 */
export function validateDateOfBirth(
  dob?: string | null,
  options?: { timezone?: string | null; todayIso?: string }
): DobValidationResult {
  const trimmed = (dob || "").trim();
  if (!trimmed) {
    return { ok: true, value: undefined };
  }
  if (!isValidCalendarIsoDate(trimmed)) {
    return { ok: false, error: DOB_INVALID_FORMAT_ERROR };
  }
  const todayIso = options?.todayIso || getMaxDobDate(options?.timezone);
  if (trimmed > todayIso) {
    return { ok: false, error: DOB_FUTURE_ERROR };
  }
  return { ok: true, value: trimmed };
}

/**
 * Checks whether an existing stored DOB record is in the future so UI can
 * alert authorised staff to correct it without auto-mutating or deleting it.
 */
export function isFutureDateOfBirth(
  dob?: string | null,
  options?: { timezone?: string | null; todayIso?: string }
): boolean {
  const trimmed = (dob || "").trim();
  if (!trimmed || !isValidCalendarIsoDate(trimmed)) return false;
  const todayIso = options?.todayIso || getMaxDobDate(options?.timezone);
  return trimmed > todayIso;
}
