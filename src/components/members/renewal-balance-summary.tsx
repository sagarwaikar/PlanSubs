"use client";

import React from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { calculateRenewalBalanceSummary } from "@/lib/member-financials";
import { formatCurrency } from "@/lib/utils";

export interface RenewalBalanceSummaryProps {
  mode: "loading" | "database" | "local" | "error";
  error?: string | null;
  onRetry?: () => void;
  previousOutstandingBalance: number;
  planPrice: number;
  discount: number;
  paidAmount: number;
}

export function RenewalBalanceSummary({
  mode,
  error,
  onRetry,
  previousOutstandingBalance,
  planPrice,
  discount,
  paidAmount,
}: RenewalBalanceSummaryProps) {
  if (mode === "loading") {
    return (
      <div
        role="status"
        className="flex items-center gap-2 rounded-lg border border-[#EAE5EF] bg-[#FAFAFC] px-3 py-2.5 text-xs text-[#5F5768]"
      >
        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#581C87]" />
        <span>Loading previous outstanding balance…</span>
      </div>
    );
  }

  if (mode === "error" || error) {
    return (
      <div
        role="alert"
        className="flex items-start justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800"
      >
        <div className="flex items-start gap-2">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
          <span>
            {error || "Could not load the member's previous outstanding balance. Please retry before renewing."}
          </span>
        </div>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="shrink-0 font-semibold text-rose-900 underline hover:no-underline cursor-pointer"
          >
            Retry
          </button>
        )}
      </div>
    );
  }

  const summary = calculateRenewalBalanceSummary({
    previousOutstandingBalance,
    planPrice,
    discount,
    paidAmount,
  });

  return (
    <div className="rounded-lg border border-[#EAE5EF] bg-[#FAFAFC] p-3 text-xs space-y-1.5">
      <div className="flex items-center justify-between text-[#5F5768]">
        <span>Previous Outstanding Balance</span>
        <strong
          className={
            summary.previousOutstandingBalance > 0
              ? "text-rose-700 tabular-nums"
              : "text-emerald-700 tabular-nums"
          }
        >
          {formatCurrency(summary.previousOutstandingBalance)}
        </strong>
      </div>
      <div className="flex items-center justify-between text-[#5F5768]">
        <span>New Renewal Charge</span>
        <strong className="text-[#18121F] tabular-nums">
          {formatCurrency(summary.newRenewalCharge)}
        </strong>
      </div>
      <div className="flex items-center justify-between border-t border-[#EAE5EF] pt-1.5 font-semibold text-[#18121F]">
        <span>Total Payable</span>
        <span className="tabular-nums">{formatCurrency(summary.totalPayable)}</span>
      </div>
      <div className="flex items-center justify-between text-[#5F5768]">
        <span>Amount Paid Now</span>
        <span className="font-medium text-emerald-700 tabular-nums">
          {formatCurrency(summary.amountPaidNow)}
        </span>
      </div>
      <div className="flex items-center justify-between border-t border-[#EAE5EF] pt-1.5">
        <span className="font-semibold text-[#18121F]">Remaining Balance</span>
        <strong
          className={
            summary.remainingBalance > 0
              ? "text-rose-700 tabular-nums"
              : "text-emerald-700 tabular-nums"
          }
        >
          {formatCurrency(summary.remainingBalance)}
        </strong>
      </div>
      {summary.previousOutstandingBalance > 0 && (
        <p className="pt-1 text-[11px] leading-snug text-[#5F5768]">
          Payment entered here is applied to the new renewal term. Previous dues of{" "}
          <strong className="text-[#18121F]">
            {formatCurrency(summary.previousOutstandingBalance)}
          </strong>{" "}
          remain preserved on their original term(s) and can be collected from Payments.
        </p>
      )}
    </div>
  );
}
