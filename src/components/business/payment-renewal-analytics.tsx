"use client";

import React, { useCallback, useMemo, useState } from "react";
import { CalendarDays, Download, RefreshCw, TrendingDown, TrendingUp } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { MiniBarChart, MiniLineChart, DonutChart } from "@/components/ui/analytics-charts";
import { formatCurrency } from "@/lib/utils";
import { getBusinessLocalDateString } from "@/lib/attendance-utils";
import type { MemberPayment, Membership } from "@/types";

type RangeKey = "this_month" | "last_6_months" | "this_year" | "custom";
type Range = { start: string; end: string };
type Point = { label: string; value: number };

const DAY = 86_400_000;

function parseIso(value: string) {
  const date = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function iso(date: Date) {
  return date.toISOString().slice(0, 10);
}

function addDays(value: string, amount: number) {
  const date = parseIso(value);
  if (!date) return value;
  date.setUTCDate(date.getUTCDate() + amount);
  return iso(date);
}

function startOfMonth(value: string) {
  return `${value.slice(0, 7)}-01`;
}

function previousMonth(value: string) {
  const date = parseIso(startOfMonth(value));
  if (!date) return value;
  date.setUTCMonth(date.getUTCMonth() - 1);
  return iso(date);
}

function endOfMonth(value: string) {
  const date = parseIso(startOfMonth(value));
  if (!date) return value;
  date.setUTCMonth(date.getUTCMonth() + 1, 0);
  return iso(date);
}

function getDays(range: Range) {
  const start = parseIso(range.start);
  const end = parseIso(range.end);
  if (!start || !end) return 0;
  return Math.floor((end.getTime() - start.getTime()) / DAY) + 1;
}

function inRange(value: string | undefined, range: Range) {
  const day = value?.slice(0, 10);
  return Boolean(day && day >= range.start && day <= range.end);
}

function formatBucket(value: string, monthly: boolean) {
  const date = parseIso(value);
  if (!date) return value;
  return new Intl.DateTimeFormat("en-IN", monthly ? { month: "short", year: "2-digit" } : { day: "numeric", month: "short" }).format(date);
}

function getComparison(current: number, previous: number) {
  if (previous === 0 && current === 0) return { label: "No change", tone: "neutral" as const, percent: "" };
  if (previous === 0) return { label: "New", tone: "positive" as const, percent: "" };
  const percent = Math.round(((current - previous) / previous) * 100);
  return { label: `${percent >= 0 ? "+" : ""}${percent}%`, tone: percent >= 0 ? "positive" as const : "negative" as const, percent };
}

function ComparisonCard({ label, value, previous, inverse = false }: { label: string; value: string; previous: number; inverse?: boolean }) {
  const numeric = Number(value.replace(/[^0-9.-]/g, ""));
  const comparison = getComparison(numeric, previous);
  const isPositive = inverse ? comparison.tone === "negative" : comparison.tone === "positive";
  const isNegative = inverse ? comparison.tone === "positive" : comparison.tone === "negative";
  const Icon = comparison.percent === "" || (typeof comparison.percent === "number" && comparison.percent >= 0) ? TrendingUp : TrendingDown;
  return (
    <Card className="border-[#EAE5EF] bg-white">
      <CardContent className="p-4">
        <p className="text-xs font-medium text-[#716879]">{label}</p>
        <div className="mt-2 flex items-end justify-between gap-3">
          <p className="text-xl font-bold tracking-tight text-[#18121F]">{value}</p>
          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold ${isPositive ? "bg-emerald-50 text-emerald-700" : isNegative ? "bg-rose-50 text-rose-700" : "bg-slate-50 text-slate-600"}`}>
            {comparison.percent !== "" && <Icon className="h-3 w-3" />}
            {comparison.label}
          </span>
        </div>
        <p className="mt-1 text-[11px] text-[#9b93a3]">Compared with the previous period</p>
      </CardContent>
    </Card>
  );
}

function EmptyChart({ message }: { message: string }) {
  return <div className="flex h-40 items-center justify-center rounded-lg border border-dashed border-[#EAE5EF] bg-[#FCFAFD] text-xs text-[#716879]">{message}</div>;
}

export function PaymentRenewalAnalytics({ memberships, payments, timezone }: { memberships: Membership[]; payments: MemberPayment[]; timezone: string }) {
  const router = useRouter();
  const [rangeKey, setRangeKey] = useState<RangeKey>("this_month");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const today = getBusinessLocalDateString(new Date(), timezone);

  const range = useMemo<Range>(() => {
    if (rangeKey === "custom" && customStart && customEnd && customEnd >= customStart) return { start: customStart, end: customEnd };
    if (rangeKey === "last_6_months") return { start: startOfMonth(addDays(startOfMonth(today), -150)), end: today };
    if (rangeKey === "this_year") return { start: `${today.slice(0, 4)}-01-01`, end: today };
    return { start: startOfMonth(today), end: today };
  }, [customEnd, customStart, rangeKey, today]);

  const previousRange = useMemo<Range>(() => {
    if (rangeKey === "this_month") return { start: previousMonth(range.start), end: endOfMonth(previousMonth(range.start)) };
    const days = getDays(range);
    return { start: addDays(range.start, -days), end: addDays(range.start, -1) };
  }, [range, rangeKey]);

  const monthly = getDays(range) > 31 || rangeKey === "last_6_months" || rangeKey === "this_year";
  const dateOfPayment = useCallback(
    (payment: MemberPayment) => getBusinessLocalDateString(new Date(payment.paid_at), timezone),
    [timezone]
  );
  const validPaymentsWithDay = useMemo(
    () =>
      payments
        .filter((payment) => payment.status !== "refunded")
        .map((payment) => ({
          payment,
          day: dateOfPayment(payment),
          amount: Math.max(0, payment.amount),
        })),
    [payments, dateOfPayment]
  );
  const paymentsByMembership = useMemo(() => {
    const map = new Map<string, Array<{ day: string; amount: number }>>();
    for (const item of validPaymentsWithDay) {
      const list = map.get(item.payment.membership_id);
      const entry = { day: item.day, amount: item.amount };
      if (list) list.push(entry);
      else map.set(item.payment.membership_id, [entry]);
    }
    return map;
  }, [validPaymentsWithDay]);

  const currentPayments = useMemo(
    () => validPaymentsWithDay.filter((item) => inRange(item.day, range)).map((item) => item.payment),
    [validPaymentsWithDay, range]
  );
  const previousPayments = useMemo(
    () => validPaymentsWithDay.filter((item) => inRange(item.day, previousRange)).map((item) => item.payment),
    [validPaymentsWithDay, previousRange]
  );
  const amountFor = (items: MemberPayment[]) => items.reduce((sum, item) => sum + Math.max(0, item.amount), 0);
  const currentCollections = amountFor(currentPayments);
  const previousCollections = amountFor(previousPayments);
  const currentRenewals = memberships.filter((membership) => membership.action_type === "renewal" && inRange(membership.renewal_date || membership.created_at, range)).length;
  const previousRenewals = memberships.filter((membership) => membership.action_type === "renewal" && inRange(membership.renewal_date || membership.created_at, previousRange)).length;
  const outstandingAt = useCallback(
    (day: string) =>
      memberships.reduce((sum, membership) => {
        if (membership.created_at.slice(0, 10) > day) return sum;
        const entries = paymentsByMembership.get(membership.id);
        let received = 0;
        if (entries) {
          for (const entry of entries) {
            if (entry.day <= day) received += entry.amount;
          }
        }
        return sum + Math.max(0, membership.final_amount - received);
      }, 0),
    [memberships, paymentsByMembership]
  );
  const outstanding = outstandingAt(range.end);
  const previousOutstanding = outstandingAt(previousRange.end);

  const collectionsTrend = useMemo<Point[]>(() => {
    const map = new Map<string, number>();
    for (const payment of currentPayments) {
      const day = dateOfPayment(payment);
      const key = monthly ? `${day.slice(0, 7)}-01` : day;
      map.set(key, (map.get(key) || 0) + Math.max(0, payment.amount));
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => ({ label: formatBucket(key, monthly), value }));
  }, [currentPayments, dateOfPayment, monthly]);

  const renewalTrend = useMemo<Point[]>(() => {
    const map = new Map<string, number>();
    memberships.filter((membership) => membership.action_type === "renewal" && inRange(membership.renewal_date || membership.created_at, range)).forEach((membership) => {
      const date = (membership.renewal_date || membership.created_at).slice(0, 10);
      const key = monthly ? `${date.slice(0, 7)}-01` : date;
      map.set(key, (map.get(key) || 0) + 1);
    });
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => ({ label: formatBucket(key, monthly), value }));
  }, [memberships, monthly, range]);

  const statusValues = useMemo(() => {
    const charges = memberships.filter((membership) => inRange(membership.created_at, range));
    return [
      { label: "Paid", value: charges.filter((item) => item.balance_amount <= 0 && item.final_amount > 0).length, color: "#16A34A" },
      { label: "Partially Paid", value: charges.filter((item) => item.paid_amount > 0 && item.balance_amount > 0).length, color: "#F59E0B" },
      { label: "Pending", value: charges.filter((item) => item.paid_amount <= 0 && item.final_amount > 0).length, color: "#EF4444" },
    ];
  }, [memberships, range]);

  const outstandingTrend = useMemo<Point[]>(() => {
    const start = parseIso(range.start);
    const end = parseIso(range.end);
    if (!start || !end) return [];
    const points: Point[] = [];
    for (let cursor = new Date(start); cursor <= end; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
      const day = iso(cursor);
      if (monthly && day.slice(8) !== "01" && day !== range.end) continue;
      points.push({ label: formatBucket(day, monthly), value: outstandingAt(day) });
      if (monthly) cursor.setUTCMonth(cursor.getUTCMonth() + 1, 0);
    }
    return points;
  }, [monthly, outstandingAt, range]);

  const methodValues = [
    { label: "UPI", value: amountFor(currentPayments.filter((payment) => payment.payment_mode === "upi")), color: "#581C87" },
    { label: "Cash", value: amountFor(currentPayments.filter((payment) => payment.payment_mode === "cash")), color: "#9333EA" },
    { label: "Bank Transfer", value: amountFor(currentPayments.filter((payment) => payment.payment_mode === "manual")), color: "#A855F7" },
    { label: "Other", value: amountFor(currentPayments.filter((payment) => payment.payment_mode === "other" || payment.payment_mode === "razorpay")), color: "#64748B" },
  ];

  const rangeLabel = `${range.start} to ${range.end}`;
  const openLedger = (query: string) => router.push(`/business/renewals-payments?${query}`);

  return (
    <section className="space-y-4" aria-labelledby="payment-renewal-analytics-title">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <h2 id="payment-renewal-analytics-title" className="text-base font-bold text-[#18121F]">Payment &amp; Renewal Analytics</h2>
          <p className="text-xs text-[#716879]">Actual collections, renewal performance, and outstanding balance trends.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 rounded-lg border border-[#EAE5EF] bg-white px-2.5 py-1.5">
            <CalendarDays className="h-4 w-4 text-[#716879]" />
            <select value={rangeKey} onChange={(event) => setRangeKey(event.target.value as RangeKey)} className="bg-transparent text-xs font-medium text-[#18121F] outline-none">
              <option value="this_month">This Month</option>
              <option value="last_6_months">Last 6 Months</option>
              <option value="this_year">This Year</option>
              <option value="custom">Custom Date Range</option>
            </select>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => router.refresh()}><RefreshCw className="h-3.5 w-3.5" />Refresh</Button>
          <Button type="button" variant="outline" size="sm" onClick={() => openLedger(`from=${range.start}&to=${range.end}`)}><Download className="h-3.5 w-3.5" />Export</Button>
        </div>
      </div>

      {rangeKey === "custom" && <div className="flex flex-wrap items-end gap-3 rounded-lg border border-[#EAE5EF] bg-white p-3">
        <label className="text-xs font-medium text-[#716879]">Start date<input type="date" value={customStart} onChange={(event) => setCustomStart(event.target.value)} className="mt-1 block h-9 rounded-md border border-[#EAE5EF] px-2 text-sm text-[#18121F]" /></label>
        <label className="text-xs font-medium text-[#716879]">End date<input type="date" value={customEnd} min={customStart || undefined} onChange={(event) => setCustomEnd(event.target.value)} className="mt-1 block h-9 rounded-md border border-[#EAE5EF] px-2 text-sm text-[#18121F]" /></label>
        {customStart && customEnd && customEnd < customStart && <span className="text-xs text-rose-600">End date must be on or after the start date.</span>}
      </div>}

      <p className="text-[11px] text-[#9b93a3]">Reporting period: {rangeLabel} · {monthly ? "Monthly grouping" : "Daily grouping"} · {timezone}</p>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <ComparisonCard label="Actual Collections" value={formatCurrency(currentCollections)} previous={previousCollections} />
        <ComparisonCard label="Completed Renewals" value={currentRenewals.toLocaleString("en-IN")} previous={previousRenewals} />
        <ComparisonCard label="Outstanding Balance" value={formatCurrency(outstanding)} previous={previousOutstanding} inverse />
      </div>

      <Card className="border-[#EAE5EF] bg-white">
        <CardHeader className="p-5 pb-2"><CardTitle className="text-sm font-semibold text-[#18121F]">Collections Snapshot</CardTitle><CardDescription className="text-xs text-[#716879]">Net valid payments received during this period.</CardDescription></CardHeader>
        <CardContent className="p-5 pt-2">{collectionsTrend.length ? <button type="button" className="block w-full text-left" onClick={() => openLedger(`from=${range.start}&to=${range.end}`)}><MiniBarChart data={collectionsTrend} color="#581C87" /></button> : <EmptyChart message="No collection data for this period." />}</CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="border-[#EAE5EF] bg-white"><CardHeader className="p-5 pb-2"><CardTitle className="text-sm font-semibold text-[#18121F]">Renewal Performance</CardTitle><CardDescription className="text-xs text-[#716879]">Completed renewal events, independent of payment count.</CardDescription></CardHeader><CardContent className="p-5 pt-2">{renewalTrend.length ? <button type="button" className="block w-full text-left" onClick={() => openLedger(`from=${range.start}&to=${range.end}&tab=renewals`)}><MiniBarChart data={renewalTrend} color="#9333EA" prefix="" /></button> : <EmptyChart message="No renewal data for this period." />}</CardContent></Card>
        <Card className="border-[#EAE5EF] bg-white"><CardHeader className="p-5 pb-2"><CardTitle className="text-sm font-semibold text-[#18121F]">Payment Status Overview</CardTitle><CardDescription className="text-xs text-[#716879]">Charges created during the selected period.</CardDescription></CardHeader><CardContent className="p-5 pt-3">{statusValues.some((item) => item.value > 0) ? <DonutChart values={statusValues} /> : <EmptyChart message="No payment status data available." />}</CardContent></Card>
        <Card className="border-[#EAE5EF] bg-white"><CardHeader className="p-5 pb-2"><CardTitle className="text-sm font-semibold text-[#18121F]">Outstanding Balance Trend</CardTitle><CardDescription className="text-xs text-[#716879]">Reconstructed from charges and valid allocated payments.</CardDescription></CardHeader><CardContent className="p-5 pt-2">{outstandingTrend.length ? <button type="button" className="block w-full text-left" onClick={() => openLedger(`from=${range.start}&to=${range.end}&status=outstanding`)}><MiniLineChart data={outstandingTrend} color="#F97316" /></button> : <EmptyChart message="No outstanding balance history available." />}</CardContent></Card>
        <Card className="border-[#EAE5EF] bg-white"><CardHeader className="p-5 pb-2"><CardTitle className="text-sm font-semibold text-[#18121F]">Payment Method Breakdown</CardTitle><CardDescription className="text-xs text-[#716879]">Net collections by recorded payment method.</CardDescription></CardHeader><CardContent className="p-5 pt-3">{currentPayments.length ? <DonutChart values={methodValues} /> : <EmptyChart message="No payment method records yet." />}</CardContent></Card>
      </div>
    </section>
  );
}
