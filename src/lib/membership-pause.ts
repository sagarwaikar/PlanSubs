import type { MembershipPauseSettings } from "@/types";

export const DEFAULT_MEMBERSHIP_PAUSE_SETTINGS: MembershipPauseSettings = {
  enabled: false,
  max_days_per_pause: 30,
  max_total_days_per_membership: 60,
  max_pauses_per_membership: 2,
  reason_required: true,
};

export function normalizeMembershipPauseSettings(value: unknown): MembershipPauseSettings | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const settings = value as Record<string, unknown>;
  const maxDays = settings.max_days_per_pause;
  const maxTotalDays = settings.max_total_days_per_membership;
  const maxPauses = settings.max_pauses_per_membership;

  if (
    typeof settings.enabled !== "boolean" ||
    !Number.isSafeInteger(maxDays) ||
    Number(maxDays) < 1 ||
    !Number.isSafeInteger(maxTotalDays) ||
    Number(maxTotalDays) < 1 ||
    Number(maxTotalDays) < Number(maxDays) ||
    !Number.isSafeInteger(maxPauses) ||
    Number(maxPauses) < 1 ||
    typeof settings.reason_required !== "boolean"
  ) {
    return null;
  }

  return {
    enabled: settings.enabled,
    max_days_per_pause: Number(maxDays),
    max_total_days_per_membership: Number(maxTotalDays),
    max_pauses_per_membership: Number(maxPauses),
    reason_required: settings.reason_required,
  };
}

export function addIsoDateDays(date: string, days: number): string {
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== date ||
    !Number.isSafeInteger(days)
  ) {
    throw new Error("A valid date is required.");
  }
  parsed.setUTCDate(parsed.getUTCDate() + days);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error("Date is outside the supported range.");
  }
  const result = parsed.toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result)) {
    throw new Error("Date is outside the supported range.");
  }
  return result;
}

export function differenceInIsoDays(startDate: string, endDate: string): number {
  const start = new Date(`${startDate}T00:00:00.000Z`);
  const end = new Date(`${endDate}T00:00:00.000Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(startDate) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(endDate) ||
    Number.isNaN(start.getTime()) ||
    Number.isNaN(end.getTime()) ||
    start.toISOString().slice(0, 10) !== startDate ||
    end.toISOString().slice(0, 10) !== endDate
  ) {
    throw new Error("Valid dates are required.");
  }
  return Math.round((end.getTime() - start.getTime()) / 86_400_000);
}
