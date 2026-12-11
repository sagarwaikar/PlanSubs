import { describe, expect, it } from "vitest";
import {
  addCalendarDaysToIsoDate,
  differenceInIsoCalendarDays,
  normalizeGracePeriodDays,
  resolveCurrentMembershipStatus,
} from "@/lib/membership-grace-period";
import type { Member, Membership } from "@/types";

const activeMemberStatus: Member["status"] = "active";
const membership: Membership = {
  id: "membership-1",
  business_id: "business-1",
  member_id: "member-1",
  plan_id: "plan-1",
  plan_name: "Monthly",
  start_date: "2026-01-01",
  end_date: "2026-12-10",
  grace_until_date: "2026-12-13",
  plan_fee: 100,
  discount: 0,
  final_amount: 100,
  paid_amount: 100,
  balance_amount: 0,
  status: "active",
  action_type: "initial",
  data_source: "manual",
  created_at: "2026-01-01T10:00:00.000Z",
};

describe("Grace Period membership rules", () => {
  it("only grants grace to cycles created after activation and keeps the configured end date inclusive", () => {
    const resolve = (today: string, createdAt = membership.created_at) =>
      resolveCurrentMembershipStatus({
        memberStatus: activeMemberStatus,
        membership: { ...membership, created_at: createdAt },
        today,
        gracePeriodEnabled: true,
        gracePeriodEnabledAt: "2026-01-01T00:00:00.000Z",
      });

    expect(resolve("2026-12-11")).toBe("grace_period");
    expect(resolve("2026-12-13")).toBe("grace_period");
    expect(resolve("2026-12-14")).toBe("expired");
    expect(resolve("2026-12-11", "2025-12-31T23:59:59.000Z")).toBe("expired");
  });

  it("does not apply grace when disabled or to imported historical memberships", () => {
    expect(
      resolveCurrentMembershipStatus({
        memberStatus: activeMemberStatus,
        membership,
        today: "2026-12-11",
        gracePeriodEnabled: false,
        gracePeriodEnabledAt: "2026-01-01T00:00:00.000Z",
      })
    ).toBe("expired");

    expect(
      resolveCurrentMembershipStatus({
        memberStatus: activeMemberStatus,
        membership: { ...membership, data_source: "import" },
        today: "2026-12-11",
        gracePeriodEnabled: true,
        gracePeriodEnabledAt: "2025-01-01T00:00:00.000Z",
      })
    ).toBe("expired");
  });

  it("preserves pause and active-date status rules", () => {
    expect(
      resolveCurrentMembershipStatus({
        memberStatus: "paused",
        membership,
        today: "2026-12-11",
        gracePeriodEnabled: true,
        gracePeriodEnabledAt: "2025-01-01T00:00:00.000Z",
      })
    ).toBe("paused");

    expect(
      resolveCurrentMembershipStatus({
        memberStatus: activeMemberStatus,
        membership: { ...membership, end_date: "2026-12-21" },
        today: "2026-12-13",
        gracePeriodEnabled: true,
        gracePeriodEnabledAt: "2025-01-01T00:00:00.000Z",
      })
    ).toBe("active");
  });

  it("validates duration and uses calendar-day arithmetic across month and leap-year boundaries", () => {
    expect(normalizeGracePeriodDays(1)).toBe(1);
    expect(normalizeGracePeriodDays(90)).toBe(90);
    expect(normalizeGracePeriodDays(0)).toBeNull();
    expect(normalizeGracePeriodDays(1.5)).toBeNull();
    expect(normalizeGracePeriodDays(91)).toBeNull();
    expect(addCalendarDaysToIsoDate("2024-02-28", 1)).toBe("2024-02-29");
    expect(addCalendarDaysToIsoDate("2026-12-31", 3)).toBe("2027-01-03");
    expect(differenceInIsoCalendarDays("2026-12-10", "2026-12-13")).toBe(3);
    expect(() => addCalendarDaysToIsoDate("2026-02-30", 1)).toThrow();
  });
});
