import type { MemberPayment, Membership } from "@/types";

export interface MemberFinancialTotals {
  totalMembershipAmount: number;
  totalPaid: number;
  totalPending: number;
}

export function calculateMemberFinancialTotals(
  memberships: ReadonlyArray<Pick<Membership, "final_amount">>,
  payments: ReadonlyArray<Pick<MemberPayment, "amount" | "status">>
): MemberFinancialTotals {
  const totalMembershipAmount = memberships.reduce(
    (sum, membership) => sum + membership.final_amount,
    0
  );
  const totalPaid = payments
    .filter((payment) => payment.status !== "refunded")
    .reduce((sum, payment) => sum + payment.amount, 0);

  return {
    totalMembershipAmount,
    totalPaid,
    totalPending: Math.max(0, totalMembershipAmount - totalPaid),
  };
}
