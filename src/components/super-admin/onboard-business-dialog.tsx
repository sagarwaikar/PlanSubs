"use client";

import React, { useEffect, useState } from "react";
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCurrency } from "@/lib/utils";
import {
  generateBusinessUsernameFromMobile,
  validateIndianMobile10,
} from "@/lib/auth-username";
import { Eye, EyeOff, Loader2, Lock, ShieldCheck } from "lucide-react";
import type { BusinessCategory, SaaSPlan } from "@/types";

interface OnboardBusinessDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plans?: SaaSPlan[];
  onSuccess?: () => void;
}

function addDays(dateStr: string, days: number): string {
  const base = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) {
    return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
  }
  base.setUTCDate(base.getUTCDate() + Math.max(1, days));
  return base.toISOString().slice(0, 10);
}

export function OnboardBusinessDialog({
  open,
  onOpenChange,
  plans: passedPlans,
  onSuccess,
}: OnboardBusinessDialogProps) {
  const today = new Date().toISOString().slice(0, 10);
  const [fetchedPlans, setFetchedPlans] = useState<SaaSPlan[]>([]);
  const plans = passedPlans && passedPlans.length > 0 ? passedPlans : fetchedPlans;
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    name: "",
    ownerName: "",
    category: "gym" as BusinessCategory,
    phone: "",
    email: "",
    address: "",
    upiId: "",
    upiName: "",
    plan: passedPlans?.[0]?.name || "Growth",
    memberLimitOverride: "",
    subscriptionStartDate: today,
    subscriptionEndDate: addDays(today, 30),
    accountStatus: "active" as "active" | "suspended",
    password: "",
    passwordConfirm: "",
    attendanceEnabled: true,
    manualAttendanceEnabled: true,
    qrAttendanceEnabled: false,
  });

  const mobileCheck = validateIndianMobile10(form.phone);
  const generatedUsername = generateBusinessUsernameFromMobile(form.phone);

  useEffect(() => {
    if ((passedPlans && passedPlans.length > 0) || !open) return;
    let active = true;
    fetch("/api/admin/saas-plans")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && Array.isArray(data?.plans) && data.plans.length > 0) {
          setFetchedPlans(data.plans);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [open, passedPlans]);

  const handlePlanChange = (planName: string) => {
    const matched = plans.find((p) => p.name === planName);
    const days = matched?.duration_days || 30;
    setForm((prev) => ({
      ...prev,
      plan: planName,
      subscriptionEndDate: addDays(prev.subscriptionStartDate || today, days),
    }));
  };

  const resetForm = () => {
    setForm({
      name: "",
      ownerName: "",
      category: "gym",
      phone: "",
      email: "",
      address: "",
      upiId: "",
      upiName: "",
      plan: plans[1]?.name || plans[0]?.name || "Growth",
      memberLimitOverride: "",
      subscriptionStartDate: today,
      subscriptionEndDate: addDays(today, 30),
      accountStatus: "active",
      password: "",
      passwordConfirm: "",
      attendanceEnabled: true,
      manualAttendanceEnabled: true,
      qrAttendanceEnabled: false,
    });
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!mobileCheck.ok) {
      setError(mobileCheck.error);
      return;
    }

    if (form.password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }

    if (form.password !== form.passwordConfirm) {
      setError("Password and confirmation password do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/businesses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          memberLimitOverride: form.memberLimitOverride.trim()
            ? Number(form.memberLimitOverride.trim())
            : null,
          phone: mobileCheck.digits,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "Could not onboard business.");
        return;
      }

      window.dispatchEvent(new Event("waikora:admin-updated"));
      resetForm();
      onOpenChange(false);
      onSuccess?.();
    } catch {
      setError("Network error while onboarding business.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogHeader>
        <DialogTitle className="text-[#18121F]">Onboard New Business</DialogTitle>
        <DialogDescription className="text-[#716879]">
          Create a tenant business workspace, assign a SaaS plan, and configure login credentials and attendance access.
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#18121F]">Business Name *</label>
            <Input
              required
              placeholder="e.g. Athlos Fitness Studio"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#18121F]">Business Type *</label>
            <select
              className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F] focus:outline-none focus:ring-2 focus:ring-[#A855F7]/30"
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value as BusinessCategory })}
            >
              <option value="gym">Gym & Fitness</option>
              <option value="coaching">Tuition & Coaching</option>
              <option value="library">Library / Reading Room</option>
              <option value="yoga">Yoga Studio</option>
              <option value="dance">Dance & Music</option>
              <option value="sports">Sports Academy</option>
              <option value="other">Other</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#18121F]">Owner Name *</label>
            <Input
              required
              placeholder="e.g. Rajesh Kumar"
              value={form.ownerName}
              onChange={(e) => setForm({ ...form, ownerName: e.target.value })}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#18121F]">Email (Optional)</label>
            <Input
              type="email"
              placeholder="owner@business.com"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
          </div>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-semibold text-[#18121F]">Business Address</label>
          <Input
            placeholder="Street address, area, city"
            value={form.address}
            onChange={(e) => setForm({ ...form, address: e.target.value })}
          />
        </div>

        {/* Subscription Section */}
        <div className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] p-3.5 space-y-3">
          <div className="text-xs font-semibold text-[#581C87] uppercase tracking-wider">
            SaaS Subscription & Status
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">SaaS Plan</label>
              <select
                className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
                value={form.plan}
                onChange={(e) => handlePlanChange(e.target.value)}
              >
                {plans.length > 0 ? (
                  plans.map((p) => (
                    <option key={p.id} value={p.name}>
                      {p.name} ({formatCurrency(p.price)} · {p.max_members === null ? "Unlimited" : `${p.max_members} members`})
                    </option>
                  ))
                ) : (
                  <>
                    <option value="Starter">Starter (₹999 · 100 members)</option>
                    <option value="Growth">Growth (₹1,999 · 500 members)</option>
                    <option value="Pro">Pro (₹3,499 · 2000 members)</option>
                  </>
                )}
              </select>
              <p className="text-[11px] text-[#716879]">
                Limit:{" "}
                <strong className="text-[#18121F]">
                  {(() => {
                    const m = plans.find((p) => p.name.toLowerCase() === form.plan.toLowerCase());
                    return m ? (m.max_members === null ? "Unlimited" : `${m.max_members} members`) : "Unlimited";
                  })()}
                </strong>
              </p>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Start Date *</label>
              <Input
                type="date"
                required
                value={form.subscriptionStartDate}
                onChange={(e) =>
                  setForm({ ...form, subscriptionStartDate: e.target.value })
                }
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Expiry Date *</label>
              <Input
                type="date"
                required
                value={form.subscriptionEndDate}
                onChange={(e) =>
                  setForm({ ...form, subscriptionEndDate: e.target.value })
                }
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Account Status</label>
              <select
                className="w-full h-9 rounded-lg border border-[#EAE5EF] bg-white px-2.5 text-xs text-[#18121F]"
                value={form.accountStatus}
                onChange={(e) =>
                  setForm({
                    ...form,
                    accountStatus: e.target.value === "suspended" ? "suspended" : "active",
                  })
                }
              >
                <option value="active">Active</option>
                <option value="suspended">Suspended</option>
              </select>
            </div>
          </div>
        </div>

        {/* Business Login Details */}
        <div className="rounded-xl border border-[#EAE5EF] bg-white p-3.5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#581C87] uppercase tracking-wider flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5" /> Business Login Details
            </span>
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              className="text-[11px] font-medium text-[#716879] hover:text-[#581C87] inline-flex items-center gap-1 cursor-pointer"
            >
              {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {showPassword ? "Hide" : "Show"} passwords
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">
                Registered Mobile Number *
              </label>
              <Input
                required
                inputMode="numeric"
                placeholder="10-digit mobile (e.g. 8600872507)"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
              {form.phone.trim() && !mobileCheck.ok ? (
                <p className="text-[11px] text-rose-600">{mobileCheck.error}</p>
              ) : (
                <p className="text-[11px] text-[#716879]">
                  Enter 10 digits (spaces or hyphens are cleaned automatically).
                </p>
              )}
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F] flex items-center gap-1.5">
                Automatically Generated Username
                <span className="inline-flex items-center gap-0.5 rounded bg-[#F3EFF7] px-1.5 py-0.5 text-[10px] font-semibold text-[#581C87]">
                  <Lock className="w-2.5 h-2.5" /> Read-only
                </span>
              </label>
              <Input
                readOnly
                tabIndex={-1}
                value={generatedUsername || ""}
                placeholder="W + 10-digit mobile (e.g. W8600872507)"
                className={`font-mono font-semibold bg-[#FAFAFC] cursor-not-allowed ${
                  generatedUsername
                    ? "text-[#581C87] border-[#D8B4FE]"
                    : "text-[#9B93A3]"
                }`}
              />
              <p className="text-[11px] text-[#716879]">
                Generated once at onboarding. Later mobile edits will not alter this username.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Password *</label>
              <Input
                required
                minLength={8}
                type={showPassword ? "text" : "password"}
                placeholder="Min 8 characters"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Confirm Password *</label>
              <Input
                required
                minLength={8}
                type={showPassword ? "text" : "password"}
                placeholder="Re-enter password"
                value={form.passwordConfirm}
                onChange={(e) => setForm({ ...form, passwordConfirm: e.target.value })}
              />
            </div>
          </div>
        </div>

        {/* Attendance Controls */}
        <div className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] p-3.5 space-y-2.5">
          <div className="text-xs font-semibold text-[#581C87] uppercase tracking-wider">
            Attendance Feature Access (Super Admin Only)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <label className="flex items-center gap-2 rounded-lg border border-[#EAE5EF] bg-white px-3 py-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.attendanceEnabled}
                onChange={(e) =>
                  setForm({
                    ...form,
                    attendanceEnabled: e.target.checked,
                  })
                }
                className="accent-[#581C87] h-4 w-4"
              />
              <span className="font-medium text-[#18121F]">Attendance Module</span>
            </label>
            <label className="flex items-center gap-2 rounded-lg border border-[#EAE5EF] bg-white px-3 py-2 cursor-pointer">
              <input
                type="checkbox"
                disabled={!form.attendanceEnabled}
                checked={form.attendanceEnabled && form.manualAttendanceEnabled}
                onChange={(e) =>
                  setForm({ ...form, manualAttendanceEnabled: e.target.checked })
                }
                className="accent-[#581C87] h-4 w-4"
              />
              <span className="font-medium text-[#18121F]">Manual Attendance</span>
            </label>
            <label className="flex items-center gap-2 rounded-lg border border-[#EAE5EF] bg-white px-3 py-2 cursor-pointer">
              <input
                type="checkbox"
                disabled={!form.attendanceEnabled}
                checked={form.attendanceEnabled && form.qrAttendanceEnabled}
                onChange={(e) =>
                  setForm({ ...form, qrAttendanceEnabled: e.target.checked })
                }
                className="accent-[#581C87] h-4 w-4"
              />
              <span className="font-medium text-[#18121F]">QR Attendance</span>
            </label>
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={submitting}
            className="bg-[#581C87] hover:bg-[#3B0764] text-white"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> Onboarding...
              </>
            ) : (
              "Onboard Business"
            )}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}
