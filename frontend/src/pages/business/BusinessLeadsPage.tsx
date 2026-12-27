import { useState, type FormEvent } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, MessageSquare, UserCheck, X } from "lucide-react";
import { toast } from "sonner";
import type { BusinessLeadRecord, BusinessPlanRecord } from "@shared/types/business";
import { apiRequest, ApiClientError } from "@/services/api-client";

export function BusinessLeadsPage() {
  const queryClient = useQueryClient();
  const [addOpen, setAddOpen] = useState(false);
  const [convertLead, setConvertLead] = useState<BusinessLeadRecord | null>(null);
  const [convertPlanId, setConvertPlanId] = useState("");
  const [convertPaid, setConvertPaid] = useState(0);

  const [form, setForm] = useState({
    fullName: "",
    phone: "",
    source: "walk_in" as BusinessLeadRecord["source"],
    notes: "",
  });

  const { data } = useQuery({
    queryKey: ["business-leads"],
    queryFn: () => apiRequest<{ leads: BusinessLeadRecord[] }>("/api/business/leads"),
  });

  const { data: plansData } = useQuery({
    queryKey: ["business-plans"],
    queryFn: () => apiRequest<{ plans: BusinessPlanRecord[] }>("/api/business/plans"),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiRequest("/api/business/leads", {
        method: "POST",
        body: JSON.stringify(form),
      }),
    onSuccess: () => {
      toast.success("Lead added");
      setAddOpen(false);
      setForm({ fullName: "", phone: "", source: "walk_in", notes: "" });
      void queryClient.invalidateQueries({ queryKey: ["business-leads"] });
      void queryClient.invalidateQueries({ queryKey: ["business-dashboard"] });
    },
  });

  const convertMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/business/leads/${convertLead!.id}/convert`, {
        method: "POST",
        body: JSON.stringify({
          planId: convertPlanId,
          paidAmount: convertPaid,
          paymentMode: "upi",
        }),
      }),
    onSuccess: () => {
      toast.success("Lead converted to Member!");
      setConvertLead(null);
      void queryClient.invalidateQueries({ queryKey: ["business-leads"] });
      void queryClient.invalidateQueries({ queryKey: ["business-members"] });
      void queryClient.invalidateQueries({ queryKey: ["business-dashboard"] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : "Conversion failed");
    },
  });

  const leads = data?.leads || [];
  const plans = plansData?.plans || [];

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    createMutation.mutate();
  };

  const handleConvert = (e: FormEvent) => {
    e.preventDefault();
    convertMutation.mutate();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#18121F]">Leads &amp; Inquiries</h1>
          <p className="text-sm text-[#716879]">
            Track walk-ins, WhatsApp inquiries, and Public Website enquiries in one pipeline.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setAddOpen(true)}
          className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#581C87] px-4 text-xs font-semibold text-white hover:bg-[#3B0764] cursor-pointer"
        >
          <Plus className="h-4 w-4" /> Add Lead
        </button>
      </div>

      <div className="rounded-2xl border border-[#EAE5EF] bg-white overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[#EAE5EF] bg-[#FAFAFC] text-[11px] uppercase tracking-wider text-[#716879]">
            <tr>
              <th className="px-4 py-3 font-semibold">Lead</th>
              <th className="px-4 py-3 font-semibold">Source</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-4 py-3 font-semibold">Notes</th>
              <th className="px-4 py-3 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EAE5EF]">
            {leads.map((l) => (
              <tr key={l.id}>
                <td className="px-4 py-3">
                  <div className="font-semibold text-[#18121F]">{l.fullName}</div>
                  <div className="text-xs text-[#716879]">{l.phone}</div>
                </td>
                <td className="px-4 py-3 text-xs capitalize text-[#716879]">
                  {l.source.replace("_", " ")}
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      l.status === "converted"
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-[#581C87]/10 text-[#581C87]"
                    }`}
                  >
                    {l.status.replace("_", " ")}
                  </span>
                </td>
                <td className="px-4 py-3 text-xs text-[#716879] max-w-xs truncate">
                  {l.notes || "—"}
                </td>
                <td className="px-4 py-3 text-right">
                  <div className="inline-flex items-center gap-2">
                    <a
                      href={`https://wa.me/91${l.phone.replace(/\D/g, "").slice(-10)}?text=${encodeURIComponent(
                        `Hi ${l.fullName}, thank you for enquiring with us!`
                      )}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700"
                    >
                      <MessageSquare className="h-3.5 w-3.5" /> WhatsApp
                    </a>
                    {l.status !== "converted" && (
                      <button
                        type="button"
                        onClick={() => {
                          setConvertLead(l);
                          const p = plans[0];
                          setConvertPlanId(p?.id || "");
                          setConvertPaid(p?.price || 0);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#581C87] px-2.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
                      >
                        <UserCheck className="h-3.5 w-3.5" /> Convert
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {addOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-[#18121F]">Add Lead</h2>
              <button type="button" onClick={() => setAddOpen(false)}>
                <X className="h-5 w-5 text-[#716879]" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-3">
              <input
                required
                placeholder="Full Name *"
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                className="h-10 w-full rounded-xl border border-[#EAE5EF] px-3 text-sm"
              />
              <input
                required
                placeholder="Phone *"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="h-10 w-full rounded-xl border border-[#EAE5EF] px-3 text-sm"
              />
              <select
                value={form.source}
                onChange={(e) =>
                  setForm({ ...form, source: e.target.value as BusinessLeadRecord["source"] })
                }
                className="h-10 w-full rounded-xl border border-[#EAE5EF] px-3 text-sm bg-white"
              >
                <option value="walk_in">Walk-in</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="phone_call">Phone Call</option>
                <option value="referral">Referral</option>
                <option value="social_media">Social Media</option>
                <option value="public_website">Public Website</option>
                <option value="other">Other</option>
              </select>
              <input
                placeholder="Notes"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className="h-10 w-full rounded-xl border border-[#EAE5EF] px-3 text-sm"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddOpen(false)}
                  className="h-10 rounded-xl border border-[#EAE5EF] px-4 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-10 rounded-xl bg-[#581C87] px-4 text-xs font-semibold text-white cursor-pointer"
                >
                  Save Lead
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {convertLead && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-[#18121F]">
                Convert {convertLead.fullName} to Member
              </h2>
              <button type="button" onClick={() => setConvertLead(null)}>
                <X className="h-5 w-5 text-[#716879]" />
              </button>
            </div>
            <form onSubmit={handleConvert} className="space-y-3">
              <select
                required
                value={convertPlanId}
                onChange={(e) => {
                  const p = plans.find((x) => x.id === e.target.value);
                  setConvertPlanId(e.target.value);
                  setConvertPaid(p?.price || 0);
                }}
                className="h-10 w-full rounded-xl border border-[#EAE5EF] px-3 text-sm bg-white"
              >
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — ₹{p.price}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={0}
                value={convertPaid}
                onChange={(e) => setConvertPaid(Number(e.target.value))}
                placeholder="Initial Payment (₹)"
                className="h-10 w-full rounded-xl border border-[#EAE5EF] px-3 text-sm"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setConvertLead(null)}
                  className="h-10 rounded-xl border border-[#EAE5EF] px-4 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-10 rounded-xl bg-[#581C87] px-4 text-xs font-semibold text-white cursor-pointer"
                >
                  Confirm Conversion
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
