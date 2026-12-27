import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import type { AdminSaasRenewalRecord } from "@shared/types/admin";
import { apiRequest } from "@/services/api-client";

export function SuperAdminRenewalsPage() {
  const queryClient = useQueryClient();

  const { data } = useQuery({
    queryKey: ["admin-renewals"],
    queryFn: () => apiRequest<{ renewals: AdminSaasRenewalRecord[] }>("/api/admin/renewals"),
  });

  const renewMutation = useMutation({
    mutationFn: (r: AdminSaasRenewalRecord) =>
      apiRequest("/api/admin/renewals", {
        method: "POST",
        body: JSON.stringify({
          businessId: r.businessId,
          planName: r.planName,
          durationDays: 30,
          billingAmount: r.billingAmount,
        }),
      }),
    onSuccess: () => {
      toast.success("Business subscription renewed for 30 days");
      void queryClient.invalidateQueries({ queryKey: ["admin-renewals"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] });
    },
  });

  const renewals = data?.renewals || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#18121F]">SaaS Renewals</h1>
        <p className="text-sm text-[#716879]">
          Track expiring business subscriptions and extend plans without deleting business data.
        </p>
      </div>

      <div className="rounded-2xl border border-[#EAE5EF] bg-white overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[#EAE5EF] bg-[#FAFAFC] text-[11px] uppercase tracking-wider text-[#716879]">
            <tr>
              <th className="px-4 py-3 font-semibold">Business</th>
              <th className="px-4 py-3 font-semibold">Plan</th>
              <th className="px-4 py-3 font-semibold">Period End</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-4 py-3 font-semibold text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EAE5EF]">
            {renewals.map((r) => (
              <tr key={r.id}>
                <td className="px-4 py-3">
                  <div className="font-semibold text-[#18121F]">{r.businessName}</div>
                  <div className="text-xs text-[#716879]">{r.businessCode}</div>
                </td>
                <td className="px-4 py-3">{r.planName}</td>
                <td className="px-4 py-3 tabular-nums">
                  {r.currentPeriodEnd}{" "}
                  <span className="text-xs text-[#716879]">
                    ({r.daysRemaining >= 0 ? `${r.daysRemaining}d left` : `${Math.abs(r.daysRemaining)}d overdue`})
                  </span>
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      r.daysRemaining < 0
                        ? "bg-rose-50 text-rose-700"
                        : r.daysRemaining <= 7
                          ? "bg-amber-50 text-amber-700"
                          : "bg-emerald-50 text-emerald-700"
                    }`}
                  >
                    {r.daysRemaining < 0 ? "Expired" : r.daysRemaining <= 7 ? "Expiring Soon" : "Active"}
                  </span>
                </td>
                <td className="px-4 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => renewMutation.mutate(r)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#581C87] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#3B0764] cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Renew +30d
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
