import type { Member, Membership } from "@/types";

export const DEFAULT_GRACE_PERIOD_DAYS = 3;
export const MIN_GRACE_PERIOD_DAYS = 1;
export const MAX_GRACE_PERIOD_DAYS = 90;

export function normalizeGracePeriodDays(value: unknown): number | null {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < MIN_GRACE_PERIOD_DAYS ||
    value > MAX_GRACE_PERIOD_DAYS
  ) {
    return null;
  }
  return value;
}

export function addCalendarDaysToIsoDate(date: string, days: number): string {
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== date ||
    !Number.isSafeInteger(days) ||
    days < 0
  ) {
    throw new Error("A valid date and non-negative day count are required.");
  }
  parsed.setUTCDate(parsed.getUTCDate() + days);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error("Date is outside the supported range.");
  }
  return parsed.toISOString().slice(0, 10);
}

export function differenceInIsoCalendarDays(startDate: string, endDate: string): number {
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
    throw new Error("Valid calendar dates are required.");
  }
  return Math.round((end.getTime() - start.getTime()) / 86_400_000);
}

function isValidIsoCalendarDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

function isEligibleForGracePeriod(
  membership: Pick<
    Membership,
    "created_at" | "data_source" | "end_date" | "grace_until_date" | "start_date" | "status"
  >,
  gracePeriodEnabled: boolean,
  gracePeriodEnabledAt?: string | null
): boolean {
  if (!gracePeriodEnabled || membership.data_source === "import" || !gracePeriodEnabledAt) {
    return false;
  }
  const createdAt = Date.parse(membership.created_at);
  const enabledAt = Date.parse(gracePeriodEnabledAt);
  return Number.isFinite(createdAt) && Number.isFinite(enabledAt) && createdAt >= enabledAt;
}

export function resolveCurrentMembershipStatus({
  memberStatus,
  membership,
  today,
  gracePeriodEnabled,
  gracePeriodEnabledAt,
}: {
  memberStatus: Member["status"];
  membership:
    | Pick<
        Membership,
        "created_at" | "data_source" | "end_date" | "grace_until_date" | "start_date" | "status"
      >
    | undefined;
  today: string;
  gracePeriodEnabled: boolean;
  gracePeriodEnabledAt?: string | null;
}): Member["status"] {
  if (memberStatus === "paused" || memberStatus === "inactive") {
    return memberStatus;
  }
  if (!membership) return memberStatus === "grace_period" ? "expired" : memberStatus;
  if (membership.status === "paused") return "paused";

  if (
    !isValidIsoCalendarDate(membership.start_date) ||
    !isValidIsoCalendarDate(membership.end_date) ||
    !isValidIsoCalendarDate(today)
  ) {
    return memberStatus;
  }

  if (membership.start_date > today) return "upcoming";
  if (membership.end_date < today) {
    if (
      isEligibleForGracePeriod(membership, gracePeriodEnabled, gracePeriodEnabledAt) &&
      isValidIsoCalendarDate(membership.grace_until_date) &&
      membership.grace_until_date >= today
    ) {
      return "grace_period";
    }
    return "expired";
  }

  if (differenceInIsoCalendarDays(today, membership.end_date) <= 7) {
    return "expiring_soon";
  }
  return "active";
}
