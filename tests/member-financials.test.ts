import { describe, expect, it } from "vitest";
import {
  calculateMemberFinancialTotals,
  calculateRenewalBalanceSummary,
  getMemberAuthoritativeFinancialTotals,
} from "@/lib/member-financials";
import type { MemberPayment, Membership } from "@/types";

function makeMembership(overrides: Partial<Membership>): Membership {
  return {
    id: overrides.id ?? "ms-1",
    business_id: overrides.business_id ?? "biz-1",
    member_id: overrides.member_id ?? "m-1",
    plan_id: overrides.plan_id ?? "plan-1",
    plan_name: overrides.plan_name ?? "Monthly",
    start_date: overrides.start_date ?? "2026-01-01",
    end_date: overrides.end_date ?? "2026-01-31",
    grace_until_date: overrides.grace_until_date ?? "2026-01-31",
    plan_fee: overrides.plan_fee ?? 3000,
    discount: overrides.discount ?? 0,
    final_amount: overrides.final_amount ?? 3000,
    paid_amount: overrides.paid_amount ?? 0,
    balance_amount: overrides.balance_amount ?? 0,
    status: overrides.status ?? "active",
    action_type: overrides.action_type ?? "initial",
    created_at: overrides.created_at ?? "2026-01-01T00:00:00Z",
  };
}

function makePayment(overrides: Partial<MemberPayment>): MemberPayment {
  return {
    id: overrides.id ?? "pay-1",
    business_id: overrides.business_id ?? "biz-1",
    membership_id: overrides.membership_id ?? "ms-1",
    member_id: overrides.member_id ?? "m-1",
    amount: overrides.amount ?? 0,
    payment_mode: overrides.payment_mode ?? "upi",
    transaction_ref: overrides.transaction_ref ?? "REF-1",
    status: overrides.status ?? "paid",
    paid_at: overrides.paid_at ?? "2026-01-01T00:00:00Z",
  };
}

describe("Member financial totals", () => {
  it("reconciles billed, paid, and pending amounts across membership terms", () => {
    const totals = calculateMemberFinancialTotals(
      [{ final_amount: 4500 }, { final_amount: 4200 }],
      [
        { amount: 3000, status: "partial" },
        { amount: 4200, status: "paid" },
        { amount: 300, status: "refunded" },
      ]
    );

    expect(totals).toEqual({
      totalMembershipAmount: 8700,
      totalPaid: 7200,
      totalPending: 1500,
    });
    expect(totals.totalMembershipAmount - totals.totalPaid).toBe(totals.totalPending);
  });

  it("does not show a negative pending balance for overpayment", () => {
    const totals = calculateMemberFinancialTotals(
      [{ final_amount: 4500 }],
      [{ amount: 4800, status: "paid" }]
    );

    expect(totals.totalPending).toBe(0);
  });

  it("includes multiple pending terms and falls back to current_membership when absent from list", () => {
    const current = makeMembership({
      id: "ms-current",
      final_amount: 2000,
      paid_amount: 500,
      balance_amount: 1500,
    });
    const older = makeMembership({
      id: "ms-old",
      final_amount: 1500,
      paid_amount: 1000,
      balance_amount: 500,
      status: "renewed",
    });

    const totals = getMemberAuthoritativeFinancialTotals(
      { id: "m-1", current_membership: current },
      [older, makeMembership({ id: "ms-other", member_id: "m-2", final_amount: 9999 })],
      [
        makePayment({ id: "p-1", membership_id: "ms-old", amount: 1000, status: "partial" }),
        makePayment({ id: "p-2", membership_id: "ms-current", amount: 500, status: "partial" }),
        makePayment({ id: "p-3", member_id: "m-2", amount: 9999, status: "paid" }),
      ]
    );

    expect(totals).toEqual({
      totalMembershipAmount: 3500,
      totalPaid: 1500,
      totalPending: 2000,
    });
  });

  it("calculates renewal popup totals for zero, unpaid, partial, and full payments", () => {
    expect(
      calculateRenewalBalanceSummary({
        previousOutstandingBalance: 1500,
        planPrice: 3000,
        discount: 0,
        paidAmount: 2000,
      })
    ).toEqual({
      previousOutstandingBalance: 1500,
      newRenewalCharge: 3000,
      totalPayable: 4500,
      amountPaidNow: 2000,
      remainingBalance: 2500,
      newTermRemainingBalance: 1000,
    });

    expect(
      calculateRenewalBalanceSummary({
        previousOutstandingBalance: 0,
        planPrice: 3000,
        discount: 500,
        paidAmount: 2500,
      })
    ).toEqual({
      previousOutstandingBalance: 0,
      newRenewalCharge: 2500,
      totalPayable: 2500,
      amountPaidNow: 2500,
      remainingBalance: 0,
      newTermRemainingBalance: 0,
    });

    expect(
      calculateRenewalBalanceSummary({
        previousOutstandingBalance: 1500,
        planPrice: 3000,
        discount: 0,
        paidAmount: 0,
      })
    ).toEqual({
      previousOutstandingBalance: 1500,
      newRenewalCharge: 3000,
      totalPayable: 4500,
      amountPaidNow: 0,
      remainingBalance: 4500,
      newTermRemainingBalance: 3000,
    });
  });
});
