import { useState, type FormEvent } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { toast } from "sonner";
import type { AdminBusinessRecord, AdminSaasPaymentRecord } from "@shared/types/admin";
import { apiRequest } from "@/services/api-client";

export function SuperAdminPaymentsPage() {
  const queryClient = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    businessId: "",
    planName: "Growth",
    amount: 1999,
    paymentMethod: "upi",
    referenceNo: "",
    notes: "",
  });

  const { data } = useQuery({
    queryKey: ["admin-payments"],
    queryFn: () => apiRequest<{ payments: AdminSaasPaymentRecord[] }>("/api/admin/payments"),
  });

  const { data: bizData } = useQuery({
    queryKey: ["admin-businesses-all"],
    queryFn: () => apiRequest<{ businesses: AdminBusinessRecord[] }>("/api/admin/businesses"),
  });

  const recordMutation = useMutation({
    mutationFn: (payload: typeof form) =>
      apiRequest("/api/admin/payments", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      toast.success("SaaS payment recorded");
      setModalOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["admin-payments"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] });
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    recordMutation.mutate(form);
  };

  const payments = data?.payments || [];
  const businesses = bizData?.businesses || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#18121F]">SaaS Payments</h1>
          <p className="text-sm text-[#716879]">
            Platform subscription fees paid by businesses to MemSubs.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setForm((prev) => ({ ...prev, businessId: businesses[0]?.id || "" }));
            setModalOpen(true);
          }}
          className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#581C87] px-4 text-xs font-semibold text-white hover:bg-[#3B0764] cursor-pointer"
        >
          <Plus className="h-4 w-4" /> Record SaaS Payment
        </button>
      </div>

      <div className="rounded-2xl border border-[#EAE5EF] bg-white overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[#EAE5EF] bg-[#FAFAFC] text-[11px] uppercase tracking-wider text-[#716879]">
            <tr>
              <th className="px-4 py-3 font-semibold">Invoice</th>
              <th className="px-4 py-3 font-semibold">Business</th>
              <th className="px-4 py-3 font-semibold">Plan</th>
              <th className="px-4 py-3 font-semibold">Method &amp; Ref</th>
              <th className="px-4 py-3 font-semibold text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EAE5EF]">
            {payments.map((p) => (
              <tr key={p.id}>
                <td className="px-4 py-3 font-mono text-xs text-[#581C87]">{p.invoiceNumber}</td>
                <td className="px-4 py-3 font-semibold text-[#18121F]">{p.businessName}</td>
                <td className="px-4 py-3 text-[#716879]">{p.planName}</td>
                <td className="px-4 py-3 text-xs text-[#716879]">
                  {p.paymentMethod.toUpperCase()} {p.referenceNo ? `· ${p.referenceNo}` : ""}
                </td>
                <td className="px-4 py-3 text-right font-bold tabular-nums text-emerald-700">
                  ₹{p.amount.toLocaleString("en-IN")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-[#18121F]">Record SaaS Payment</h2>
              <button type="button" onClick={() => setModalOpen(false)}>
                <X className="h-5 w-5 text-[#716879]" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-3">
              <select
                required
                value={form.businessId}
                onChange={(e) => setForm({ ...form, businessId: e.target.value })}
                className="h-10 w-full rounded-xl border border-[#EAE5EF] px-3 text-sm bg-white"
              >
                {businesses.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.businessCode})
                  </option>
                ))}
              </select>
              <input
                type="number"
                required
                min={1}
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })}
                placeholder="Amount (₹)"
                className="h-10 w-full rounded-xl border border-[#EAE5EF] px-3 text-sm"
              />
              <input
                placeholder="UTR / Reference No."
                value={form.referenceNo}
                onChange={(e) => setForm({ ...form, referenceNo: e.target.value })}
                className="h-10 w-full rounded-xl border border-[#EAE5EF] px-3 text-sm"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="h-10 rounded-xl border border-[#EAE5EF] px-4 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-10 rounded-xl bg-[#581C87] px-4 text-xs font-semibold text-white cursor-pointer"
                >
                  Save Payment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
