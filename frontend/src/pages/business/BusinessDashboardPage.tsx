import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Users, CheckCircle2, Clock, AlertTriangle, UserPlus, Wallet, Plus } from "lucide-react";
import type { BusinessDashboardResponse } from "@shared/types/business";
import { apiRequest } from "@/services/api-client";

const inr = (n: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(n);

export function BusinessDashboardPage() {
  const { data, isLoading } = useQuery({
    queryKey: ["business-dashboard"],
    queryFn: () => apiRequest<BusinessDashboardResponse>("/api/business/dashboard"),
  });

  if (isLoading || !data) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {[1, 2, 3, 4, 5, 6].map((i) => (
          <div key={i} className="h-28 rounded-2xl border border-[#EAE5EF] bg-white animate-pulse" />
        ))}
      </div>
    );
  }

  const { kpis } = data;
  const maxCol = Math.max(1, ...data.charts.recentCollections.map((c) => c.value));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#18121F]">Dashboard</h1>
          <p className="text-sm text-[#716879]">
            Live overview of members, renewals, leads, and pending collections.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/business/leads"
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[#EAE5EF] bg-white px-3.5 text-xs font-semibold text-[#18121F] hover:bg-[#FAF7FC]"
          >
            <UserPlus className="h-4 w-4 text-[#581C87]" /> Leads
          </Link>
          <Link
            to="/business/members"
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#581C87] px-4 text-xs font-semibold text-white hover:bg-[#3B0764]"
          >
            <Plus className="h-4 w-4" /> Manage Members
          </Link>
        </div>
      </div>

      {/* 6 Core Business KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {[
          { label: "Total Members", value: kpis.totalMembers, icon: Users, accent: "text-[#581C87]" },
          { label: "Active Members", value: kpis.activeMembers, icon: CheckCircle2, accent: "text-emerald-600" },
          { label: "Expiring Soon", value: kpis.expiringSoon, icon: Clock, accent: "text-amber-600" },
          { label: "Expired Members", value: kpis.expiredMembers, icon: AlertTriangle, accent: "text-rose-600" },
          { label: "Open Leads", value: kpis.totalLeads, icon: UserPlus, accent: "text-[#9333EA]" },
          { label: "Outstanding Balance", value: inr(kpis.outstandingBalance), icon: Wallet, accent: "text-rose-700" },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="rounded-2xl border border-[#EAE5EF] bg-white p-5 flex items-start justify-between gap-3"
            >
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#716879]">
                  {card.label}
                </div>
                <div className="mt-2 text-2xl font-bold tabular-nums text-[#18121F]">
                  {card.value}
                </div>
              </div>
              <div className={`h-10 w-10 rounded-xl bg-[#FAFAFC] border border-[#EAE5EF] flex items-center justify-center ${card.accent}`}>
                <Icon className="h-5 w-5" />
              </div>
            </div>
          );
        })}
      </div>

      {/* Analytics Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-2xl border border-[#EAE5EF] bg-white p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#18121F]">Recent Collections</h2>
            <span className="text-xs font-semibold text-emerald-700 tabular-nums">
              Total: {inr(kpis.totalCollected)}
            </span>
          </div>
          {data.charts.recentCollections.length === 0 ? (
            <p className="text-xs text-[#716879] py-8 text-center">No payments recorded yet.</p>
          ) : (
            <div className="flex items-end gap-3 h-40 pt-4">
              {data.charts.recentCollections.map((bar, idx) => (
                <div key={`${bar.label}-${idx}`} className="flex-1 flex flex-col items-center gap-1.5">
                  <div className="text-[10px] font-semibold text-[#581C87] tabular-nums">
                    {inr(bar.value)}
                  </div>
                  <div className="w-full max-w-[44px] h-24 rounded-t-lg bg-[#FAF7FC] border border-[#EAE5EF] flex items-end overflow-hidden">
                    <div
                      className="w-full bg-[#581C87] rounded-t-md"
                      style={{ height: `${Math.max(10, Math.round((bar.value / maxCol) * 100))}%` }}
                    />
                  </div>
                  <div className="text-[11px] text-[#716879] truncate max-w-full">{bar.label}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-[#EAE5EF] bg-white p-5 space-y-4">
          <h2 className="text-sm font-bold text-[#18121F]">Member Health Breakdown</h2>
          <div className="space-y-3 pt-2">
            {data.charts.memberHealth.map((row) => {
              const pct =
                kpis.totalMembers > 0 ? Math.round((row.value / kpis.totalMembers) * 100) : 0;
              return (
                <div key={row.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#18121F]">{row.label}</span>
                    <span className="text-[#716879] tabular-nums">
                      {row.value} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-[#FAF7FC] border border-[#EAE5EF] overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${pct}%`, backgroundColor: row.color }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Urgent Renewals */}
      <div className="rounded-2xl border border-[#EAE5EF] bg-white p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-[#18121F]">Urgent Renewals</h2>
          <Link to="/business/renewals-payments" className="text-xs font-semibold text-[#581C87] hover:underline">
            Open Renewals &amp; Payments →
          </Link>
        </div>
        {data.urgentRenewals.length === 0 ? (
          <p className="text-xs text-[#716879] py-4">No expiring or expired memberships right now.</p>
        ) : (
          <div className="divide-y divide-[#EAE5EF]">
            {data.urgentRenewals.map((m) => (
              <Link
                key={m.id}
                to={`/business/members/${m.id}`}
                className="flex items-center justify-between py-2.5 px-2 hover:bg-[#FAF7FC] rounded-lg"
              >
                <div>
                  <div className="text-sm font-semibold text-[#18121F]">{m.fullName}</div>
                  <div className="text-xs text-[#716879]">
                    {m.planName} · Expires {m.endDate || "—"}
                  </div>
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    m.status === "expired"
                      ? "bg-rose-50 text-rose-700"
                      : "bg-amber-50 text-amber-700"
                  }`}
                >
                  {m.status === "expired" ? "Expired" : "Expiring Soon"}
                </span>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
