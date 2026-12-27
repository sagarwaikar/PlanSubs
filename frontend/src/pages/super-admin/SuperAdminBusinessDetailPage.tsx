import { useParams, Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Shield } from "lucide-react";
import { toast } from "sonner";
import type { AdminBusinessRecord } from "@shared/types/admin";
import type { BusinessFeatureFlags } from "@shared/types";
import { apiRequest } from "@/services/api-client";

const FEATURE_CONTROLS: Array<{
  key: keyof BusinessFeatureFlags;
  label: string;
  description: string;
}> = [
  { key: "leadsManagementEnabled", label: "Leads Management", description: "Allow lead pipeline, follow-ups & conversion." },
  { key: "attendanceEnabled", label: "Attendance Tracking", description: "Enable manual member attendance tracking." },
  { key: "qrAttendanceEnabled", label: "GPS QR Check-In", description: "Allow 100m GPS-verified QR self check-in." },
  { key: "membershipPauseEnabled", label: "Membership Pause", description: "Allow pausing & resuming active memberships." },
  { key: "gracePeriodEnabled", label: "Grace Period", description: "Allow configurable post-expiry grace days." },
  { key: "publicWebsiteEnabled", label: "Public Website (public_website)", description: "Enable one-page public website & enquiry form." },
  { key: "paymentReceiptEnabled", label: "Branded A5 Payment Receipt (payment_receipt)", description: "Enable A5 PDF receipts & receipt branding." },
  { key: "birthdayRemindersEnabled", label: "Birthday Reminders (birthday_reminders)", description: "Enable daily birthday popup & WhatsApp wishes." },
];

export function SuperAdminBusinessDetailPage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ["admin-business", id],
    queryFn: () => apiRequest<{ business: AdminBusinessRecord }>(`/api/admin/businesses/${id}`),
    enabled: Boolean(id),
  });

  const patchMutation = useMutation({
    mutationFn: (patch: Record<string, unknown>) =>
      apiRequest<{ business: AdminBusinessRecord }>(`/api/admin/businesses/${id}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      }),
    onSuccess: () => {
      toast.success("Business configuration saved");
      void queryClient.invalidateQueries({ queryKey: ["admin-business", id] });
      void queryClient.invalidateQueries({ queryKey: ["admin-businesses"] });
    },
  });

  if (isLoading || !data?.business) {
    return <div className="p-6 text-sm text-[#716879]">Loading business details...</div>;
  }

  const biz = data.business;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            to="/super-admin/businesses"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#EAE5EF] bg-white text-[#18121F] hover:bg-[#FAF7FC]"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h1 className="text-xl font-bold text-[#18121F]">{biz.name}</h1>
            <p className="text-xs text-[#716879]">
              {biz.businessCode} · {biz.ownerName} · {biz.phone}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() =>
            patchMutation.mutate({
              accountStatus: biz.accountStatus === "active" ? "suspended" : "active",
            })
          }
          className={`h-9 rounded-xl px-4 text-xs font-semibold cursor-pointer ${
            biz.accountStatus === "active"
              ? "border border-rose-200 bg-rose-50 text-rose-700"
              : "bg-emerald-600 text-white"
          }`}
        >
          {biz.accountStatus === "active" ? "Suspend Business" : "Reactivate Business"}
        </button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-[#EAE5EF] bg-white p-4 space-y-1">
          <div className="text-[11px] font-semibold uppercase text-[#716879]">Subscription</div>
          <div className="text-lg font-bold text-[#18121F]">{biz.subscriptionPlan}</div>
          <div className="text-xs text-[#716879]">
            {biz.subscriptionStartDate} → {biz.subscriptionEndDate || "—"}
          </div>
        </div>
        <div className="rounded-2xl border border-[#EAE5EF] bg-white p-4 space-y-1">
          <div className="text-[11px] font-semibold uppercase text-[#716879]">Members &amp; Capacity</div>
          <div className="text-lg font-bold text-[#18121F] tabular-nums">
            {biz.memberCount} / {biz.memberLimit ?? "Unlimited"}
          </div>
          <div className="text-xs text-[#716879]">Enforced server-side on member creation</div>
        </div>
        <div className="rounded-2xl border border-[#EAE5EF] bg-white p-4 space-y-1">
          <div className="text-[11px] font-semibold uppercase text-[#716879]">Public Website</div>
          <div className="text-lg font-bold font-mono text-[#581C87]">
            {biz.publicUsername ? `/${biz.publicUsername}` : "Not assigned"}
          </div>
          <div className="text-xs text-[#716879]">
            {biz.features.publicWebsiteEnabled ? "Enabled by Super Admin" : "Disabled"}
          </div>
        </div>
      </div>

      {/* Central Feature Access Controls */}
      <div className="rounded-2xl border border-[#EAE5EF] bg-white p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-[#581C87]" />
          <h2 className="text-sm font-bold text-[#18121F]">
            Central Feature Access Controls
          </h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {FEATURE_CONTROLS.map((ctrl) => {
            const enabled = biz.features[ctrl.key];
            return (
              <label
                key={ctrl.key}
                className="flex items-start justify-between gap-4 rounded-xl border border-[#EAE5EF] p-3.5 hover:bg-[#FAF7FC] cursor-pointer"
              >
                <div>
                  <div className="text-sm font-semibold text-[#18121F]">{ctrl.label}</div>
                  <div className="text-xs text-[#716879]">{ctrl.description}</div>
                </div>
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) =>
                    patchMutation.mutate({
                      features: { [ctrl.key]: e.target.checked },
                    })
                  }
                  className="mt-1 h-4 w-4 accent-[#581C87]"
                />
              </label>
            );
          })}
        </div>
      </div>
    </div>
  );
}
