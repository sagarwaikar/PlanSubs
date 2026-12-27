import { useState, type FormEvent } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Plus, Search, Eye, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import type { BusinessMemberRecord, BusinessPlanRecord } from "@shared/types/business";
import { apiRequest, ApiClientError } from "@/services/api-client";

export function BusinessMembersPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [addOpen, setAddOpen] = useState(false);

  const [form, setForm] = useState({
    fullName: "",
    phone: "",
    email: "",
    dateOfBirth: "",
    planId: "",
    paidAmount: 0,
    paymentMode: "upi" as "upi" | "cash" | "manual_qr",
    notes: "",
  });

  const { data: membersData, isLoading } = useQuery({
    queryKey: ["business-members", search, statusFilter],
    queryFn: () =>
      apiRequest<{ members: BusinessMemberRecord[] }>(
        `/api/business/members?search=${encodeURIComponent(search)}&status=${encodeURIComponent(statusFilter)}`
      ),
  });

  const { data: plansData } = useQuery({
    queryKey: ["business-plans"],
    queryFn: () => apiRequest<{ plans: BusinessPlanRecord[] }>("/api/business/plans"),
  });

  const createMutation = useMutation({
    mutationFn: (payload: typeof form) =>
      apiRequest("/api/business/members", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      toast.success("Member added successfully");
      setAddOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["business-members"] });
      void queryClient.invalidateQueries({ queryKey: ["business-dashboard"] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : "Could not add member");
    },
  });

  const archiveMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/api/business/members/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Member archived");
      void queryClient.invalidateQueries({ queryKey: ["business-members"] });
      void queryClient.invalidateQueries({ queryKey: ["business-dashboard"] });
    },
  });

  const plans = plansData?.plans || [];
  const members = membersData?.members || [];

  const openAddModal = () => {
    const firstPlan = plans[0];
    setForm({
      fullName: "",
      phone: "",
      email: "",
      dateOfBirth: "",
      planId: firstPlan?.id || "",
      paidAmount: firstPlan?.price || 0,
      paymentMode: "upi",
      notes: "",
    });
    setAddOpen(true);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    createMutation.mutate(form);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#18121F]">Members Directory</h1>
          <p className="text-sm text-[#716879]">
            Manage member profiles, plans, dates of birth, and pending balances.
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#581C87] px-4 text-xs font-semibold text-white hover:bg-[#3B0764] cursor-pointer"
        >
          <Plus className="h-4 w-4" /> Add Member
        </button>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#716879]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, phone, member code, plan..."
            className="h-10 w-full rounded-xl border border-[#EAE5EF] bg-white pl-9 pr-3 text-sm"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-10 rounded-xl border border-[#EAE5EF] bg-white px-3 text-sm"
        >
          <option value="all">All Statuses</option>
          <option value="active">Active</option>
          <option value="expiring_soon">Expiring Soon</option>
          <option value="expired">Expired</option>
        </select>
      </div>

      <div className="rounded-2xl border border-[#EAE5EF] bg-white overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[#EAE5EF] bg-[#FAFAFC] text-[11px] uppercase tracking-wider text-[#716879]">
            <tr>
              <th className="px-4 py-3 font-semibold">Member</th>
              <th className="px-4 py-3 font-semibold">Plan &amp; Expiry</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-4 py-3 font-semibold text-right">Pending Due</th>
              <th className="px-4 py-3 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EAE5EF]">
            {isLoading ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-xs text-[#716879]">
                  Loading members...
                </td>
              </tr>
            ) : members.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-xs text-[#716879]">
                  No members found.
                </td>
              </tr>
            ) : (
              members.map((m) => (
                <tr key={m.id} className="hover:bg-[#FAF7FC]/60">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-[#18121F]">{m.fullName}</div>
                    <div className="text-xs text-[#716879]">
                      {m.memberCode} · {m.phone}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="text-[#18121F]">{m.planName || "No plan"}</div>
                    <div className="text-xs text-[#716879]">Expires {m.endDate || "—"}</div>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        m.status === "active"
                          ? "bg-emerald-50 text-emerald-700"
                          : m.status === "expiring_soon"
                            ? "bg-amber-50 text-amber-700"
                            : "bg-rose-50 text-rose-700"
                      }`}
                    >
                      {m.status.replace("_", " ")}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums">
                    {m.balanceAmount > 0 ? (
                      <span className="text-rose-700">₹{m.balanceAmount.toLocaleString("en-IN")}</span>
                    ) : (
                      <span className="text-emerald-700">Cleared</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-2">
                      <Link
                        to={`/business/members/${m.id}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#EAE5EF] px-2.5 py-1.5 text-xs font-semibold text-[#18121F] hover:bg-[#FAF7FC]"
                      >
                        <Eye className="h-3.5 w-3.5" /> View
                      </Link>
                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm(`Archive ${m.fullName}?`)) {
                            archiveMutation.mutate(m.id);
                          }
                        }}
                        className="inline-flex items-center rounded-lg border border-[#EAE5EF] p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer"
                        aria-label={`Archive ${m.fullName}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {addOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-[#18121F]">Add New Member</h2>
              <button type="button" onClick={() => setAddOpen(false)}>
                <X className="h-5 w-5 text-[#716879]" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  required
                  placeholder="Full Name *"
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  className="h-10 rounded-xl border border-[#EAE5EF] px-3 text-sm"
                />
                <input
                  required
                  placeholder="Phone Number *"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className="h-10 rounded-xl border border-[#EAE5EF] px-3 text-sm"
                />
                <input
                  type="email"
                  placeholder="Email (Optional)"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="h-10 rounded-xl border border-[#EAE5EF] px-3 text-sm"
                />
                <input
                  type="date"
                  title="Date of Birth"
                  value={form.dateOfBirth}
                  onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
                  className="h-10 rounded-xl border border-[#EAE5EF] px-3 text-sm"
                />
                <select
                  required
                  value={form.planId}
                  onChange={(e) => {
                    const p = plans.find((x) => x.id === e.target.value);
                    setForm({ ...form, planId: e.target.value, paidAmount: p?.price || 0 });
                  }}
                  className="h-10 rounded-xl border border-[#EAE5EF] px-3 text-sm bg-white"
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — ₹{p.price} ({p.durationDays}d)
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={0}
                  required
                  placeholder="Amount Paid Now (₹)"
                  value={form.paidAmount}
                  onChange={(e) => setForm({ ...form, paidAmount: Number(e.target.value) })}
                  className="h-10 rounded-xl border border-[#EAE5EF] px-3 text-sm"
                />
              </div>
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
                  disabled={createMutation.isPending}
                  className="h-10 rounded-xl bg-[#581C87] px-4 text-xs font-semibold text-white cursor-pointer"
                >
                  {createMutation.isPending ? "Saving..." : "Save Member"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
