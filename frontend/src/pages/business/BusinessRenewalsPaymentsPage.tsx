import { useState, type FormEvent } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { CreditCard, Receipt, RefreshCw, X } from "lucide-react";
import { toast } from "sonner";
import type {
  BusinessMemberRecord,
  BusinessPaymentRecord,
  BusinessPlanRecord,
} from "@shared/types/business";
import type { PaymentReceiptRecord } from "@shared/types/receipts";
import { useAuth } from "@/context/AuthContext";
import { apiRequest, ApiClientError } from "@/services/api-client";
import { PaymentReceiptModal } from "@/components/receipts/PaymentReceiptModal";

export function BusinessRenewalsPaymentsPage() {
  const { business } = useAuth();
  const queryClient = useQueryClient();
  const receiptEnabled = business?.features.paymentReceiptEnabled === true;

  const [tab, setTab] = useState<"renewals" | "payments" | "ledger">("payments");
  const [activeReceipt, setActiveReceipt] = useState<PaymentReceiptRecord | null>(null);

  const [collectMember, setCollectMember] = useState<BusinessMemberRecord | null>(null);
  const [collectAmount, setCollectAmount] = useState(0);
  const [collectMode, setCollectMode] = useState<"upi" | "cash" | "manual_qr">("upi");
  const [collectRef, setCollectRef] = useState("");

  const [renewMember, setRenewMember] = useState<BusinessMemberRecord | null>(null);
  const [renewPlanId, setRenewPlanId] = useState("");
  const [renewPaid, setRenewPaid] = useState(0);
  const [renewMode, setRenewMode] = useState<"upi" | "cash" | "manual_qr">("upi");

  const { data: membersData } = useQuery({
    queryKey: ["business-members-all"],
    queryFn: () => apiRequest<{ members: BusinessMemberRecord[] }>("/api/business/members"),
  });

  const { data: paymentsData } = useQuery({
    queryKey: ["business-payments"],
    queryFn: () => apiRequest<{ payments: BusinessPaymentRecord[] }>("/api/business/payments"),
  });

  const { data: plansData } = useQuery({
    queryKey: ["business-plans"],
    queryFn: () => apiRequest<{ plans: BusinessPlanRecord[] }>("/api/business/plans"),
  });

  const collectMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ payment: BusinessPaymentRecord; receipt: PaymentReceiptRecord | null }>(
        "/api/business/payments",
        {
          method: "POST",
          body: JSON.stringify({
            memberId: collectMember!.id,
            amount: collectAmount,
            paymentMode: collectMode,
            transactionRef: collectRef || undefined,
          }),
        }
      ),
    onSuccess: (res) => {
      toast.success(`Recorded ₹${res.payment.amount.toLocaleString("en-IN")}`);
      setCollectMember(null);
      setCollectRef("");
      if (res.receipt) setActiveReceipt(res.receipt);
      void queryClient.invalidateQueries({ queryKey: ["business-members-all"] });
      void queryClient.invalidateQueries({ queryKey: ["business-payments"] });
      void queryClient.invalidateQueries({ queryKey: ["business-dashboard"] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : "Payment failed");
    },
  });

  const renewMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ member: BusinessMemberRecord; receipt: PaymentReceiptRecord | null }>(
        "/api/business/renewals",
        {
          method: "POST",
          body: JSON.stringify({
            memberId: renewMember!.id,
            planId: renewPlanId,
            paidAmount: renewPaid,
            paymentMode: renewMode,
          }),
        }
      ),
    onSuccess: (res) => {
      toast.success(`Renewed ${res.member.fullName}`);
      setRenewMember(null);
      if (res.receipt) setActiveReceipt(res.receipt);
      void queryClient.invalidateQueries({ queryKey: ["business-members-all"] });
      void queryClient.invalidateQueries({ queryKey: ["business-payments"] });
      void queryClient.invalidateQueries({ queryKey: ["business-dashboard"] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : "Renewal failed");
    },
  });

  const openReceiptMutation = useMutation({
    mutationFn: (paymentId: string) =>
      apiRequest<{ receipt: PaymentReceiptRecord }>(
        `/api/business/receipts/for-payment/${paymentId}`,
        { method: "POST" }
      ),
    onSuccess: (res) => setActiveReceipt(res.receipt),
    onError: (err) => {
      toast.error(err instanceof ApiClientError ? err.message : "Could not load receipt");
    },
  });

  const members = membersData?.members || [];
  const payments = paymentsData?.payments || [];
  const plans = plansData?.plans || [];

  const urgentRenewals = members.filter(
    (m) => m.status === "expiring_soon" || m.status === "expired" || m.status === "grace_period"
  );
  const pendingMembers = members.filter((m) => m.balanceAmount > 0);
  const totalOutstanding = pendingMembers.reduce((s, m) => s + m.balanceAmount, 0);

  const handleCollect = (e: FormEvent) => {
    e.preventDefault();
    collectMutation.mutate();
  };

  const handleRenew = (e: FormEvent) => {
    e.preventDefault();
    renewMutation.mutate();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#18121F]">
            Renewals &amp; Payments
          </h1>
          <p className="text-sm text-[#716879]">
            Collect pending balances, renew memberships, and issue Branded A5 PDF receipts.
          </p>
        </div>
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-800">
          Outstanding Dues: ₹{totalOutstanding.toLocaleString("en-IN")} ({pendingMembers.length} members)
        </div>
      </div>

      {/* 3 Operational Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[#EAE5EF] pb-3">
        {[
          { id: "renewals", label: `Renewals (${urgentRenewals.length})` },
          { id: "payments", label: `Payments (${pendingMembers.length})` },
          { id: "ledger", label: `Transaction Ledger (${payments.length})` },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id as typeof tab)}
            className={`rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer ${
              tab === item.id
                ? "bg-[#581C87] text-white"
                : "border border-[#EAE5EF] bg-white text-[#716879] hover:text-[#18121F]"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "renewals" && (
        <div className="rounded-2xl border border-[#EAE5EF] bg-white overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#EAE5EF] bg-[#FAFAFC] text-[11px] uppercase text-[#716879]">
              <tr>
                <th className="px-4 py-3 font-semibold">Member</th>
                <th className="px-4 py-3 font-semibold">Current Plan</th>
                <th className="px-4 py-3 font-semibold">Expiry</th>
                <th className="px-4 py-3 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAE5EF]">
              {urgentRenewals.map((m) => (
                <tr key={m.id}>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-[#18121F]">{m.fullName}</div>
                    <div className="text-xs text-[#716879]">{m.phone}</div>
                  </td>
                  <td className="px-4 py-3">{m.planName || "—"}</td>
                  <td className="px-4 py-3 text-xs text-rose-700 font-semibold">{m.endDate}</td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        const p = plans.find((x) => x.id === m.planId) || plans[0];
                        setRenewMember(m);
                        setRenewPlanId(p?.id || "");
                        setRenewPaid(p?.price || 0);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#581C87] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> Renew
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "payments" && (
        <div className="rounded-2xl border border-[#EAE5EF] bg-white overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#EAE5EF] bg-[#FAFAFC] text-[11px] uppercase text-[#716879]">
              <tr>
                <th className="px-4 py-3 font-semibold">Member</th>
                <th className="px-4 py-3 font-semibold">Plan</th>
                <th className="px-4 py-3 font-semibold text-right">Pending Balance</th>
                <th className="px-4 py-3 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAE5EF]">
              {pendingMembers.map((m) => (
                <tr key={m.id}>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-[#18121F]">{m.fullName}</div>
                    <div className="text-xs text-[#716879]">{m.phone}</div>
                  </td>
                  <td className="px-4 py-3">{m.planName}</td>
                  <td className="px-4 py-3 text-right font-bold tabular-nums text-rose-700">
                    ₹{m.balanceAmount.toLocaleString("en-IN")}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        setCollectMember(m);
                        setCollectAmount(m.balanceAmount);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#581C87] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                    >
                      <CreditCard className="h-3.5 w-3.5" /> Collect Balance
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "ledger" && (
        <div className="rounded-2xl border border-[#EAE5EF] bg-white overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#EAE5EF] bg-[#FAFAFC] text-[11px] uppercase text-[#716879]">
              <tr>
                <th className="px-4 py-3 font-semibold">Date</th>
                <th className="px-4 py-3 font-semibold">Member</th>
                <th className="px-4 py-3 font-semibold">Method &amp; Ref</th>
                <th className="px-4 py-3 font-semibold text-right">Amount</th>
                {receiptEnabled && <th className="px-4 py-3 font-semibold text-right">Receipt</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAE5EF]">
              {payments.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3 text-xs text-[#716879]">{p.paidAt.slice(0, 10)}</td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-[#18121F]">{p.memberName}</div>
                    <div className="text-xs text-[#716879]">{p.planName}</div>
                  </td>
                  <td className="px-4 py-3 text-xs text-[#716879]">
                    {p.paymentMode.toUpperCase()} {p.transactionRef ? `· ${p.transactionRef}` : ""}
                  </td>
                  <td className="px-4 py-3 text-right font-bold tabular-nums text-emerald-700">
                    ₹{p.amount.toLocaleString("en-IN")}
                  </td>
                  {receiptEnabled && (
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => openReceiptMutation.mutate(p.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#EAE5EF] px-2.5 py-1.5 text-xs font-semibold text-[#581C87] hover:bg-[#FAF7FC] cursor-pointer"
                      >
                        <Receipt className="h-3.5 w-3.5" /> A5 Receipt
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Collect Balance Modal */}
      {collectMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-[#18121F]">
                Collect Balance — {collectMember.fullName}
              </h2>
              <button type="button" onClick={() => setCollectMember(null)}>
                <X className="h-5 w-5 text-[#716879]" />
              </button>
            </div>
            <form onSubmit={handleCollect} className="space-y-3">
              <input
                type="number"
                required
                min={1}
                max={collectMember.balanceAmount}
                value={collectAmount}
                onChange={(e) => setCollectAmount(Number(e.target.value))}
                className="h-10 w-full rounded-xl border border-[#EAE5EF] px-3 text-sm"
              />
              <select
                value={collectMode}
                onChange={(e) => setCollectMode(e.target.value as typeof collectMode)}
                className="h-10 w-full rounded-xl border border-[#EAE5EF] px-3 text-sm bg-white"
              >
                <option value="upi">UPI</option>
                <option value="manual_qr">Manual QR</option>
                <option value="cash">Cash</option>
              </select>
              <input
                placeholder="Transaction Reference / UTR (Optional)"
                value={collectRef}
                onChange={(e) => setCollectRef(e.target.value)}
                className="h-10 w-full rounded-xl border border-[#EAE5EF] px-3 text-sm"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCollectMember(null)}
                  className="h-10 rounded-xl border border-[#EAE5EF] px-4 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={collectMutation.isPending}
                  className="h-10 rounded-xl bg-[#581C87] px-4 text-xs font-semibold text-white cursor-pointer"
                >
                  {collectMutation.isPending ? "Saving..." : "Record Payment"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Renew Modal */}
      {renewMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-[#18121F]">
                Renew — {renewMember.fullName}
              </h2>
              <button type="button" onClick={() => setRenewMember(null)}>
                <X className="h-5 w-5 text-[#716879]" />
              </button>
            </div>
            <form onSubmit={handleRenew} className="space-y-3">
              <select
                value={renewPlanId}
                onChange={(e) => {
                  const p = plans.find((x) => x.id === e.target.value);
                  setRenewPlanId(e.target.value);
                  setRenewPaid(p?.price || 0);
                }}
                className="h-10 w-full rounded-xl border border-[#EAE5EF] px-3 text-sm bg-white"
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
                value={renewPaid}
                onChange={(e) => setRenewPaid(Number(e.target.value))}
                placeholder="Amount Paid Now (₹)"
                className="h-10 w-full rounded-xl border border-[#EAE5EF] px-3 text-sm"
              />
              <select
                value={renewMode}
                onChange={(e) => setRenewMode(e.target.value as typeof renewMode)}
                className="h-10 w-full rounded-xl border border-[#EAE5EF] px-3 text-sm bg-white"
              >
                <option value="upi">UPI</option>
                <option value="manual_qr">Manual QR</option>
                <option value="cash">Cash</option>
              </select>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRenewMember(null)}
                  className="h-10 rounded-xl border border-[#EAE5EF] px-4 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-10 rounded-xl bg-[#581C87] px-4 text-xs font-semibold text-white cursor-pointer"
                >
                  Confirm Renewal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <PaymentReceiptModal receipt={activeReceipt} onClose={() => setActiveReceipt(null)} />
    </div>
  );
}
