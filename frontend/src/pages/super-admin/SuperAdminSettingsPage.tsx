import { useState, type FormEvent } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Megaphone, Layers, ScrollText, Archive } from "lucide-react";
import { toast } from "sonner";
import type {
  AdminAnnouncementRecord,
  AdminAuditLogRecord,
  AdminSaasPlanRecord,
} from "@shared/types/admin";
import type { BusinessClosureRequestRecord } from "@shared/types/closure";
import { apiRequest } from "@/services/api-client";

export function SuperAdminSettingsPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"plans" | "announcements" | "closures" | "audit">("plans");
  const [annForm, setAnnForm] = useState({
    title: "",
    message: "",
    announcementType: "information" as AdminAnnouncementRecord["announcementType"],
  });

  const { data: plansData } = useQuery({
    queryKey: ["admin-saas-plans"],
    queryFn: () => apiRequest<{ plans: AdminSaasPlanRecord[] }>("/api/admin/saas-plans"),
  });

  const { data: annData } = useQuery({
    queryKey: ["admin-announcements"],
    queryFn: () =>
      apiRequest<{ announcements: AdminAnnouncementRecord[] }>("/api/admin/announcements"),
  });

  const { data: logsData } = useQuery({
    queryKey: ["admin-audit-logs"],
    queryFn: () => apiRequest<{ logs: AdminAuditLogRecord[] }>("/api/admin/audit-logs"),
  });

  const { data: closuresData } = useQuery({
    queryKey: ["admin-closure-requests"],
    queryFn: () =>
      apiRequest<{ requests: BusinessClosureRequestRecord[] }>("/api/admin/closure-requests"),
  });

  const decideClosure = useMutation({
    mutationFn: (payload: { id: string; decision: "approve" | "reject" }) =>
      apiRequest(`/api/admin/closure-requests/${payload.id}/decision`, {
        method: "POST",
        body: JSON.stringify({
          decision: payload.decision,
          exportWindowDays: 14,
          scheduledDeletionDays: 30,
        }),
      }),
    onSuccess: () => {
      toast.success("Closure request decision recorded");
      void queryClient.invalidateQueries({ queryKey: ["admin-closure-requests"] });
    },
  });

  const createAnnMutation = useMutation({
    mutationFn: () =>
      apiRequest("/api/admin/announcements", {
        method: "POST",
        body: JSON.stringify({ ...annForm, audienceType: "all", status: "active" }),
      }),
    onSuccess: () => {
      toast.success("System announcement published");
      setAnnForm({ title: "", message: "", announcementType: "information" });
      void queryClient.invalidateQueries({ queryKey: ["admin-announcements"] });
    },
  });

  const updateAnnStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: AdminAnnouncementRecord["status"] }) =>
      apiRequest(`/api/admin/announcements/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => {
      toast.success("Announcement updated");
      void queryClient.invalidateQueries({ queryKey: ["admin-announcements"] });
    },
  });

  const handlePublish = (e: FormEvent) => {
    e.preventDefault();
    createAnnMutation.mutate();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#18121F]">Platform Settings</h1>
        <p className="text-sm text-[#716879]">
          Manage SaaS subscription packages, System Announcements, and Audit Logs.
        </p>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-[#EAE5EF] pb-3">
        {[
          { id: "plans", label: "SaaS Plans & Pricing", icon: Layers },
          { id: "announcements", label: "System Announcements", icon: Megaphone },
          { id: "closures", label: "Closure Requests", icon: Archive },
          { id: "audit", label: "Audit Logs", icon: ScrollText },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as typeof tab)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer ${
                active
                  ? "bg-[#581C87] text-white"
                  : "border border-[#EAE5EF] bg-white text-[#716879] hover:text-[#18121F]"
              }`}
            >
              <Icon className="h-3.5 w-3.5" /> {item.label}
            </button>
          );
        })}
      </div>

      {tab === "plans" && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {(plansData?.plans || []).map((plan) => (
            <div
              key={plan.id}
              className="rounded-2xl border border-[#EAE5EF] bg-white p-5 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-[#18121F]">{plan.name}</h2>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    plan.activeBusinessCount > 0
                      ? "bg-[#581C87]/10 text-[#581C87]"
                      : "bg-[#FAFAFC] text-[#716879] border border-[#EAE5EF]"
                  }`}
                >
                  {plan.activeBusinessCount > 0
                    ? `${plan.activeBusinessCount} Active`
                    : "Unused"}
                </span>
              </div>
              <div className="text-2xl font-bold tabular-nums text-[#18121F]">
                ₹{plan.price.toLocaleString("en-IN")}
                <span className="text-xs font-normal text-[#716879]"> / {plan.billingCycle}</span>
              </div>
              <div className="text-xs text-[#716879]">
                Up to <strong>{plan.maxMembers ?? "Unlimited"}</strong> members · {plan.durationDays} days
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === "announcements" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form
            onSubmit={handlePublish}
            className="rounded-2xl border border-[#EAE5EF] bg-white p-5 space-y-3"
          >
            <h2 className="text-sm font-bold text-[#18121F]">Publish System Announcement</h2>
            <input
              required
              placeholder="Announcement Title"
              value={annForm.title}
              onChange={(e) => setAnnForm({ ...annForm, title: e.target.value })}
              className="h-10 w-full rounded-xl border border-[#EAE5EF] px-3 text-sm"
            />
            <textarea
              required
              rows={3}
              placeholder="Message shown on Business Admin top banner..."
              value={annForm.message}
              onChange={(e) => setAnnForm({ ...annForm, message: e.target.value })}
              className="w-full rounded-xl border border-[#EAE5EF] p-3 text-sm"
            />
            <select
              value={annForm.announcementType}
              onChange={(e) =>
                setAnnForm({
                  ...annForm,
                  announcementType: e.target.value as AdminAnnouncementRecord["announcementType"],
                })
              }
              className="h-10 w-full rounded-xl border border-[#EAE5EF] px-3 text-sm bg-white"
            >
              <option value="information">Information (Blue)</option>
              <option value="important">Important (Amber)</option>
              <option value="maintenance">Maintenance (Amber)</option>
              <option value="service_disruption">Service Disruption (Red)</option>
            </select>
            <button
              type="submit"
              className="h-10 rounded-xl bg-[#581C87] px-4 text-xs font-semibold text-white hover:bg-[#3B0764] cursor-pointer"
            >
              Publish Now
            </button>
          </form>

          <div className="rounded-2xl border border-[#EAE5EF] bg-white p-5 space-y-3">
            <h2 className="text-sm font-bold text-[#18121F]">Announcement History</h2>
            <div className="space-y-3">
              {(annData?.announcements || []).map((a) => (
                <div key={a.id} className="rounded-xl border border-[#EAE5EF] p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#18121F]">{a.title}</span>
                    <span className="rounded-full bg-[#FAF7FC] border border-[#EAE5EF] px-2 py-0.5 text-[10px] font-semibold uppercase">
                      {a.status}
                    </span>
                  </div>
                  <p className="text-xs text-[#716879]">{a.message}</p>
                  {a.status === "active" && (
                    <button
                      type="button"
                      onClick={() => updateAnnStatus.mutate({ id: a.id, status: "cancelled" })}
                      className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                    >
                      Deactivate / Cancel
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === "closures" && (
        <div className="rounded-2xl border border-[#EAE5EF] bg-white divide-y divide-[#EAE5EF]">
          {(closuresData?.requests || []).length === 0 ? (
            <p className="p-6 text-xs text-[#716879] text-center">No business closure requests.</p>
          ) : (
            (closuresData?.requests || []).map((req) => (
              <div key={req.id} className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-[#18121F]">
                    {req.businessName}{" "}
                    <span className="ml-2 rounded-full bg-[#FAF7FC] border border-[#EAE5EF] px-2 py-0.5 text-[10px] uppercase">
                      {req.status.replace("_", " ")}
                    </span>
                  </div>
                  <div className="text-xs text-[#716879]">{req.reason}</div>
                  {req.scheduledDeletionAt && (
                    <div className="text-[11px] text-amber-700 mt-1">
                      Export ends: {req.exportWindowEndsAt?.slice(0, 10)} · Scheduled deletion:{" "}
                      {req.scheduledDeletionAt.slice(0, 10)}
                    </div>
                  )}
                </div>
                {req.status === "requested" && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => decideClosure.mutate({ id: req.id, decision: "approve" })}
                      className="h-8 rounded-lg bg-[#581C87] px-3 text-xs font-semibold text-white cursor-pointer"
                    >
                      Approve (14d Export)
                    </button>
                    <button
                      type="button"
                      onClick={() => decideClosure.mutate({ id: req.id, decision: "reject" })}
                      className="h-8 rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 cursor-pointer"
                    >
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {tab === "audit" && (
        <div className="rounded-2xl border border-[#EAE5EF] bg-white divide-y divide-[#EAE5EF]">
          {(logsData?.logs || []).map((log) => (
            <div key={log.id} className="p-4 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-[#18121F]">{log.description}</div>
                <div className="text-xs text-[#716879]">
                  {log.userName} · {log.action}
                </div>
              </div>
              <div className="text-xs text-[#716879] shrink-0">
                {new Date(log.createdAt).toLocaleString("en-IN")}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
