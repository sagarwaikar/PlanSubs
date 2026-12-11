import { describe, expect, it } from "vitest";
import {
  DEFAULT_MEMBERSHIP_PAUSE_SETTINGS,
  addIsoDateDays,
  differenceInIsoDays,
  normalizeMembershipPauseSettings,
} from "@/lib/membership-pause";

describe("Membership Pause date rules", () => {
  it("counts the resume date as the first active day", () => {
    expect(differenceInIsoDays("2026-03-01", "2026-03-05")).toBe(4);
    expect(differenceInIsoDays("2026-03-01", "2026-03-01")).toBe(0);
    expect(addIsoDateDays("2024-02-28", 1)).toBe("2024-02-29");
  });

  it("supports early, expected, and late resume day calculations", () => {
    expect(differenceInIsoDays("2026-12-10", "2026-12-20")).toBe(10);
    expect(differenceInIsoDays("2026-12-10", "2026-12-22")).toBe(12);
    expect(addIsoDateDays("2026-12-31", 12)).toBe("2027-01-12");
  });

  it("rejects malformed or impossible calendar dates", () => {
    expect(() => differenceInIsoDays("2026-02-30", "2026-03-01")).toThrow(
      "Valid dates are required."
    );
    expect(() => addIsoDateDays("2026-02-30", 1)).toThrow("A valid date is required.");
    expect(() => addIsoDateDays("9999-12-31", 1)).toThrow(
      "Date is outside the supported range."
    );
  });
});

describe("Membership Pause settings", () => {
  it("uses safe disabled defaults", () => {
    expect(DEFAULT_MEMBERSHIP_PAUSE_SETTINGS).toEqual({
      enabled: false,
      max_days_per_pause: 30,
      max_total_days_per_membership: 60,
      max_pauses_per_membership: 2,
      reason_required: true,
    });
  });

  it("accepts configured limits without arbitrary policy ceilings", () => {
    expect(
      normalizeMembershipPauseSettings({
        enabled: true,
        max_days_per_pause: 14,
        max_total_days_per_membership: 30,
        max_pauses_per_membership: 2,
        reason_required: false,
      })
    ).toEqual({
      enabled: true,
      max_days_per_pause: 14,
      max_total_days_per_membership: 30,
      max_pauses_per_membership: 2,
      reason_required: false,
    });

    expect(
      normalizeMembershipPauseSettings({
        enabled: true,
        max_days_per_pause: 500,
        max_total_days_per_membership: 1200,
        max_pauses_per_membership: 25,
        reason_required: true,
      })
    ).toEqual({
      enabled: true,
      max_days_per_pause: 500,
      max_total_days_per_membership: 1200,
      max_pauses_per_membership: 25,
      reason_required: true,
    });

    expect(
      normalizeMembershipPauseSettings({
        ...DEFAULT_MEMBERSHIP_PAUSE_SETTINGS,
        max_total_days_per_membership: 10,
      })
    ).toBeNull();
    expect(
      normalizeMembershipPauseSettings({
        ...DEFAULT_MEMBERSHIP_PAUSE_SETTINGS,
        max_pauses_per_membership: Number.MAX_SAFE_INTEGER + 1,
      })
    ).toBeNull();
  });
});
