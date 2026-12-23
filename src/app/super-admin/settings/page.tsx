"use client";

import React, { useCallback, useEffect, useState } from "react";
import { formatCurrency, formatDate } from "@/lib/utils";
import {
  CheckCircle2,
  Plus,
  Edit3,
  Shield,
  Sliders,
  UserCheck,
  Loader2,
  AlertTriangle,
  Clock,
  Lock,
  Archive,
  RotateCcw,
  Building2,
  Users,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { ExportHistoryPanel } from "@/components/exports/export-history-panel";
import { SuperAdminGlobalFeaturesPanel } from "@/components/settings/feature-management-ui";
import { SystemAnnouncementsPanel } from "@/components/super-admin/system-announcements-panel";
import { PageHeader } from "@/components/ui/page-header";
import { PaginationBar } from "@/components/ui/pagination-bar";
import { useToast } from "@/components/ui/toast";
import type { ActivityLog, PlatformSettings, SaaSBillingCycle, SaaSPlan } from "@/types";

interface SecurityInfo {
  demoAuthEnabled: boolean;
  signedSessionCookies: boolean;
  mysqlConfigured?: boolean;
  supabaseConfigured: boolean;
}

export default function SuperAdminSettingsPage() {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState("plans");
  const [logsPage, setLogsPage] = useState(1);
  const LOGS_PAGE_SIZE = 10;
  const [plans, setPlans] = useState<SaaSPlan[]>([]);
  const [planBusinessCounts, setPlanBusinessCounts] = useState<Record<string, number>>({});
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [security, setSecurity] = useState<SecurityInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  // Plan modal & archive state
  const [planFilter, setPlanFilter] = useState<"active" | "archived">("active");
  const [archivePlanTarget, setArchivePlanTarget] = useState<SaaSPlan | null>(null);
  const [planToggleBusyId, setPlanToggleBusyId] = useState<string | null>(null);
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [savingPlan, setSavingPlan] = useState(false);
  const [planForm, setPlanForm] = useState<{
    id?: string;
    name: string;
    price: number;
    billing_cycle: SaaSBillingCycle;
    custom_cycle_label: string;
    duration_days: number;
    max_members: number | null;
    is_popular: boolean;
    is_active: boolean;
    featuresText: string;
  }>({
    name: "",
    price: 999,
    billing_cycle: "monthly",
    custom_cycle_label: "",
    duration_days: 30,
    max_members: 100,
    is_popular: false,
    is_active: true,
    featuresText: "",
  });

  // Super Admin password change
  const [pwForm, setPwForm] = useState({ currentPassword: "", newPassword: "", confirmPassword: "" });
  const [pwBusy, setPwBusy] = useState(false);

  const applySettingsPayload = useCallback(
    (payload: {
      settings?: PlatformSettings;
      plans?: SaaSPlan[];
      planBusinessCounts?: Record<string, number>;
      logs?: ActivityLog[];
      security?: SecurityInfo;
    }) => {
      setLoadError(null);
      if (payload.settings) setSettings(payload.settings);
      if (Array.isArray(payload.plans)) setPlans(payload.plans);
      if (payload.planBusinessCounts && typeof payload.planBusinessCounts === "object") {
        setPlanBusinessCounts(payload.planBusinessCounts);
      }
      if (Array.isArray(payload.logs)) setLogs(payload.logs);
      if (payload.security) setSecurity(payload.security);
    },
    []
  );

  const loadSettings = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/settings", { cache: "no-store" });
      if (!res.ok) {
        setLoadError("Could not load platform settings. Please try again.");
        return;
      }
      const data = await res.json();
      applySettingsPayload(data || {});
    } catch {
      setLoadError("Network error while loading platform settings.");
    } finally {
      setLoading(false);
    }
  }, [applySettingsPayload]);

  const handleRetryLoadSettings = () => {
    setLoading(true);
    setLoadError(null);
    void loadSettings();
  };

  useEffect(() => {
    let active = true;
    fetch("/api/admin/settings", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) {
          if (active) setLoadError("Could not load platform settings. Please try again.");
          return;
        }
        const data = await res.json();
        if (active) applySettingsPayload(data || {});
      })
      .catch(() => {
        if (active) setLoadError("Network error while loading platform settings.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [applySettingsPayload]);

  const showToast = (type: "success" | "error", text: string) => {
    setFeedback({ type, text });
    toast({
      variant: type,
      title: text,
    });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 5000);
  };

  const openCreatePlan = () => {
    setPlanForm({
      id: undefined,
      name: "",
      price: 1499,
      billing_cycle: "monthly",
      custom_cycle_label: "",
      duration_days: 30,
      max_members: 250,
      is_popular: false,
      is_active: true,
      featuresText: "Up to 250 Members\nWhatsApp Renewal Reminders\nPublic Enquiry Form",
    });
    setPlanModalOpen(true);
  };

  const openEditPlan = (plan: SaaSPlan) => {
    setPlanForm({
      id: plan.id,
      name: plan.name,
      price: plan.price,
      billing_cycle: plan.billing_cycle || "monthly",
      custom_cycle_label: plan.custom_cycle_label || "",
      duration_days: plan.duration_days || 30,
      max_members: plan.max_members ?? null,
      is_popular: Boolean(plan.is_popular),
      is_active: plan.is_active !== false,
      featuresText: (plan.features || []).join("\n"),
    });
    setPlanModalOpen(true);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    const features = planForm.featuresText
      .split("\n")
      .map((f) => f.trim())
      .filter(Boolean);
    if (!planForm.name.trim() || planForm.price <= 0 || features.length === 0) {
      showToast("error", "Plan name, positive price, and at least one feature are required.");
      return;
    }

    setSavingPlan(true);
    try {
      const res = await fetch("/api/admin/saas-plans", {
        method: planForm.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: planForm.id,
          name: planForm.name,
          price: Number(planForm.price),
          billing_cycle: planForm.billing_cycle,
          custom_cycle_label: planForm.custom_cycle_label,
          duration_days: Number(planForm.duration_days),
          max_members: planForm.max_members === null ? null : Number(planForm.max_members),
          is_popular: planForm.is_popular,
          is_active: planForm.is_active,
          features,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data?.error || "Could not save SaaS plan.");
        return;
      }
      setPlanModalOpen(false);
      await loadSettings();
      showToast("success", `SaaS plan "${planForm.name}" saved.`);
    } catch {
      showToast("error", "Network error saving SaaS plan.");
    } finally {
      setSavingPlan(false);
    }
  };

  const handleTogglePlanArchive = async (plan: SaaSPlan, nextActive: boolean) => {
    setPlanToggleBusyId(plan.id);
    try {
      const res = await fetch("/api/admin/saas-plans", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: plan.id,
          name: plan.name,
          price: Number(plan.price),
          billing_cycle: plan.billing_cycle || "monthly",
          custom_cycle_label: plan.custom_cycle_label || "",
          duration_days: Number(plan.duration_days || 30),
          max_members: plan.max_members ?? null,
          is_popular: Boolean(plan.is_popular),
          is_active: nextActive,
          features: plan.features || [],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast("error", data?.error || "Could not update SaaS plan status.");
        return;
      }
      setArchivePlanTarget(null);
      await loadSettings();
      showToast(
        "success",
        nextActive
          ? `SaaS plan "${plan.name}" restored to Active.`
          : `SaaS plan "${plan.name}" archived.`
      );
    } catch {
      showToast("error", "Network error updating SaaS plan.");
    } finally {
      setPlanToggleBusyId(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSavingSettings(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      if (!res.ok) {
        showToast("error", "Could not save platform settings.");
        return;
      }
      await loadSettings();
      showToast("success", "Platform settings persisted successfully.");
    } catch {
      showToast("error", "Network error saving settings.");
    } finally {
      setSavingSettings(false);
    }
  };

  const handleUpdateSuperAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pwForm.currentPassword) {
      showToast("error", "Current password is required.");
      return;
    }
    if (pwForm.newPassword.length < 8) {
      showToast("error", "Password must be at least 8 characters.");
      return;
    }
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      showToast("error", "Passwords do not match.");
      return;
    }

    setPwBusy(true);
    try {
      const response = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword: pwForm.currentPassword,
          newPassword: pwForm.newPassword,
          confirmPassword: pwForm.confirmPassword,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
      };
      if (!response.ok) {
        showToast("error", payload.error || "Could not update password.");
        return;
      }
      setPwForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
      showToast("success", payload.message || "Super Admin password updated.");
    } catch {
      showToast("error", "Network error while updating password.");
    } finally {
      setPwBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="p-10 text-center text-xs text-[#5F5768] flex items-center justify-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-[#581C87]" /> Loading platform settings...
      </div>
    );
  }

  if (!settings) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-center space-y-3">
        <p className="text-sm font-semibold text-rose-900">
          {loadError || "Platform settings are currently unavailable."}
        </p>
        <Button type="button" size="sm" variant="outline" onClick={handleRetryLoadSettings}>
          Retry
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<Sliders className="w-5 h-5" />}
        title="Platform Settings"
        description="Configure MemSubs SaaS subscription plans, platform defaults, admin profile, and security audit logs."
      />

      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-center gap-2 ${
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-700"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="flex flex-wrap h-auto p-1 rounded-xl">
          <TabsTrigger value="plans" className="text-xs">
            SaaS Plans & Pricing
          </TabsTrigger>
          <TabsTrigger value="general" className="text-xs">
            General Platform
          </TabsTrigger>
          <TabsTrigger value="announcements" className="text-xs">
            System Announcements
          </TabsTrigger>
          <TabsTrigger value="account" className="text-xs">
            Super Admin Account
          </TabsTrigger>
          <TabsTrigger value="security" className="text-xs">
            Security & Audit Logs
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: SAAS PLANS & PRICING */}
        <TabsContent value="plans" className="space-y-4 mt-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#18121F]">SaaS Subscription Plans</h2>
              <p className="text-xs text-[#5F5768]">
                Persisted plans available when onboarding businesses or processing renewals. Archive unused plans without affecting existing tenants.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] p-1">
                <button
                  type="button"
                  onClick={() => setPlanFilter("active")}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    planFilter === "active"
                      ? "bg-white text-[#581C87] shadow-2xs"
                      : "text-[#5F5768] hover:text-[#18121F]"
                  }`}
                >
                  Active ({plans.filter((p) => p.is_active !== false).length})
                </button>
                <button
                  type="button"
                  onClick={() => setPlanFilter("archived")}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    planFilter === "archived"
                      ? "bg-white text-[#581C87] shadow-2xs"
                      : "text-[#5F5768] hover:text-[#18121F]"
                  }`}
                >
                  Archived ({plans.filter((p) => p.is_active === false).length})
                </button>
              </div>
              <Button
                size="sm"
                onClick={openCreatePlan}
                className="text-xs gap-1.5 bg-[#581C87] hover:bg-[#3B0764] text-white"
              >
                <Plus className="w-3.5 h-3.5" /> Add SaaS Plan
              </Button>
            </div>
          </div>

          {(() => {
            const visiblePlans = plans.filter((p) =>
              planFilter === "active" ? p.is_active !== false : p.is_active === false
            );
            if (visiblePlans.length === 0) {
              return (
                <div className="rounded-2xl border border-dashed border-[#EAE5EF] bg-[#FAFAFC] p-10 text-center text-xs text-[#5F5768]">
                  {planFilter === "archived"
                    ? "No archived SaaS plans."
                    : "No active SaaS plans. Click Add SaaS Plan to create one."}
                </div>
              );
            }
            return (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {visiblePlans.map((plan) => {
                  const isPlanActive = plan.is_active !== false;
                  const busy = planToggleBusyId === plan.id;
                  return (
                    <Card
                      key={plan.id}
                      className={`border-[#EAE5EF] bg-white flex flex-col justify-between ${
                        plan.is_popular && isPlanActive ? "ring-1 ring-[#9333EA]/40" : ""
                      }`}
                    >
                      <CardContent className="p-5 space-y-4">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <h3 className="text-base font-bold text-[#18121F]">{plan.name}</h3>
                              {plan.is_popular && (
                                <Badge className="text-[10px] bg-[#581C87] text-white">Popular</Badge>
                              )}
                            </div>
                            <div className="text-xs text-[#5F5768] capitalize mt-0.5">
                              {plan.billing_cycle.replace("_", " ")} • {plan.duration_days || 30} days
                            </div>
                          </div>
                          <Badge
                            variant={isPlanActive ? "success" : "secondary"}
                            className="text-[10px]"
                          >
                            {isPlanActive ? "Active" : "Archived"}
                          </Badge>
                        </div>

                        <div>
                          <span className="text-2xl font-bold text-[#581C87] tabular-nums">
                            {formatCurrency(plan.price)}
                          </span>
                          <span className="text-xs text-[#5F5768]">
                            {" "}
                            / {plan.custom_cycle_label || plan.billing_cycle.replace("_", " ")}
                          </span>
                        </div>

                        {(() => {
                          const activeBizCount = planBusinessCounts[plan.id] ?? 0;
                          const isUnusedActive = isPlanActive && activeBizCount === 0;
                          return (
                            <div className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] px-3.5 py-2.5 space-y-2 text-xs">
                              <div className="flex items-center justify-between gap-2 text-[#5F5768]">
                                <span className="inline-flex items-center gap-1.5">
                                  <Users className="w-3.5 h-3.5 text-[#716879]" aria-hidden={true} />
                                  Member Limit
                                </span>
                                <strong className="text-[#18121F] font-semibold tabular-nums">
                                  {plan.max_members === null
                                    ? "Unlimited"
                                    : `Up to ${plan.max_members}`}
                                </strong>
                              </div>
                              <div className="h-px bg-[#EAE5EF]" />
                              <div className="flex items-center justify-between gap-2 text-[#5F5768]">
                                <span className="inline-flex items-center gap-1.5">
                                  <Building2
                                    className="w-3.5 h-3.5 text-[#716879]"
                                    aria-hidden={true}
                                  />
                                  Active Businesses
                                </span>
                                <span className="inline-flex items-center gap-1.5">
                                  <strong
                                    className={`tabular-nums ${
                                      activeBizCount > 0
                                        ? "text-[#18121F] font-semibold"
                                        : "text-[#716879] font-medium"
                                    }`}
                                  >
                                    {activeBizCount === 0
                                      ? "0"
                                      : `${activeBizCount} ${
                                          activeBizCount === 1 ? "business" : "businesses"
                                        }`}
                                  </strong>
                                  {isUnusedActive && (
                                    <span className="rounded-full bg-[#F3EFF7] px-2 py-0.5 text-[10px] font-medium text-[#5F5768]">
                                      Unused
                                    </span>
                                  )}
                                </span>
                              </div>
                            </div>
                          );
                        })()}

                        <ul className="space-y-1.5 text-xs text-[#5F5768]">
                          {(plan.features || []).map((feat, i) => (
                            <li key={i} className="flex items-start gap-2">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                              <span>{feat}</span>
                            </li>
                          ))}
                        </ul>
                      </CardContent>
                      <div className="p-4 pt-0 flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openEditPlan(plan)}
                          className="flex-1 text-xs gap-1.5 border-[#EAE5EF] text-[#581C87] hover:bg-[#F3EFF7]"
                        >
                          <Edit3 className="w-3.5 h-3.5" /> Edit
                        </Button>
                        {isPlanActive ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => setArchivePlanTarget(plan)}
                            className="text-xs gap-1.5 border-slate-200 text-slate-700 hover:bg-slate-50"
                          >
                            <Archive className="w-3.5 h-3.5" /> Archive
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => void handleTogglePlanArchive(plan, true)}
                            className="text-xs gap-1.5 border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                          >
                            <RotateCcw className="w-3.5 h-3.5" /> Restore
                          </Button>
                        )}
                      </div>
                    </Card>
                  );
                })}
              </div>
            );
          })()}

          <ConfirmDialog
            open={Boolean(archivePlanTarget)}
            onOpenChange={(open) => {
              if (!open) setArchivePlanTarget(null);
            }}
            title={`Archive "${archivePlanTarget?.name}" plan?`}
            description="Archived SaaS plans are hidden from new business onboarding but remain preserved for existing businesses already subscribed to them. You can restore the plan anytime."
            confirmLabel="Archive Plan"
            destructive
            loading={Boolean(archivePlanTarget && planToggleBusyId === archivePlanTarget.id)}
            onConfirm={() => {
              if (archivePlanTarget) void handleTogglePlanArchive(archivePlanTarget, false);
            }}
          />
        </TabsContent>

        {/* TAB 2: GENERAL PLATFORM SETTINGS */}
        <TabsContent value="general" className="mt-5">
          <Card className="border-[#EAE5EF] bg-white">
            <CardHeader className="p-5 pb-3">
              <CardTitle className="text-base font-semibold text-[#18121F] flex items-center gap-2">
                <Sliders className="w-4 h-4 text-[#581C87]" /> General Platform Configuration
              </CardTitle>
              <CardDescription className="text-xs text-[#5F5768]">
                Persisted defaults used across onboarding, billing, and renewal reminders.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-5 pt-2">
              <form onSubmit={handleSaveSettings} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#18121F]">Platform Name</label>
                    <Input
                      value={settings.platform_name}
                      onChange={(e) =>
                        setSettings({ ...settings, platform_name: e.target.value })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#18121F]">Support Email</label>
                    <Input
                      type="email"
                      value={settings.support_email}
                      onChange={(e) =>
                        setSettings({ ...settings, support_email: e.target.value })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#18121F]">Support Phone</label>
                    <Input
                      value={settings.support_phone}
                      onChange={(e) =>
                        setSettings({ ...settings, support_phone: e.target.value })
                      }
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#18121F]">Default Currency</label>
                    <Input
                      value={settings.default_currency}
                      onChange={(e) =>
                        setSettings({ ...settings, default_currency: e.target.value })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#18121F]">Default Timezone</label>
                    <Input
                      value={settings.default_timezone}
                      onChange={(e) =>
                        setSettings({ ...settings, default_timezone: e.target.value })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#18121F]">Default Trial Days</label>
                    <Input
                      type="number"
                      min={1}
                      value={settings.default_trial_days}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          default_trial_days: Number(e.target.value),
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#18121F]">
                      Renewal Reminder Window (Days)
                    </label>
                    <Input
                      type="number"
                      min={1}
                      value={settings.renewal_reminder_days}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          renewal_reminder_days: Number(e.target.value),
                        })
                      }
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#18121F]">
                    SaaS Renewal WhatsApp Alert Template
                  </label>
                  <textarea
                    rows={3}
                    className="w-full rounded-lg border border-[#EAE5EF] bg-white p-3 text-xs text-[#18121F] focus:outline-none focus:ring-2 focus:ring-[#A855F7]/30"
                    value={settings.renewal_alert_template}
                    onChange={(e) =>
                      setSettings({ ...settings, renewal_alert_template: e.target.value })
                    }
                  />
                  <p className="text-[11px] text-[#5F5768]">
                    Placeholders: <code>{"{business_name}"}</code>, <code>{"{plan_name}"}</code>,{" "}
                    <code>{"{expiry_date}"}</code>
                  </p>
                </div>

                <SuperAdminGlobalFeaturesPanel
                  features={settings.global_features}
                  onChange={(next) => setSettings({ ...settings, global_features: next })}
                />

                <div className="flex justify-end">
                  <Button
                    type="submit"
                    disabled={savingSettings}
                    className="bg-[#581C87] hover:bg-[#3B0764] text-white text-xs"
                  >
                    {savingSettings ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                    ) : null}
                    Save Platform Settings
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </TabsContent>

        {/* SYSTEM ANNOUNCEMENTS */}
        <TabsContent value="announcements" className="mt-5">
          <SystemAnnouncementsPanel onNotify={showToast} />
        </TabsContent>

        {/* TAB 3: SUPER ADMIN ACCOUNT */}
        <TabsContent value="account" className="grid grid-cols-1 lg:grid-cols-2 gap-5 mt-5">
          <Card className="border-[#EAE5EF] bg-white">
            <CardHeader className="p-5 pb-3">
              <CardTitle className="text-sm font-semibold text-[#18121F] flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-[#581C87]" /> Super Admin Profile
              </CardTitle>
            </CardHeader>
            <CardContent className="p-5 pt-2">
              <form onSubmit={handleSaveSettings} className="space-y-4">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#18121F]">Display Name</label>
                  <Input
                    value={settings.super_admin_name}
                    onChange={(e) =>
                      setSettings({ ...settings, super_admin_name: e.target.value })
                    }
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#18121F]">Admin Email</label>
                  <Input
                    type="email"
                    value={settings.super_admin_email}
                    onChange={(e) =>
                      setSettings({ ...settings, super_admin_email: e.target.value })
                    }
                  />
                </div>
                <Button
                  type="submit"
                  disabled={savingSettings}
                  className="bg-[#581C87] hover:bg-[#3B0764] text-white text-xs"
                >
                  Save Profile
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card className="border-[#EAE5EF] bg-white">
            <CardHeader className="p-5 pb-3">
              <CardTitle className="text-sm font-semibold text-[#18121F] flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#581C87]" /> Change Super Admin Password
              </CardTitle>
              <CardDescription className="text-xs text-[#5F5768]">
                Update your platform master account password.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-5 pt-2">
              <form onSubmit={handleUpdateSuperAdminPassword} className="space-y-4">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#18121F]">Current Password</label>
                  <Input
                    type="password"
                    autoComplete="current-password"
                    required
                    value={pwForm.currentPassword}
                    onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#18121F]">New Password</label>
                  <Input
                    type="password"
                    minLength={8}
                    required
                    value={pwForm.newPassword}
                    onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#18121F]">Confirm Password</label>
                  <Input
                    type="password"
                    minLength={8}
                    required
                    value={pwForm.confirmPassword}
                    onChange={(e) => setPwForm({ ...pwForm, confirmPassword: e.target.value })}
                  />
                </div>
                <Button
                  type="submit"
                  disabled={pwBusy}
                  variant="outline"
                  className="text-xs border-[#EAE5EF] text-[#581C87] hover:bg-[#F3EFF7]"
                >
                  {pwBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : null}
                  Update Password
                </Button>
              </form>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 4: SECURITY & AUDIT LOGS */}
        <TabsContent value="security" className="space-y-5 mt-5">
          <Card className="border-[#EAE5EF] bg-white">
            <CardHeader className="p-5 pb-3">
              <CardTitle className="text-sm font-semibold text-[#18121F] flex items-center gap-2">
                <Shield className="w-4 h-4 text-[#581C87]" /> Platform Security Posture
              </CardTitle>
            </CardHeader>
            <CardContent className="p-5 pt-1 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5">
                  <div className="font-semibold text-emerald-900">Signed Session Cookies</div>
                  <div className="text-emerald-700 mt-0.5">
                    HMAC-SHA256 verified HttpOnly cookies enabled.
                  </div>
                </div>
                <div className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] p-3.5">
                  <div className="font-semibold text-[#18121F]">Demo Auth Mode</div>
                  <div className="text-[#5F5768] mt-0.5">
                    {security?.demoAuthEnabled
                      ? "Active (development / explicit override)"
                      : "Disabled in production"}
                  </div>
                </div>
                <div className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] p-3.5">
                  <div className="font-semibold text-[#18121F]">Database Backend</div>
                  <div className="text-[#5F5768] mt-0.5">
                    {security?.mysqlConfigured
                      ? "MySQL (Prisma ORM) connected"
                      : security?.supabaseConfigured
                        ? "Supabase PostgreSQL connected"
                        : "Local JSON persistence (.memsubs-local-data)"}
                  </div>
                </div>
              </div>

              <form
                onSubmit={handleSaveSettings}
                className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-[#EAE5EF]"
              >
                <label className="flex items-center gap-2 text-xs text-[#18121F] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.enforce_strong_passwords}
                    onChange={(e) =>
                      setSettings({ ...settings, enforce_strong_passwords: e.target.checked })
                    }
                    className="accent-[#581C87] h-4 w-4"
                  />
                  Enforce minimum 8-character password policy for onboarded businesses
                </label>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-[#5F5768]">Session TTL (days):</span>
                  <Input
                    type="number"
                    min={1}
                    max={90}
                    className="w-20 h-8 text-xs"
                    value={settings.session_timeout_days}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        session_timeout_days: Number(e.target.value),
                      })
                    }
                  />
                  <Button
                    type="submit"
                    size="sm"
                    disabled={savingSettings}
                    className="bg-[#581C87] hover:bg-[#3B0764] text-white text-xs"
                  >
                    Save Policy
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card className="border-[#EAE5EF] bg-white">
            <CardContent className="p-5">
              <ExportHistoryPanel scope="platform" />
            </CardContent>
          </Card>

          <Card className="border-[#EAE5EF] bg-white">
            <CardHeader className="p-5 pb-3">
              <CardTitle className="text-sm font-semibold text-[#18121F]">
                Platform Audit Logs ({logs.length})
              </CardTitle>
              <CardDescription className="text-xs text-[#5F5768]">
                Chronological history of onboarding, renewals, payments, feature access, and settings changes.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-5 pt-0 space-y-2">
              {logs.length === 0 ? (
                <p className="text-xs text-[#5F5768] py-6 text-center">No audit logs recorded yet.</p>
              ) : (
                <>
                  {logs
                    .slice(
                      (Math.min(logsPage, Math.max(1, Math.ceil(logs.length / LOGS_PAGE_SIZE))) - 1) *
                        LOGS_PAGE_SIZE,
                      Math.min(logsPage, Math.max(1, Math.ceil(logs.length / LOGS_PAGE_SIZE))) *
                        LOGS_PAGE_SIZE
                    )
                    .map((log) => (
                      <div
                        key={log.id}
                        className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 rounded-lg border border-[#EAE5EF] bg-[#FAFAFC] px-4 py-2.5 text-xs"
                      >
                        <div>
                          <span className="font-semibold text-[#18121F]">{log.action}</span>
                          <p className="text-[#5F5768]">{log.description}</p>
                        </div>
                        <div className="text-[11px] text-[#5F5768] whitespace-nowrap inline-flex items-center gap-1.5 shrink-0">
                          <Clock className="w-3 h-3" />
                          {formatDate(log.created_at)} • {log.user_name}
                        </div>
                      </div>
                    ))}
                  <div className="pt-2">
                    <PaginationBar
                      page={Math.min(
                        logsPage,
                        Math.max(1, Math.ceil(logs.length / LOGS_PAGE_SIZE))
                      )}
                      pageSize={LOGS_PAGE_SIZE}
                      totalItems={logs.length}
                      onPageChange={setLogsPage}
                      itemLabel="logs"
                    />
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Add/Edit SaaS Plan Modal */}
      <Dialog open={planModalOpen} onOpenChange={setPlanModalOpen}>
        <DialogHeader>
          <DialogTitle className="text-[#18121F]">
            {planForm.id ? "Edit SaaS Plan" : "Create SaaS Plan"}
          </DialogTitle>
          <DialogDescription className="text-[#5F5768]">
            Configure plan pricing, billing duration, member capacity, and included features.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSavePlan} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Plan Name *</label>
              <Input
                required
                placeholder="e.g. Growth"
                value={planForm.name}
                onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Price (₹) *</label>
              <Input
                type="number"
                min={1}
                required
                value={planForm.price}
                onChange={(e) => setPlanForm({ ...planForm, price: Number(e.target.value) })}
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Billing Cycle</label>
              <select
                className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs"
                value={planForm.billing_cycle}
                onChange={(e) => {
                  const cycle = e.target.value as SaaSBillingCycle;
                  const daysMap: Record<SaaSBillingCycle, number> = {
                    monthly: 30,
                    quarterly: 90,
                    half_yearly: 180,
                    annual: 365,
                    custom: planForm.duration_days || 30,
                  };
                  setPlanForm({
                    ...planForm,
                    billing_cycle: cycle,
                    duration_days: daysMap[cycle],
                  });
                }}
              >
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="half_yearly">Half-Yearly</option>
                <option value="annual">Annual</option>
                <option value="custom">Custom</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Duration (Days)</label>
              <Input
                type="number"
                min={1}
                value={planForm.duration_days}
                onChange={(e) =>
                  setPlanForm({ ...planForm, duration_days: Number(e.target.value) })
                }
              />
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-[#18121F]">Max Members</label>
                <label className="inline-flex items-center gap-1 text-[11px] text-[#581C87] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={planForm.max_members === null}
                    onChange={(e) =>
                      setPlanForm({
                        ...planForm,
                        max_members: e.target.checked ? null : 100,
                      })
                    }
                    className="accent-[#581C87] h-3.5 w-3.5"
                  />
                  Unlimited
                </label>
              </div>
              {planForm.max_members === null ? (
                <div className="h-9 flex items-center rounded-lg border border-[#EAE5EF] bg-[#FAFAFC] px-3 text-xs font-semibold text-[#581C87]">
                  Unlimited
                </div>
              ) : (
                <Input
                  type="number"
                  min={1}
                  value={planForm.max_members}
                  onChange={(e) =>
                    setPlanForm({
                      ...planForm,
                      max_members: Math.max(1, Number(e.target.value) || 1),
                    })
                  }
                />
              )}
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#18121F]">
              Included Features (one per line) *
            </label>
            <textarea
              rows={4}
              required
              className="w-full rounded-lg border border-[#EAE5EF] bg-white p-2.5 text-xs text-[#18121F]"
              value={planForm.featuresText}
              onChange={(e) => setPlanForm({ ...planForm, featuresText: e.target.value })}
            />
          </div>

          <div className="flex items-center gap-5 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={planForm.is_popular}
                onChange={(e) => setPlanForm({ ...planForm, is_popular: e.target.checked })}
                className="accent-[#581C87] h-4 w-4"
              />
              Mark as Popular
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={planForm.is_active}
                onChange={(e) => setPlanForm({ ...planForm, is_active: e.target.checked })}
                className="accent-[#581C87] h-4 w-4"
              />
              Active Plan
            </label>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPlanModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={savingPlan}
              className="bg-[#581C87] hover:bg-[#3B0764] text-white"
            >
              {savingPlan ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : null}
              Save Plan
            </Button>
          </DialogFooter>
        </form>
      </Dialog>
    </div>
  );
}
