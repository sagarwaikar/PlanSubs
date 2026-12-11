"use client";

import React from "react";
import { AlertTriangle, ShieldAlert } from "lucide-react";
import type { MemberCapacitySummary } from "@/types";

export function MemberCapacityBanner({
  capacity,
}: {
  capacity: MemberCapacitySummary | null | undefined;
}) {
  if (!capacity || capacity.is_unlimited || capacity.status === "unavailable" || capacity.member_limit === null) {
    return null;
  }

  if (capacity.status === "exceeded" || capacity.status === "limit_reached") {
    return (
      <div
        role="alert"
        className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900"
      >
        <ShieldAlert className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
        <div>
          <div className="font-semibold">
            Member Capacity Reached ({capacity.member_count} / {capacity.member_limit} Members · {capacity.usage_percent}% Used)
          </div>
          <p className="mt-0.5 text-rose-800">
            This business has reached its member capacity limit. New member additions are disabled, while existing members, renewals, and payments continue normally. Contact the platform administrator to upgrade capacity.
          </p>
        </div>
      </div>
    );
  }

  if (capacity.status === "upgrade_90") {
    return (
      <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
        <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
        <div>
          <div className="font-semibold">
            Upgrade Reminder ({capacity.member_count} / {capacity.member_limit} Members · {capacity.usage_percent}% Used)
          </div>
          <p className="mt-0.5 text-amber-800">
            Only {capacity.remaining} member slot(s) remaining. Contact the platform administrator soon to upgrade your package capacity.
          </p>
        </div>
      </div>
    );
  }

  if (capacity.status === "warning_80") {
    return (
      <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900">
        <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
        <div>
          <div className="font-semibold">
            Approaching Member Capacity ({capacity.member_count} / {capacity.member_limit} Members · {capacity.usage_percent}% Used)
          </div>
          <p className="mt-0.5 text-amber-800">
            {capacity.remaining} member slot(s) remaining on your current plan.
          </p>
        </div>
      </div>
    );
  }

  return null;
}
