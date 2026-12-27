import { useState, type FormEvent } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Cake, Download, Plus, Receipt } from "lucide-react";
import { toast } from "sonner";
import type { BusinessPlanRecord } from "@shared/types/business";
import type { ReceiptBrandingConfig } from "@shared/types/receipts";
import type { TodayBirthdaysResponse } from "@shared/types/birthdays-public";
import type { BusinessClosureRequestRecord } from "@shared/types/closure";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/api-client";

export function BusinessSettingsPage() {
  const { business } = useAuth();
  const queryClient = useQueryClient();
  const receiptEnabled = business?.features.paymentReceiptEnabled === true;
  const birthdayEnabled = business?.features.birthdayRemindersEnabled === true;

  const [planForm, setPlanForm] = useState({ name: "", durationDays: 30, price: 1500, description: "" });
  const [brandingPatch, setBrandingPatch] = useState<Partial<ReceiptBrandingConfig>>({});
  const [birthdayTemplateDraft, setBirthdayTemplateDraft] = useState<string | null>(null);
  const [birthdayActiveDraft, setBirthdayActiveDraft] = useState<boolean | null>(null);
  const [closureReason, setClosureReason] = useState("");

  const { data } = useQuery({
    queryKey: ["business-plans"],
    queryFn: () => apiRequest<{ plans: BusinessPlanRecord[] }>("/api/business/plans"),
  });

  const { data: brandingData } = useQuery({
    queryKey: ["receipt-branding"],
    queryFn: () => apiRequest<{ branding: ReceiptBrandingConfig }>("/api/business/receipt-settings"),
    enabled: receiptEnabled,
  });

  const { data: birthdayData } = useQuery({
    queryKey: ["business-birthdays-today"],
    queryFn: () => apiRequest<TodayBirthdaysResponse>("/api/business/birthdays/today"),
    enabled: birthdayEnabled,
  });

  const { data: closureData } = useQuery({
    queryKey: ["business-closure-requests"],
    queryFn: () =>
      apiRequest<{ requests: BusinessClosureRequestRecord[] }>("/api/business/closure-request"),
  });

  const requestClosureMutation = useMutation({
    mutationFn: () =>
      apiRequest("/api/business/closure-request", {
        method: "POST",
        body: JSON.stringify({ reason: closureReason }),
      }),
    onSuccess: () => {
      toast.success("Account closure request submitted. Your data remains safe and exportable.");
      setClosureReason("");
      void queryClient.invalidateQueries({ queryKey: ["business-closure-requests"] });
    },
  });

  const saveBirthdayMutation = useMutation({
    mutationFn: () =>
      apiRequest("/api/business/birthdays/settings", {
        method: "PATCH",
        body: JSON.stringify({
          active: birthdayActiveDraft ?? birthdayData?.active ?? true,
          template: birthdayTemplateDraft ?? birthdayData?.template,
        }),
      }),
    onSuccess: () => {
      toast.success("Birthday reminder settings saved");
      setBirthdayTemplateDraft(null);
      setBirthdayActiveDraft(null);
      void queryClient.invalidateQueries({ queryKey: ["business-birthdays-today"] });
    },
  });

  const addPlanMutation = useMutation({
    mutationFn: () =>
      apiRequest("/api/business/plans", {
        method: "POST",
        body: JSON.stringify(planForm),
      }),
    onSuccess: () => {
      toast.success("Membership plan created");
      setPlanForm({ name: "", durationDays: 30, price: 1500, description: "" });
      void queryClient.invalidateQueries({ queryKey: ["business-plans"] });
    },
  });

  const saveBrandingMutation = useMutation({
    mutationFn: () =>
      apiRequest("/api/business/receipt-settings", {
        method: "PATCH",
        body: JSON.stringify(brandingPatch),
      }),
    onSuccess: () => {
      toast.success("A5 Receipt branding saved");
      setBrandingPatch({});
      void queryClient.invalidateQueries({ queryKey: ["receipt-branding"] });
    },
  });

  const handleAddPlan = (e: FormEvent) => {
    e.preventDefault();
    addPlanMutation.mutate();
  };

  const handleSaveBranding = (e: FormEvent) => {
    e.preventDefault();
    saveBrandingMutation.mutate();
  };

  const b = { ...(brandingData?.branding || {}), ...brandingPatch };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#18121F]">Workspace Settings</h1>
        <p className="text-sm text-[#716879]">
          Configure membership plans, receipt branding, and workspace preferences for {business?.name}.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleAddPlan}
          className="rounded-2xl border border-[#EAE5EF] bg-white p-5 space-y-3"
        >
          <h2 className="text-sm font-bold text-[#18121F]">Create Membership Plan</h2>
          <input
            required
            placeholder="Plan Name (e.g. Half-Yearly Gold)"
            value={planForm.name}
            onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })}
            className="h-10 w-full rounded-xl border border-[#EAE5EF] px-3 text-sm"
          />
          <div className="grid grid-cols-2 gap-3">
            <input
              type="number"
              min={1}
              required
              placeholder="Duration (days)"
              value={planForm.durationDays}
              onChange={(e) => setPlanForm({ ...planForm, durationDays: Number(e.target.value) })}
              className="h-10 rounded-xl border border-[#EAE5EF] px-3 text-sm"
            />
            <input
              type="number"
              min={0}
              required
              placeholder="Price (₹)"
              value={planForm.price}
              onChange={(e) => setPlanForm({ ...planForm, price: Number(e.target.value) })}
              className="h-10 rounded-xl border border-[#EAE5EF] px-3 text-sm"
            />
          </div>
          <input
            placeholder="Short description (optional)"
            value={planForm.description}
            onChange={(e) => setPlanForm({ ...planForm, description: e.target.value })}
            className="h-10 w-full rounded-xl border border-[#EAE5EF] px-3 text-sm"
          />
          <button
            type="submit"
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#581C87] px-4 text-xs font-semibold text-white cursor-pointer"
          >
            <Plus className="h-4 w-4" /> Add Plan
          </button>
        </form>

        <div className="rounded-2xl border border-[#EAE5EF] bg-white p-5 space-y-3">
          <h2 className="text-sm font-bold text-[#18121F]">Active Membership Plans</h2>
          <div className="space-y-2.5">
            {(data?.plans || []).map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between rounded-xl border border-[#EAE5EF] p-3.5"
              >
                <div>
                  <div className="text-sm font-semibold text-[#18121F]">{p.name}</div>
                  <div className="text-xs text-[#716879]">
                    ₹{p.price.toLocaleString("en-IN")} · {p.durationDays} days
                  </div>
                </div>
                <span className="rounded-full bg-[#581C87]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#581C87]">
                  {p.activeMemberCount} Active
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Branded A5 Payment Receipt Settings (shown when Super Admin enabled `payment_receipt`) */}
      {receiptEnabled && (
        <form
          onSubmit={handleSaveBranding}
          className="rounded-2xl border border-[#EAE5EF] bg-white p-6 space-y-4"
        >
          <div className="flex items-center gap-2">
            <Receipt className="h-4 w-4 text-[#581C87]" />
            <h2 className="text-sm font-bold text-[#18121F]">
              Branded A5 Payment Receipt Settings
            </h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              placeholder="Business Name on Receipt"
              value={b.businessName || ""}
              onChange={(e) => setBrandingPatch({ ...brandingPatch, businessName: e.target.value })}
              className="h-10 rounded-xl border border-[#EAE5EF] px-3 text-sm"
            />
            <input
              placeholder="Phone"
              value={b.phone || ""}
              onChange={(e) => setBrandingPatch({ ...brandingPatch, phone: e.target.value })}
              className="h-10 rounded-xl border border-[#EAE5EF] px-3 text-sm"
            />
            <input
              placeholder="Address"
              value={b.address || ""}
              onChange={(e) => setBrandingPatch({ ...brandingPatch, address: e.target.value })}
              className="h-10 rounded-xl border border-[#EAE5EF] px-3 text-sm"
            />
            <input
              placeholder="Website URL"
              value={b.website || ""}
              onChange={(e) => setBrandingPatch({ ...brandingPatch, website: e.target.value })}
              className="h-10 rounded-xl border border-[#EAE5EF] px-3 text-sm"
            />
            <input
              placeholder="Footer Thank-You Message"
              value={b.footerMessage || ""}
              onChange={(e) =>
                setBrandingPatch({ ...brandingPatch, footerMessage: e.target.value })
              }
              className="h-10 rounded-xl border border-[#EAE5EF] px-3 text-sm"
            />
            <div className="flex items-center gap-3">
              <input
                type="color"
                value={b.brandColor || "#581C87"}
                onChange={(e) =>
                  setBrandingPatch({ ...brandingPatch, brandColor: e.target.value })
                }
                className="h-10 w-14 rounded-lg border border-[#EAE5EF] p-1 cursor-pointer"
              />
              <input
                placeholder="Signature Label"
                value={b.signatureLabel || ""}
                onChange={(e) =>
                  setBrandingPatch({ ...brandingPatch, signatureLabel: e.target.value })
                }
                className="h-10 flex-1 rounded-xl border border-[#EAE5EF] px-3 text-sm"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={saveBrandingMutation.isPending}
            className="h-10 rounded-xl bg-[#581C87] px-5 text-xs font-semibold text-white cursor-pointer"
          >
            Save Receipt Branding
          </button>
        </form>
      )}

      {/* Birthday Reminders & WhatsApp Message Settings (shown when Super Admin enabled `birthday_reminders`) */}
      {birthdayEnabled && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveBirthdayMutation.mutate();
          }}
          className="rounded-2xl border border-[#EAE5EF] bg-white p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Cake className="h-4 w-4 text-[#581C87]" />
              <h2 className="text-sm font-bold text-[#18121F]">
                Birthday Reminders &amp; WhatsApp Message Settings
              </h2>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#18121F] cursor-pointer">
              <input
                type="checkbox"
                checked={birthdayActiveDraft ?? birthdayData?.active ?? true}
                onChange={(e) => setBirthdayActiveDraft(e.target.checked)}
                className="h-4 w-4 accent-[#581C87]"
              />
              Enable Daily Birthday Popup
            </label>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#716879]">
              WhatsApp Birthday Message Template (supports {"{Member Name}"} and {"{Business Name}"})
            </label>
            <textarea
              rows={5}
              value={birthdayTemplateDraft ?? birthdayData?.template ?? ""}
              onChange={(e) => setBirthdayTemplateDraft(e.target.value)}
              className="w-full rounded-xl border border-[#EAE5EF] p-3 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={saveBirthdayMutation.isPending}
            className="h-10 rounded-xl bg-[#581C87] px-5 text-xs font-semibold text-white cursor-pointer"
          >
            Save Birthday Settings
          </button>
        </form>
      )}

      {/* Account & Data Export + Controlled Offboarding */}
      <div className="rounded-2xl border border-[#EAE5EF] bg-white p-6 space-y-5">
        <div className="flex items-center gap-2">
          <Download className="h-4 w-4 text-[#581C87]" />
          <h2 className="text-sm font-bold text-[#18121F]">Account &amp; Data Export</h2>
        </div>
        <div className="flex flex-wrap gap-2">
          {[
            { mod: "members", label: "Export Members (CSV)" },
            { mod: "leads", label: "Export Leads (CSV)" },
            { mod: "plans", label: "Export Plans (CSV)" },
            { mod: "payments", label: "Export Payments (CSV)" },
            { mod: "full_bundle", label: "Full Workspace Backup (JSON)" },
          ].map((btn) => (
            <a
              key={btn.mod}
              href={`/api/business/export/${btn.mod}`}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] px-3.5 text-xs font-semibold text-[#18121F] hover:bg-[#FAF7FC]"
            >
              <Download className="h-3.5 w-3.5 text-[#581C87]" /> {btn.label}
            </a>
          ))}
        </div>

        <div className="border-t border-[#EAE5EF] pt-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-rose-700">
            <AlertTriangle className="h-4 w-4" /> Request Account Closure (Non-Destructive)
          </div>
          <p className="text-xs text-[#716879]">
            Requesting closure does not delete your data immediately. Super Admin reviews your request and configures a read-only export window before any scheduled deletion.
          </p>
          {(closureData?.requests || []).length > 0 && (
            <div className="space-y-2">
              {closureData!.requests.map((req) => (
                <div
                  key={req.id}
                  className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2"
                >
                  <span>
                    Status: <strong className="uppercase">{req.status.replace("_", " ")}</strong> — {req.reason}
                  </span>
                  {req.exportWindowEndsAt && (
                    <span>Export window ends: {req.exportWindowEndsAt.slice(0, 10)}</span>
                  )}
                </div>
              ))}
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              requestClosureMutation.mutate();
            }}
            className="flex flex-col sm:flex-row gap-2"
          >
            <input
              required
              minLength={5}
              placeholder="Reason for closing workspace..."
              value={closureReason}
              onChange={(e) => setClosureReason(e.target.value)}
              className="h-10 flex-1 rounded-xl border border-[#EAE5EF] px-3 text-sm"
            />
            <button
              type="submit"
              disabled={requestClosureMutation.isPending}
              className="h-10 rounded-xl border border-rose-200 bg-rose-50 px-4 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
            >
              Submit Closure Request
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
