"use client";

import React, { useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Globe,
  Lock,
  PauseCircle,
  QrCode,
  ShieldCheck,
  Sliders,
  Sparkles,
  UserPlus,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import type { Business, MembershipPauseSettings, PlatformGlobalFeatures } from "@/types";

type BusinessFeatureCategory = "all" | "membership" | "attendance" | "growth";
type SuperAdminFeatureCategory = "all" | "attendance" | "membership" | "growth";

interface FeatureToggleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  ariaLabel: string;
}

export function FeatureToggleSwitch({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
}: FeatureToggleSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => {
        if (!disabled) onChange(!checked);
      }}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent,#A855F7)]/50 focus-visible:ring-offset-2 ${
        disabled
          ? "cursor-not-allowed border-slate-200 bg-slate-100 opacity-60"
          : checked
            ? "cursor-pointer border-transparent bg-[var(--brand-primary,#581C87)]"
            : "cursor-pointer border-[#D9CFE3] bg-[#E8E2EE] hover:bg-[#DDD4E6]"
      }`}
    >
      <span
        className={`pointer-events-none inline-block h-4.5 w-4.5 rounded-full bg-white shadow-xs transition-transform duration-200 ${
          checked ? "translate-x-[22px]" : "translate-x-[2px]"
        }`}
      />
    </button>
  );
}

interface BusinessFeatureManagementPanelProps {
  currentBusiness: Business | null | undefined;
  pauseSettings: MembershipPauseSettings;
  setPauseSettings: React.Dispatch<React.SetStateAction<MembershipPauseSettings>>;
  handleSavePauseSettings: (event: React.FormEvent) => void;
  pauseSettingsSaving: boolean;
  pauseSettingsSaved: boolean;
  pauseSettingsError: string;
  gracePeriodDays: number;
  setGracePeriodDays: React.Dispatch<React.SetStateAction<number>>;
  handleSaveGraceSettings: (event: React.FormEvent) => void;
  graceSettingsSaving: boolean;
  graceSettingsSaved: boolean;
  graceSettingsError: string;
  onOpenLocationSettings: () => void;
  onOpenPublicFormSettings: () => void;
}

export function BusinessFeatureManagementPanel({
  currentBusiness,
  pauseSettings,
  setPauseSettings,
  handleSavePauseSettings,
  pauseSettingsSaving,
  pauseSettingsSaved,
  pauseSettingsError,
  gracePeriodDays,
  setGracePeriodDays,
  handleSaveGraceSettings,
  graceSettingsSaving,
  graceSettingsSaved,
  graceSettingsError,
  onOpenLocationSettings,
  onOpenPublicFormSettings,
}: BusinessFeatureManagementPanelProps) {
  const [category, setCategory] = useState<BusinessFeatureCategory>("all");

  const pauseAllowed = currentBusiness?.membership_pause_enabled === true;
  const graceAllowed = currentBusiness?.grace_period_enabled === true;
  const attendanceAllowed = currentBusiness?.attendance_enabled !== false;
  const qrAllowed = attendanceAllowed && currentBusiness?.qr_attendance_enabled === true;
  const leadsAllowed = currentBusiness?.leads_management_enabled !== false;

  const permittedCount = [pauseAllowed, graceAllowed, attendanceAllowed, leadsAllowed].filter(
    Boolean
  ).length;
  const activeCount = [
    pauseAllowed && pauseSettings.enabled,
    graceAllowed,
    attendanceAllowed,
    leadsAllowed,
  ].filter(Boolean).length;

  const membershipCount = (pauseAllowed ? 1 : 0) + (graceAllowed ? 1 : 0);
  const attendanceCount = attendanceAllowed ? 1 : 0;
  const growthCount = leadsAllowed ? 1 : 0;

  const categories: Array<{
    id: BusinessFeatureCategory;
    label: string;
    count: number;
  }> = [
    { id: "all", label: "All Features", count: permittedCount },
    ...(membershipCount > 0
      ? [{ id: "membership" as const, label: "Membership", count: membershipCount }]
      : []),
    ...(attendanceCount > 0
      ? [{ id: "attendance" as const, label: "Attendance & QR", count: attendanceCount }]
      : []),
    ...(growthCount > 0
      ? [{ id: "growth" as const, label: "Growth & Leads", count: growthCount }]
      : []),
  ];

  const effectiveCategory = categories.some((item) => item.id === category) ? category : "all";
  const showMembership =
    membershipCount > 0 && (effectiveCategory === "all" || effectiveCategory === "membership");
  const showAttendance =
    attendanceAllowed && (effectiveCategory === "all" || effectiveCategory === "attendance");
  const showGrowth =
    leadsAllowed && (effectiveCategory === "all" || effectiveCategory === "growth");

  return (
    <div className="space-y-6">
      {/* Header Banner + Summary Metrics */}
      <div className="rounded-2xl border border-[var(--brand-soft-border,#E5DAF1)] bg-gradient-to-br from-white via-white to-[var(--brand-soft,#F3EFF7)]/70 p-5 sm:p-6 shadow-2xs">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-primary,#581C87)] text-white shadow-xs">
              <Sliders className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold tracking-tight text-[#18121F]">
                  Centralized Feature Management
                </h2>
                <Badge className="text-[10px] font-semibold bg-white text-[var(--brand-primary,#581C87)] border border-[var(--brand-soft-border,#E5DAF1)]">
                  <ShieldCheck className="w-3 h-3 mr-1 inline" />
                  Super Admin Governed
                </Badge>
              </div>
              <p className="text-xs sm:text-[13px] text-[#716879] max-w-2xl leading-relaxed">
                Configure business-level features, visibility, and operational rules from one place. Only features enabled by Super Admin are shown here.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="rounded-xl border border-[#EAE5EF] bg-white px-3.5 py-2 text-center min-w-[92px]">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#716879]">
                Permitted
              </div>
              <div className="text-base font-bold text-[#18121F]">
                {permittedCount} <span className="text-xs font-normal text-[#716879]">/ 4</span>
              </div>
            </div>
            <div className="rounded-xl border border-[#EAE5EF] bg-white px-3.5 py-2 text-center min-w-[92px]">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#716879]">
                Active
              </div>
              <div className="text-base font-bold text-emerald-700">{activeCount}</div>
            </div>
          </div>
        </div>

        {/* Hybrid Category Navigation Pills (shown only when at least 1 feature is permitted) */}
        {permittedCount > 0 && (
          <div
            role="tablist"
            aria-label="Feature categories"
            className="mt-5 flex flex-wrap items-center gap-2 border-t border-[#EAE5EF]/80 pt-4"
          >
            {categories.map((item) => {
              const active = effectiveCategory === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setCategory(item.id)}
                  className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                    active
                      ? "bg-[var(--brand-primary,#581C87)] text-white shadow-xs"
                      : "bg-white text-[#52495A] border border-[#EAE5EF] hover:border-[var(--brand-soft-border,#E5DAF1)] hover:text-[var(--brand-primary,#581C87)]"
                  }`}
                >
                  <span>{item.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none ${
                      active ? "bg-white/20 text-white" : "bg-[#F3EFF7] text-[#581C87]"
                    }`}
                  >
                    {item.count}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {permittedCount === 0 && (
        <EmptyState
          icon={<Lock className="w-6 h-6" />}
          title="No optional features enabled"
          description="Your platform administrator has not enabled optional features for this business yet. Contact Super Admin if you need Membership Pause, Grace Period, Attendance, or Leads."
        />
      )}

      {/* Category 1: Membership Controls */}
      {showMembership && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-[#18121F]">Membership Lifecycle</h3>
              <p className="text-xs text-[#716879]">
                Control pause allowances and post-expiry renewal grace windows for member plans.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
            {/* Feature Card: Membership Pause */}
            {pauseAllowed && (
            <div className="rounded-2xl border border-[#EAE5EF] bg-white shadow-2xs overflow-hidden">
              <div className="p-5 flex items-start justify-between gap-4 border-b border-[#F1ECF5]">
                <div className="flex items-start gap-3.5 min-w-0">
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                      pauseAllowed
                        ? "bg-[var(--brand-soft,#F3EFF7)] border-[var(--brand-soft-border,#E5DAF1)] text-[var(--brand-primary,#581C87)]"
                        : "bg-slate-50 border-slate-200 text-slate-400"
                    }`}
                  >
                    <PauseCircle className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-sm font-bold text-[#18121F]">Membership Pause</h4>
                      {pauseAllowed ? (
                        <Badge
                          className={
                            pauseSettings.enabled
                              ? "text-[10px] bg-emerald-50 text-emerald-700 border border-emerald-200"
                              : "text-[10px] bg-amber-50 text-amber-700 border border-amber-200"
                          }
                        >
                          {pauseSettings.enabled ? "Active" : "Turned Off"}
                        </Badge>
                      ) : (
                        <Badge className="text-[10px] bg-slate-100 text-slate-600 border border-slate-200 gap-1">
                          <Lock className="w-2.5 h-2.5" /> Locked by Super Admin
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-[#716879] leading-relaxed">
                      Temporarily pause active memberships and extend expiry dates by actual paused days on resume.
                    </p>
                  </div>
                </div>

                <div className="pt-0.5 shrink-0">
                  <FeatureToggleSwitch
                    checked={pauseAllowed && pauseSettings.enabled}
                    disabled={!pauseAllowed}
                    ariaLabel="Enable membership pauses for this business"
                    onChange={(nextEnabled) =>
                      setPauseSettings((current) => ({ ...current, enabled: nextEnabled }))
                    }
                  />
                </div>
              </div>

              <div className="p-5 bg-[#FAFAFC]/60">
                {!pauseAllowed ? (
                  <div className="flex items-start gap-2.5 rounded-xl border border-slate-200/80 bg-white p-3.5 text-xs text-[#716879]">
                    <Lock className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
                    <span>
                      Membership Pause is disabled for your business by the platform administrator. Contact Super Admin to request access.
                    </span>
                  </div>
                ) : (
                  <form onSubmit={handleSavePauseSettings} className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-semibold text-[#18121F]">
                          Max days / pause
                        </label>
                        <Input
                          type="number"
                          min={1}
                          required
                          value={pauseSettings.max_days_per_pause}
                          onChange={(event) =>
                            setPauseSettings((current) => ({
                              ...current,
                              max_days_per_pause: Number(event.target.value),
                            }))
                          }
                          className="bg-white"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-semibold text-[#18121F]">
                          Max total days
                        </label>
                        <Input
                          type="number"
                          min={pauseSettings.max_days_per_pause}
                          required
                          value={pauseSettings.max_total_days_per_membership}
                          onChange={(event) =>
                            setPauseSettings((current) => ({
                              ...current,
                              max_total_days_per_membership: Number(event.target.value),
                            }))
                          }
                          className="bg-white"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-semibold text-[#18121F]">
                          Max pauses / cycle
                        </label>
                        <Input
                          type="number"
                          min={1}
                          required
                          value={pauseSettings.max_pauses_per_membership}
                          onChange={(event) =>
                            setPauseSettings((current) => ({
                              ...current,
                              max_pauses_per_membership: Number(event.target.value),
                            }))
                          }
                          className="bg-white"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 rounded-xl border border-[#EAE5EF] bg-white px-3.5 py-2.5">
                      <div>
                        <div className="text-xs font-semibold text-[#18121F]">
                          Require pause reason
                        </div>
                        <div className="text-[11px] text-[#716879]">
                          Staff must record a short reason before pausing a membership.
                        </div>
                      </div>
                      <FeatureToggleSwitch
                        checked={pauseSettings.reason_required}
                        ariaLabel="Require staff to enter a pause reason"
                        onChange={(nextVal) =>
                          setPauseSettings((current) => ({
                            ...current,
                            reason_required: nextVal,
                          }))
                        }
                      />
                    </div>

                    {pauseSettingsError && (
                      <p role="alert" className="text-xs font-medium text-rose-700">
                        {pauseSettingsError}
                      </p>
                    )}

                    <div className="flex items-center justify-between gap-3 pt-1">
                      <span className="text-[11px] text-[#716879]">
                        Applies to staff actions on Member Profiles.
                      </span>
                      <div className="flex items-center gap-2.5">
                        {pauseSettingsSaved && (
                          <span role="status" className="text-xs font-semibold text-emerald-700 inline-flex items-center gap-1">
                            <CheckCircle2 className="h-3.5 w-3.5" /> Saved
                          </span>
                        )}
                        <Button
                          type="submit"
                          size="sm"
                          disabled={pauseSettingsSaving}
                          className="bg-[var(--brand-primary,#581C87)] hover:bg-[var(--brand-primary-hover,#3B0764)] text-white"
                        >
                          {pauseSettingsSaving ? "Saving…" : "Save Pause Rules"}
                        </Button>
                      </div>
                    </div>
                  </form>
                )}
              </div>
            </div>
            )}

            {/* Feature Card: Grace Period */}
            {graceAllowed && (
            <div className="rounded-2xl border border-[#EAE5EF] bg-white shadow-2xs overflow-hidden">
              <div className="p-5 flex items-start justify-between gap-4 border-b border-[#F1ECF5]">
                <div className="flex items-start gap-3.5 min-w-0">
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                      graceAllowed
                        ? "bg-[var(--brand-soft,#F3EFF7)] border-[var(--brand-soft-border,#E5DAF1)] text-[var(--brand-primary,#581C87)]"
                        : "bg-slate-50 border-slate-200 text-slate-400"
                    }`}
                  >
                    <Clock className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-sm font-bold text-[#18121F]">Grace Period</h4>
                      {graceAllowed ? (
                        <Badge className="text-[10px] bg-emerald-50 text-emerald-700 border border-emerald-200">
                          {gracePeriodDays} Day{gracePeriodDays === 1 ? "" : "s"} Window
                        </Badge>
                      ) : (
                        <Badge className="text-[10px] bg-slate-100 text-slate-600 border border-slate-200 gap-1">
                          <Lock className="w-2.5 h-2.5" /> Locked by Super Admin
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-[#716879] leading-relaxed">
                      Allow a configurable post-expiry renewal window for new membership cycles without altering original expiry dates.
                    </p>
                  </div>
                </div>
              </div>

              <div className="p-5 bg-[#FAFAFC]/60">
                {!graceAllowed ? (
                  <div className="flex items-start gap-2.5 rounded-xl border border-slate-200/80 bg-white p-3.5 text-xs text-[#716879]">
                    <Lock className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
                    <span>
                      Grace Period is disabled for your business by the platform administrator. Contact Super Admin to enable it.
                    </span>
                  </div>
                ) : (
                  <form onSubmit={handleSaveGraceSettings} className="space-y-4">
                    <div className="space-y-1.5 max-w-xs">
                      <label
                        className="text-[11px] font-semibold text-[#18121F]"
                        htmlFor="grace-period-days"
                      >
                        Grace Period Duration (1–90 calendar days)
                      </label>
                      <Input
                        id="grace-period-days"
                        type="number"
                        min={1}
                        max={90}
                        step={1}
                        required
                        value={gracePeriodDays}
                        onChange={(event) => setGracePeriodDays(Number(event.target.value))}
                        className="bg-white"
                      />
                    </div>

                    {graceSettingsError && (
                      <p role="alert" className="text-xs font-medium text-rose-700">
                        {graceSettingsError}
                      </p>
                    )}

                    <div className="flex items-center justify-between gap-3 pt-1">
                      <span className="text-[11px] text-[#716879]">
                        Applies only to cycles created after activation.
                      </span>
                      <div className="flex items-center gap-2.5">
                        {graceSettingsSaved && (
                          <span role="status" className="text-xs font-semibold text-emerald-700 inline-flex items-center gap-1">
                            <CheckCircle2 className="h-3.5 w-3.5" /> Saved
                          </span>
                        )}
                        <Button
                          type="submit"
                          size="sm"
                          disabled={graceSettingsSaving}
                          className="bg-[var(--brand-primary,#581C87)] hover:bg-[var(--brand-primary-hover,#3B0764)] text-white"
                        >
                          {graceSettingsSaving ? "Saving…" : "Save Grace Period"}
                        </Button>
                      </div>
                    </div>
                  </form>
                )}
              </div>
            </div>
            )}
          </div>
        </section>
      )}

      {/* Category 2 & 3: Attendance & Growth */}
      {(showAttendance || showGrowth) && (
        <section className="space-y-4">
          <div>
            <h3 className="text-sm font-bold text-[#18121F]">Operations & Visibility</h3>
            <p className="text-xs text-[#716879]">
              Attendance check-in entitlements and public lead capture availability.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {showAttendance && (
              <div className="rounded-2xl border border-[#EAE5EF] bg-white p-5 shadow-2xs flex flex-col justify-between gap-4">
                <div className="flex items-start gap-3.5">
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                      attendanceAllowed
                        ? "bg-[var(--brand-soft,#F3EFF7)] border-[var(--brand-soft-border,#E5DAF1)] text-[var(--brand-primary,#581C87)]"
                        : "bg-slate-50 border-slate-200 text-slate-400"
                    }`}
                  >
                    <QrCode className="h-5 w-5" />
                  </div>
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-sm font-bold text-[#18121F]">
                        Attendance & QR Check-In
                      </h4>
                      <Badge
                        className={
                          attendanceAllowed
                            ? "text-[10px] bg-emerald-50 text-emerald-700 border border-emerald-200"
                            : "text-[10px] bg-slate-100 text-slate-600 border border-slate-200 gap-1"
                        }
                      >
                        {!attendanceAllowed ? (
                          <>
                            <Lock className="w-2.5 h-2.5" /> Locked by Super Admin
                          </>
                        ) : qrAllowed ? (
                          "Manual + QR Active"
                        ) : (
                          "Manual Only"
                        )}
                      </Badge>
                    </div>
                    <p className="text-xs text-[#716879] leading-relaxed">
                      Static desk QR self check-in with strict 100 m GPS verification and manual front-desk attendance tracking.
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 pt-3 border-t border-[#F1ECF5]">
                  <span className="text-[11px] font-medium text-[#716879]">
                    {currentBusiness?.attendance_latitude != null &&
                    currentBusiness?.attendance_longitude != null
                      ? "Gym GPS coordinates configured"
                      : "Gym GPS coordinates not set yet"}
                  </span>
                  {attendanceAllowed && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={onOpenLocationSettings}
                      className="text-xs gap-1.5"
                    >
                      Configure Location & QR <ArrowRight className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            )}

            {showGrowth && (
              <>
                <div className="rounded-2xl border border-[#EAE5EF] bg-white p-5 shadow-2xs flex flex-col justify-between gap-4">
                  <div className="flex items-start gap-3.5">
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                        leadsAllowed
                          ? "bg-[var(--brand-soft,#F3EFF7)] border-[var(--brand-soft-border,#E5DAF1)] text-[var(--brand-primary,#581C87)]"
                          : "bg-slate-50 border-slate-200 text-slate-400"
                      }`}
                    >
                      <UserPlus className="h-5 w-5" />
                    </div>
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-sm font-bold text-[#18121F]">
                          Leads Management
                        </h4>
                        <Badge
                          className={
                            leadsAllowed
                              ? "text-[10px] bg-emerald-50 text-emerald-700 border border-emerald-200"
                              : "text-[10px] bg-slate-100 text-slate-600 border border-slate-200 gap-1"
                          }
                        >
                          {leadsAllowed ? "Permitted" : (
                            <>
                              <Lock className="w-2.5 h-2.5" /> Locked by Super Admin
                            </>
                          )}
                        </Badge>
                      </div>
                      <p className="text-xs text-[#716879] leading-relaxed">
                        Capture walk-in and online prospects, track follow-ups, and convert leads to members in one click.
                      </p>
                    </div>
                  </div>
                </div>

                {currentBusiness?.public_website_enabled === true && (
                  <div className="rounded-2xl border border-[#EAE5EF] bg-white p-5 shadow-2xs flex flex-col justify-between gap-4">
                    <div className="flex items-start gap-3.5">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border bg-[var(--brand-soft,#F3EFF7)] border-[var(--brand-soft-border,#E5DAF1)] text-[var(--brand-primary,#581C87)]">
                        <Globe className="h-5 w-5" />
                      </div>
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-sm font-bold text-[#18121F]">
                            Public Website
                          </h4>
                          <Badge className="text-[10px] bg-emerald-50 text-emerald-700 border border-emerald-200">
                            Permitted
                          </Badge>
                        </div>
                        <p className="text-xs text-[#716879] leading-relaxed">
                          Configure your one-page business website, services, photo gallery, contact details, and embedded enquiry form.
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-3 border-t border-[#F1ECF5]">
                      <span className="text-[11px] font-medium text-[#716879]">
                        Manage website content, enquiry form &amp; publishing
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={onOpenPublicFormSettings}
                        className="text-xs gap-1.5"
                      >
                        Manage Public Website <ArrowRight className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

interface SuperAdminGlobalFeaturesPanelProps {
  features: PlatformGlobalFeatures | undefined;
  onChange: (next: PlatformGlobalFeatures) => void;
}

export function SuperAdminGlobalFeaturesPanel({
  features,
  onChange,
}: SuperAdminGlobalFeaturesPanelProps) {
  const [category, setCategory] = useState<SuperAdminFeatureCategory>("all");

  const current: PlatformGlobalFeatures = {
    attendance_enabled: true,
    qr_attendance_enabled: false,
    manual_attendance_enabled: true,
    membership_pause_enabled: false,
    grace_period_enabled: false,
    leads_management_enabled: true,
    ...(features ?? {}),
  };

  const items: Array<{
    key: keyof PlatformGlobalFeatures;
    category: Exclude<SuperAdminFeatureCategory, "all">;
    label: string;
    description: string;
    icon: React.ComponentType<{ className?: string }>;
    requiresAttendance?: boolean;
  }> = [
    {
      key: "attendance_enabled",
      category: "attendance",
      label: "Attendance Module",
      description: "Master switch enabling attendance tracking across newly onboarded businesses.",
      icon: QrCode,
    },
    {
      key: "qr_attendance_enabled",
      category: "attendance",
      label: "QR Attendance Check-In",
      description: "Allow static reception desk QR check-ins with strict 100 m GPS verification.",
      icon: Sparkles,
      requiresAttendance: true,
    },
    {
      key: "manual_attendance_enabled",
      category: "attendance",
      label: "Manual Attendance",
      description: "Allow front-desk staff to mark, check out, and audit member attendance manually.",
      icon: ShieldCheck,
      requiresAttendance: true,
    },
    {
      key: "membership_pause_enabled",
      category: "membership",
      label: "Membership Pause",
      description: "Permit Business Admins to pause memberships and extend expiry dates upon resume.",
      icon: PauseCircle,
    },
    {
      key: "grace_period_enabled",
      category: "membership",
      label: "Grace Period",
      description: "Permit configurable post-expiry renewal grace windows on new membership cycles.",
      icon: Clock,
    },
    {
      key: "leads_management_enabled",
      category: "growth",
      label: "Leads Management",
      description: "Enable the Leads pipeline, follow-ups, and branded Public Enquiry forms.",
      icon: UserPlus,
    },
  ];

  const enabledCount = items.filter((i) => current[i.key]).length;
  const visibleItems =
    category === "all" ? items : items.filter((item) => item.category === category);

  const handleToggle = (key: keyof PlatformGlobalFeatures, nextVal: boolean) => {
    const next: PlatformGlobalFeatures = { ...current, [key]: nextVal };
    if (key === "attendance_enabled" && !nextVal) {
      next.qr_attendance_enabled = false;
      next.manual_attendance_enabled = false;
    }
    onChange(next);
  };

  return (
    <div className="rounded-2xl border border-[#E5DAF1] bg-gradient-to-br from-white via-white to-[#F3EFF7]/55 p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#581C87] text-white shadow-xs">
            <Sliders className="h-4 w-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-[#18121F]">Global Feature Controls</h3>
              <Badge className="text-[10px] bg-white text-[#581C87] border border-[#E5DAF1]">
                {enabledCount} / {items.length} Enabled
              </Badge>
            </div>
            <p className="text-xs text-[#716879] mt-0.5">
              Define platform-wide feature availability. Business Admins can only configure features permitted here or via per-business overrides.
            </p>
          </div>
        </div>
      </div>

      {/* Category Filter Pills */}
      <div className="flex flex-wrap items-center gap-1.5 border-t border-[#EAE5EF] pt-3">
        {(
          [
            { id: "all", label: "All Features" },
            { id: "attendance", label: "Attendance" },
            { id: "membership", label: "Membership" },
            { id: "growth", label: "Growth & Leads" },
          ] as const
        ).map((tab) => {
          const active = category === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategory(tab.id)}
              className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                active
                  ? "bg-[#581C87] text-white shadow-2xs"
                  : "bg-white text-[#52495A] border border-[#EAE5EF] hover:border-[#D7C4EC] hover:text-[#581C87]"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Feature Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {visibleItems.map((item) => {
          const Icon = item.icon;
          const checked = current[item.key];
          const disabled = Boolean(item.requiresAttendance && !current.attendance_enabled);
          return (
            <div
              key={item.key}
              className={`rounded-xl border p-4 transition-all flex flex-col justify-between gap-3 ${
                disabled
                  ? "border-slate-200 bg-slate-50/70 opacity-70"
                  : checked
                    ? "border-[#E5DAF1] bg-white shadow-2xs"
                    : "border-[#EAE5EF] bg-white"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                    checked && !disabled
                      ? "bg-[#F3EFF7] border-[#E5DAF1] text-[#581C87]"
                      : "bg-[#FAFAFC] border-[#EAE5EF] text-[#716879]"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </div>
                <FeatureToggleSwitch
                  checked={checked}
                  disabled={disabled}
                  ariaLabel={item.label}
                  onChange={(nextVal) => handleToggle(item.key, nextVal)}
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#18121F]">{item.label}</span>
                  <Badge
                    className={
                      disabled
                        ? "text-[10px] bg-slate-100 text-slate-600 border border-slate-200"
                        : checked
                          ? "text-[10px] bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : "text-[10px] bg-slate-100 text-slate-600 border border-slate-200"
                    }
                  >
                    {disabled ? "Requires Attendance" : checked ? "Enabled" : "Disabled"}
                  </Badge>
                </div>
                <p className="text-[11px] text-[#716879] leading-relaxed">{item.description}</p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
