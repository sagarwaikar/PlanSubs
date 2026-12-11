import { describe, expect, it } from "vitest";
import { calculateMemberFinancialTotals } from "@/lib/member-financials";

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
});
