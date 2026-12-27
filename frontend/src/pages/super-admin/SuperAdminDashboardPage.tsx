import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  Building2,
  CheckCircle2,
  AlertTriangle,
  Users,
  IndianRupee,
  TrendingUp,
  RefreshCw,
  Clock,
} from "lucide-react";
import type { AdminDashboardResponse } from "@shared/types/admin";
import { apiRequest } from "@/services/api-client";

const inr = (n: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(n);

export function SuperAdminDashboardPage() {
  const { data, isLoading } = useQuery({
    queryKey: ["admin-dashboard"],
    queryFn: () => apiRequest<AdminDashboardResponse>("/api/admin/dashboard"),
  });

  if (isLoading || !data) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-28 rounded-2xl border border-[#EAE5EF] bg-white animate-pulse" />
        ))}
      </div>
    );
  }

  const { kpis } = data;
  const maxRev = Math.max(1, ...data.charts.monthlySaasRevenue.map((d) => d.value));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#18121F]">
            Platform Overview
          </h1>
          <p className="text-sm text-[#716879]">
            Live SaaS subscription metrics (strictly isolated from tenant member fees).
          </p>
        </div>
        <Link
          to="/super-admin/businesses"
          className="inline-flex h-10 items-center justify-center rounded-xl bg-[#581C87] px-4 text-xs font-semibold text-white hover:bg-[#3B0764] transition"
        >
          Manage Businesses →
        </Link>
      </div>

      {/* 8 Real Platform KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: "Total Businesses", value: kpis.totalBusinesses, icon: Building2, accent: "text-[#581C87]" },
          { label: "Active Businesses", value: kpis.activeBusinesses, icon: CheckCircle2, accent: "text-emerald-600" },
          { label: "Suspended", value: kpis.suspendedBusinesses, icon: AlertTriangle, accent: "text-rose-600" },
          { label: "Total Tenant Members", value: kpis.totalMembers.toLocaleString("en-IN"), icon: Users, accent: "text-[#9333EA]" },
          { label: "Monthly Recurring (MRR)", value: inr(kpis.mrr), icon: IndianRupee, accent: "text-emerald-700" },
          { label: "Annual Run Rate (ARR)", value: inr(kpis.arr), icon: TrendingUp, accent: "text-[#581C87]" },
          { label: "Upcoming SaaS Renewals", value: kpis.upcomingSaasRenewals, icon: RefreshCw, accent: "text-amber-600" },
          { label: "Pending Closure Requests", value: kpis.pendingClosureRequests, icon: Clock, accent: "text-[#716879]" },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="rounded-2xl border border-[#EAE5EF] bg-white p-5 shadow-xs flex items-start justify-between gap-3"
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

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-2xl border border-[#EAE5EF] bg-white p-5 space-y-4">
          <h2 className="text-sm font-bold text-[#18121F]">Monthly SaaS Revenue</h2>
          <div className="flex items-end gap-4 h-40 pt-4">
            {data.charts.monthlySaasRevenue.map((item) => (
              <div key={item.label} className="flex-1 flex flex-col items-center gap-2">
                <div className="text-[11px] font-semibold tabular-nums text-[#581C87]">
                  {inr(item.value)}
                </div>
                <div className="w-full max-w-[56px] bg-[#FAF7FC] rounded-t-lg h-24 flex items-end overflow-hidden border border-[#EAE5EF]">
                  <div
                    className="w-full bg-[#581C87] rounded-t-md transition-all"
                    style={{ height: `${Math.max(8, Math.round((item.value / maxRev) * 100))}%` }}
                  />
                </div>
                <div className="text-xs text-[#716879]">{item.label}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-[#EAE5EF] bg-white p-5 space-y-4">
          <h2 className="text-sm font-bold text-[#18121F]">Subscription Distribution</h2>
          <div className="space-y-3 pt-2">
            {data.charts.subscriptionDistribution.map((item) => {
              const pct =
                kpis.totalBusinesses > 0
                  ? Math.round((item.value / kpis.totalBusinesses) * 100)
                  : 0;
              return (
                <div key={item.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#18121F]">{item.label}</span>
                    <span className="text-[#716879] tabular-nums">
                      {item.value} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-[#FAF7FC] overflow-hidden border border-[#EAE5EF]">
                    <div
                      className="h-full rounded-full bg-[#9333EA]"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Recent Businesses & Recent SaaS Payments */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-2xl border border-[#EAE5EF] bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#18121F]">Recent Businesses</h2>
            <Link to="/super-admin/businesses" className="text-xs font-semibold text-[#581C87] hover:underline">
              View all
            </Link>
          </div>
          <div className="divide-y divide-[#EAE5EF]">
            {data.recentBusinesses.map((biz) => (
              <Link
                key={biz.id}
                to={`/super-admin/businesses/${biz.id}`}
                className="flex items-center justify-between py-2.5 hover:bg-[#FAF7FC] rounded-lg px-2 transition"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#18121F] truncate">{biz.name}</div>
                  <div className="text-xs text-[#716879]">
                    {biz.subscriptionPlan} · {biz.memberCount} members
                  </div>
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    biz.accountStatus === "active"
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-rose-50 text-rose-700"
                  }`}
                >
                  {biz.accountStatus}
                </span>
              </Link>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-[#EAE5EF] bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#18121F]">Recent SaaS Payments</h2>
            <Link to="/super-admin/payments" className="text-xs font-semibold text-[#581C87] hover:underline">
              View all
            </Link>
          </div>
          <div className="divide-y divide-[#EAE5EF]">
            {data.recentPayments.map((pay) => (
              <div key={pay.id} className="flex items-center justify-between py-2.5 px-2">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#18121F] truncate">{pay.businessName}</div>
                  <div className="text-xs text-[#716879]">
                    {pay.invoiceNumber} · {pay.paymentMethod.toUpperCase()}
                  </div>
                </div>
                <div className="text-sm font-bold tabular-nums text-emerald-700">
                  {inr(pay.amount)}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
