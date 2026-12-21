import type { Member, MemberPayment, Membership } from "@/types";

export interface MemberFinancialTotals {
  totalMembershipAmount: number;
  totalPaid: number;
  totalPending: number;
}

export interface RenewalBalanceSummary {
  previousOutstandingBalance: number;
  newRenewalCharge: number;
  totalPayable: number;
  amountPaidNow: number;
  remainingBalance: number;
  newTermRemainingBalance: number;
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

/**
 * Returns the authoritative financial totals for a single member using all
 * recorded memberships (falling back to current_membership if absent from the
 * list) and all non-refunded payments for that member.
 */
export function getMemberAuthoritativeFinancialTotals(
  member: Pick<Member, "id" | "current_membership">,
  memberships: ReadonlyArray<Membership>,
  payments: ReadonlyArray<MemberPayment>
): MemberFinancialTotals {
  const memberMemberships = memberships.filter((ms) => ms.member_id === member.id);
  if (
    member.current_membership &&
    !memberMemberships.some((ms) => ms.id === member.current_membership!.id)
  ) {
    memberMemberships.unshift(member.current_membership);
  }
  const memberPayments = payments.filter((p) => p.member_id === member.id);
  return calculateMemberFinancialTotals(memberMemberships, memberPayments);
}

/**
 * Calculates the display breakdown for the Renew Membership popup without
 * duplicating payment allocation or altering historical charges.
 */
export function calculateRenewalBalanceSummary(params: {
  previousOutstandingBalance: number;
  planPrice: number;
  discount: number;
  paidAmount: number;
}): RenewalBalanceSummary {
  const previousOutstandingBalance = Math.max(0, Number(params.previousOutstandingBalance) || 0);
  const newRenewalCharge = Math.max(
    0,
    (Number(params.planPrice) || 0) - Math.max(0, Number(params.discount) || 0)
  );
  const totalPayable = previousOutstandingBalance + newRenewalCharge;
  const amountPaidNow = Math.max(0, Number(params.paidAmount) || 0);
  const remainingBalance = Math.max(0, totalPayable - amountPaidNow);
  const newTermRemainingBalance = Math.max(
    0,
    newRenewalCharge - Math.min(amountPaidNow, newRenewalCharge)
  );

  return {
    previousOutstandingBalance,
    newRenewalCharge,
    totalPayable,
    amountPaidNow,
    remainingBalance,
    newTermRemainingBalance,
  };
}
