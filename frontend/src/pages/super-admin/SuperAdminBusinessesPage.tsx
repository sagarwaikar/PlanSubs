import { useState, type FormEvent } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Plus, Search, Eye, PauseCircle, PlayCircle, X } from "lucide-react";
import { toast } from "sonner";
import type { AdminBusinessRecord } from "@shared/types/admin";
import { apiRequest, ApiClientError } from "@/services/api-client";

export function SuperAdminBusinessesPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [createOpen, setCreateOpen] = useState(false);

  const [form, setForm] = useState({
    name: "",
    ownerName: "",
    category: "gym",
    phone: "",
    email: "",
    subscriptionPlan: "Starter",
    adminUsername: "",
    adminPassword: "",
  });

  const { data, isLoading } = useQuery({
    queryKey: ["admin-businesses", search, statusFilter],
    queryFn: () =>
      apiRequest<{ businesses: AdminBusinessRecord[] }>(
        `/api/admin/businesses?search=${encodeURIComponent(search)}&status=${encodeURIComponent(statusFilter)}`
      ),
  });

  const createMutation = useMutation({
    mutationFn: (payload: typeof form) =>
      apiRequest<{ business: AdminBusinessRecord }>("/api/admin/businesses", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      toast.success("Business created successfully");
      setCreateOpen(false);
      setForm({
        name: "",
        ownerName: "",
        category: "gym",
        phone: "",
        email: "",
        subscriptionPlan: "Starter",
        adminUsername: "",
        adminPassword: "",
      });
      void queryClient.invalidateQueries({ queryKey: ["admin-businesses"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : "Failed to create business");
    },
  });

  const toggleStatusMutation = useMutation({
    mutationFn: ({ id, nextStatus }: { id: string; nextStatus: "active" | "suspended" }) =>
      apiRequest(`/api/admin/businesses/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ accountStatus: nextStatus }),
      }),
    onSuccess: () => {
      toast.success("Business status updated");
      void queryClient.invalidateQueries({ queryKey: ["admin-businesses"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] });
    },
  });

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    createMutation.mutate(form);
  };

  const businesses = data?.businesses || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#18121F]">Businesses</h1>
          <p className="text-sm text-[#716879]">
            Onboard tenants, manage capacities, and control Feature Access.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[#581C87] px-4 text-xs font-semibold text-white hover:bg-[#3B0764] transition cursor-pointer"
        >
          <Plus className="h-4 w-4" /> Add Business
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#716879]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by business name, owner, code, phone..."
            className="h-10 w-full rounded-xl border border-[#EAE5EF] bg-white pl-9 pr-3 text-sm focus:border-[#581C87] focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-10 rounded-xl border border-[#EAE5EF] bg-white px-3 text-sm text-[#18121F]"
        >
          <option value="all">All Statuses</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
        </select>
      </div>

      {/* Table */}
      <div className="rounded-2xl border border-[#EAE5EF] bg-white overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[#EAE5EF] bg-[#FAFAFC] text-[11px] uppercase tracking-wider text-[#716879]">
            <tr>
              <th className="px-4 py-3 font-semibold">Business</th>
              <th className="px-4 py-3 font-semibold">Owner &amp; Contact</th>
              <th className="px-4 py-3 font-semibold">Plan</th>
              <th className="px-4 py-3 font-semibold">Capacity</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-4 py-3 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EAE5EF]">
            {isLoading ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-xs text-[#716879]">
                  Loading businesses...
                </td>
              </tr>
            ) : businesses.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-xs text-[#716879]">
                  No businesses match the current filter.
                </td>
              </tr>
            ) : (
              businesses.map((biz) => (
                <tr key={biz.id} className="hover:bg-[#FAF7FC]/60">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-[#18121F]">{biz.name}</div>
                    <div className="text-xs text-[#716879]">
                      {biz.businessCode} · {biz.category}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="text-[#18121F]">{biz.ownerName}</div>
                    <div className="text-xs text-[#716879]">{biz.phone}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-[#18121F]">{biz.subscriptionPlan}</div>
                    <div className="text-xs text-[#716879]">
                      Ends {biz.subscriptionEndDate || "—"}
                    </div>
                  </td>
                  <td className="px-4 py-3 tabular-nums">
                    {biz.memberCount} / {biz.memberLimit ?? "∞"}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        biz.accountStatus === "active"
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-rose-50 text-rose-700"
                      }`}
                    >
                      {biz.accountStatus}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-2">
                      <Link
                        to={`/super-admin/businesses/${biz.id}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#EAE5EF] px-2.5 py-1.5 text-xs font-semibold text-[#18121F] hover:bg-[#FAF7FC]"
                      >
                        <Eye className="h-3.5 w-3.5" /> Details
                      </Link>
                      <button
                        type="button"
                        onClick={() =>
                          toggleStatusMutation.mutate({
                            id: biz.id,
                            nextStatus: biz.accountStatus === "active" ? "suspended" : "active",
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-[#EAE5EF] px-2.5 py-1.5 text-xs font-semibold text-[#716879] hover:text-[#18121F] cursor-pointer"
                      >
                        {biz.accountStatus === "active" ? (
                          <>
                            <PauseCircle className="h-3.5 w-3.5 text-rose-600" /> Suspend
                          </>
                        ) : (
                          <>
                            <PlayCircle className="h-3.5 w-3.5 text-emerald-600" /> Reactivate
                          </>
                        )}
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Create Business Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-[#18121F]">Onboard New Business</h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-lg p-1 text-[#716879] hover:bg-[#FAF7FC]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  required
                  placeholder="Business Name *"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="h-10 rounded-xl border border-[#EAE5EF] px-3 text-sm"
                />
                <input
                  required
                  placeholder="Owner Name *"
                  value={form.ownerName}
                  onChange={(e) => setForm({ ...form, ownerName: e.target.value })}
                  className="h-10 rounded-xl border border-[#EAE5EF] px-3 text-sm"
                />
                <select
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  className="h-10 rounded-xl border border-[#EAE5EF] px-3 text-sm bg-white"
                >
                  <option value="gym">Gym &amp; Fitness</option>
                  <option value="coaching">Coaching &amp; Tuition</option>
                  <option value="library">Library &amp; Study Hall</option>
                  <option value="studio">Yoga / Dance Studio</option>
                  <option value="sports">Sports Academy</option>
                </select>
                <input
                  required
                  placeholder="Phone *"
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
                <select
                  value={form.subscriptionPlan}
                  onChange={(e) => setForm({ ...form, subscriptionPlan: e.target.value })}
                  className="h-10 rounded-xl border border-[#EAE5EF] px-3 text-sm bg-white"
                >
                  <option value="Starter">Starter</option>
                  <option value="Growth">Growth</option>
                  <option value="Pro Annual">Pro Annual</option>
                </select>
                <input
                  required
                  placeholder="Admin Username *"
                  value={form.adminUsername}
                  onChange={(e) => setForm({ ...form, adminUsername: e.target.value })}
                  className="h-10 rounded-xl border border-[#EAE5EF] px-3 text-sm"
                />
                <input
                  required
                  type="password"
                  minLength={8}
                  placeholder="Initial Password (min 8) *"
                  value={form.adminPassword}
                  onChange={(e) => setForm({ ...form, adminPassword: e.target.value })}
                  className="h-10 rounded-xl border border-[#EAE5EF] px-3 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="h-10 rounded-xl border border-[#EAE5EF] px-4 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createMutation.isPending}
                  className="h-10 rounded-xl bg-[#581C87] px-4 text-xs font-semibold text-white hover:bg-[#3B0764] cursor-pointer"
                >
                  {createMutation.isPending ? "Creating..." : "Create Business"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
