/**
 * Timezone-aware local date helper and leap-year-safe birthday matcher.
 */
export function getLocalDateInTimezone(date: Date = new Date(), timeZone = "Asia/Kolkata"): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const y = parts.find((p) => p.type === "year")?.value;
    const m = parts.find((p) => p.type === "month")?.value;
    const d = parts.find((p) => p.type === "day")?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fall back to UTC if timezone string is invalid
  }
  return date.toISOString().slice(0, 10);
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Matches member DOB against today's local date (YYYY-MM-DD).
 * Leap-year rule: Feb 29 birthdays are matched on Feb 28 in non-leap years.
 */
export function isBirthdayOnDate(dobIso: string | null | undefined, todayIso: string): boolean {
  if (!dobIso || dobIso.length < 10 || todayIso.length < 10) return false;
  const dobMonthDay = dobIso.slice(5, 10);
  const todayMonthDay = todayIso.slice(5, 10);

  if (dobMonthDay === todayMonthDay) return true;

  const year = Number(todayIso.slice(0, 4));
  if (dobMonthDay === "02-29" && !isLeapYear(year) && todayMonthDay === "02-28") {
    return true;
  }
  return false;
}
