"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { generateBusinessUsernameFromMobile, validateIndianMobile10 } from "@/lib/auth-username";
import { processSafeLogoUpload } from "@/lib/brand-themes";
import type { BusinessCategory, SaaSPlan } from "@/types";
import { IndiaAddressFields } from "@/components/forms/india-address-fields";

function addDays(date: string, days: number) {
  const base = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) return date;
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

export default function AddBusinessPage() {
  const router = useRouter();
  const today = new Date().toISOString().slice(0, 10);
  const [plans, setPlans] = useState<SaaSPlan[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: "",
    category: "gym" as BusinessCategory,
    email: "",
    phone: "",
    address: "",
    city: "",
    state: "",
    pinCode: "",
    logoUrl: "",
    ownerName: "",
    ownerMobile: "",
    ownerEmail: "",
    password: "",
    passwordConfirm: "",
    accountStatus: "active" as "active" | "suspended",
    plan: "Growth",
    memberLimitOverride: "",
    subscriptionStartDate: today,
    subscriptionEndDate: addDays(today, 30),
    subscriptionStatus: "active",
    attendanceEnabled: true,
    manualAttendanceEnabled: true,
    qrAttendanceEnabled: false,
    membershipPauseEnabled: false,
    gracePeriodEnabled: false,
    leadsManagementEnabled: false,
  });

  useEffect(() => {
    void fetch("/api/admin/saas-plans", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (Array.isArray(data?.plans) && data.plans.length) {
          const activePlans = data.plans.filter((p: SaaSPlan) => p.is_active !== false);
          const usablePlans = activePlans.length > 0 ? activePlans : data.plans;
          setPlans(usablePlans);
          const growth = usablePlans.find((p: SaaSPlan) => p.name === "Growth") || usablePlans[0];
          setForm((prev) => ({
            ...prev,
            plan: growth.name,
            subscriptionEndDate: addDays(prev.subscriptionStartDate, growth.duration_days || 30),
          }));
        }
      })
      .catch(() => undefined);
  }, []);

  const mobileCheck = validateIndianMobile10(form.ownerMobile || form.phone);
  const username = generateBusinessUsernameFromMobile(form.ownerMobile || form.phone);
  const selectedPlan = plans.find((item) => item.name.toLowerCase() === form.plan.toLowerCase());
  const selectedPlanLimitLabel = selectedPlan
    ? selectedPlan.max_members === null
      ? "Unlimited"
      : `${selectedPlan.max_members} members`
    : "Unlimited";

  const handlePlanChange = (planName: string) => {
    const plan = plans.find((item) => item.name === planName);
    setForm((prev) => ({
      ...prev,
      plan: planName,
      subscriptionEndDate: addDays(prev.subscriptionStartDate, plan?.duration_days || 30),
    }));
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!form.name.trim() || !form.ownerName.trim()) {
      setError("Business name and owner name are required.");
      return;
    }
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
    if (form.subscriptionEndDate < form.subscriptionStartDate) {
      setError("Subscription expiry date must be after the start date.");
      return;
    }

    setSubmitting(true);
    try {
      const fullAddress = [form.address, form.city, form.state, form.pinCode]
        .map((value) => value.trim())
        .filter(Boolean)
        .join(", ");
      const response = await fetch("/api/admin/businesses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name,
          category: form.category,
          phone: mobileCheck.digits,
          email: form.ownerEmail || form.email,
          address: fullAddress,
          ownerName: form.ownerName,
          ownerMobile: form.ownerMobile,
          ownerEmail: form.ownerEmail,
          logoUrl: form.logoUrl,
          plan: form.plan,
          memberLimitOverride: form.memberLimitOverride.trim()
            ? Number(form.memberLimitOverride.trim())
            : null,
          subscriptionStartDate: form.subscriptionStartDate,
          subscriptionEndDate: form.subscriptionEndDate,
          accountStatus: form.accountStatus,
          password: form.password,
          passwordConfirm: form.passwordConfirm,
          attendanceEnabled: form.attendanceEnabled,
          manualAttendanceEnabled: form.manualAttendanceEnabled,
          qrAttendanceEnabled: form.qrAttendanceEnabled,
          membershipPauseEnabled: form.membershipPauseEnabled,
          gracePeriodEnabled: form.gracePeriodEnabled,
          leadsManagementEnabled: form.leadsManagementEnabled,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data?.error || "Could not add the business.");
        return;
      }
      window.dispatchEvent(new Event("memsubs:admin-updated"));
      router.push(`/super-admin/businesses/${data.business.id}`);
    } catch {
      setError("Network error while adding the business.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <Link href="/super-admin/businesses" className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#716879] hover:text-[#581C87]">
          <ArrowLeft className="w-4 h-4" /> Back to Businesses
        </Link>
      </div>

      <div>
        <h1 className="text-2xl font-bold text-[#18121F]">Add Business</h1>
        <p className="mt-1 text-sm text-[#716879]">Create a tenant account and assign its initial subscription.</p>
      </div>

      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">{error}</div>}

      <form onSubmit={handleSubmit} className="space-y-5">
        <Card className="border-[#EAE5EF] bg-white">
          <CardHeader className="p-5 pb-3"><CardTitle className="text-sm">Business Information</CardTitle><CardDescription>Primary business and contact details.</CardDescription></CardHeader>
          <CardContent className="p-5 pt-2 grid grid-cols-1 md:grid-cols-2 gap-4">
            <Field label="Business Name *"><Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Elite Fitness Studio" /></Field>
            <Field label="Business Category *">
              <select className="h-9 w-full rounded-lg border border-[#EAE5EF] bg-white px-3 text-sm" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as BusinessCategory })}>
                <option value="gym">Gym & Fitness</option><option value="coaching">Tuition & Coaching</option><option value="library">Library / Reading Room</option><option value="yoga">Yoga Studio</option><option value="dance">Dance & Music</option><option value="sports">Sports Academy</option><option value="other">Other</option>
              </select>
            </Field>
            <Field label="Business Email"><Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="business@example.com" /></Field>
            <Field label="Business Contact Number"><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="10-digit mobile number" /></Field>
            <div className="md:col-span-2"><Field label="Business Address"><Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Street, area or building" /></Field></div>
            <IndiaAddressFields state={form.state} city={form.city} pinCode={form.pinCode} onChange={(address) => setForm({ ...form, ...address })} />
            <Field label="Business Logo Upload"><input type="file" accept="image/png,image/jpeg,image/webp" onChange={async (e) => { const file = e.target.files?.[0]; e.currentTarget.value = ""; if (!file) return; const processed = await processSafeLogoUpload(file, "Logo"); if (!processed.ok) { setError(processed.error); return; } setError(null); setForm((current) => ({ ...current, logoUrl: processed.dataUrl })); }} className="block w-full rounded-lg border border-[#EAE5EF] p-2 text-xs" />{form.logoUrl && <img src={form.logoUrl} alt="Business logo preview" className="mt-2 h-16 w-16 rounded-lg border border-[#EAE5EF] object-contain" />}</Field>
          </CardContent>
        </Card>

        <Card className="border-[#EAE5EF] bg-white">
          <CardHeader className="p-5 pb-3"><CardTitle className="text-sm">Owner Information</CardTitle></CardHeader>
          <CardContent className="p-5 pt-2 grid grid-cols-1 md:grid-cols-3 gap-4">
            <Field label="Owner Name *"><Input required value={form.ownerName} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} /></Field>
            <Field label="Owner Mobile Number *"><Input required value={form.ownerMobile} onChange={(e) => setForm({ ...form, ownerMobile: e.target.value, phone: e.target.value })} /></Field>
            <Field label="Owner Email"><Input type="email" value={form.ownerEmail} onChange={(e) => setForm({ ...form, ownerEmail: e.target.value })} /></Field>
          </CardContent>
        </Card>

        <Card className="border-[#EAE5EF] bg-white">
          <CardHeader className="p-5 pb-3"><CardTitle className="text-sm">Account Information</CardTitle><CardDescription>Login credentials use the existing MemSubs username system.</CardDescription></CardHeader>
          <CardContent className="p-5 pt-2 grid grid-cols-1 md:grid-cols-3 gap-4">
            <Field label="Business Username"><div className="h-9 flex items-center rounded-lg border border-[#EAE5EF] bg-[#FAFAFC] px-3 font-mono text-xs text-[#581C87]">@{username || "mobile username"}</div></Field>
            <Field label="Password *"><Input type="password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
            <Field label="Confirm Password *"><Input type="password" required value={form.passwordConfirm} onChange={(e) => setForm({ ...form, passwordConfirm: e.target.value })} /></Field>
            <Field label="Account Status">
              <select className="h-9 w-full rounded-lg border border-[#EAE5EF] bg-white px-3 text-sm" value={form.accountStatus} onChange={(e) => setForm({ ...form, accountStatus: e.target.value as "active" | "suspended" })}><option value="active">Active</option><option value="suspended">Suspended</option></select>
            </Field>
          </CardContent>
        </Card>

        <Card className="border-[#EAE5EF] bg-white">
          <CardHeader className="p-5 pb-3"><CardTitle className="text-sm">Subscription Details</CardTitle><CardDescription>Package capacity updates automatically when you change the plan.</CardDescription></CardHeader>
          <CardContent className="p-5 pt-2 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <Field label="Subscription Plan">
              <select className="h-9 w-full rounded-lg border border-[#EAE5EF] bg-white px-3 text-sm" value={form.plan} onChange={(e) => handlePlanChange(e.target.value)}>
                {plans.map((plan) => (
                  <option key={plan.id} value={plan.name}>
                    {plan.name} ({plan.max_members === null ? "Unlimited" : `${plan.max_members} members`})
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-[#716879]">
                Package limit: <strong className="text-[#18121F]">{selectedPlanLimitLabel}</strong>
              </p>
            </Field>
            <Field label="Capacity Override (Optional)">
              <Input
                type="number"
                min={1}
                placeholder={selectedPlan?.max_members === null ? "Unlimited (package)" : String(selectedPlan?.max_members || "Package default")}
                value={form.memberLimitOverride}
                onChange={(e) => setForm({ ...form, memberLimitOverride: e.target.value })}
              />
              <p className="text-[11px] text-[#716879]">Leave blank to use package limit.</p>
            </Field>
            <Field label="Start Date"><Input type="date" value={form.subscriptionStartDate} onChange={(e) => setForm({ ...form, subscriptionStartDate: e.target.value, subscriptionEndDate: addDays(e.target.value, plans.find((p) => p.name === form.plan)?.duration_days || 30) })} /></Field>
            <Field label="Expiry Date"><Input type="date" value={form.subscriptionEndDate} onChange={(e) => setForm({ ...form, subscriptionEndDate: e.target.value })} /></Field>
          </CardContent>
        </Card>

        <Card className="border-[#EAE5EF] bg-white">
          <CardHeader className="p-5 pb-3"><CardTitle className="text-sm">Feature Access</CardTitle><CardDescription>Configure optional access for this business.</CardDescription></CardHeader>
          <CardContent className="p-5 pt-2 grid grid-cols-1 md:grid-cols-2 gap-3">
            <FeatureSwitch label="Attendance" description="Enable attendance and check-in records." checked={form.attendanceEnabled} onChange={(value) => setForm({ ...form, attendanceEnabled: value, manualAttendanceEnabled: value ? form.manualAttendanceEnabled : false, qrAttendanceEnabled: value ? form.qrAttendanceEnabled : false })} />
            <FeatureSwitch label="Manual Check-in" description="Allow staff to record check-ins." checked={form.manualAttendanceEnabled} disabled={!form.attendanceEnabled} onChange={(value) => setForm({ ...form, manualAttendanceEnabled: value })} />
            <FeatureSwitch label="QR Check-in" description="Allow public QR check-in." checked={form.qrAttendanceEnabled} disabled={!form.attendanceEnabled} onChange={(value) => setForm({ ...form, qrAttendanceEnabled: value })} />
            <FeatureSwitch label="Membership Pause" description="Allow pause controls when enabled." checked={form.membershipPauseEnabled} onChange={(value) => setForm({ ...form, membershipPauseEnabled: value })} />
            <FeatureSwitch label="Grace Period" description="Disabled by default for new businesses." checked={form.gracePeriodEnabled} onChange={(value) => setForm({ ...form, gracePeriodEnabled: value })} />
            <FeatureSwitch label="Leads Management" description="Controls Leads and the Public Enquiry Form." checked={form.leadsManagementEnabled} onChange={(value) => setForm({ ...form, leadsManagementEnabled: value })} />
          </CardContent>
        </Card>

        <div className="sticky bottom-0 z-10 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 border-t border-[#EAE5EF] bg-white/95 px-4 py-3 backdrop-blur">
          <Link href="/super-admin/businesses"><Button type="button" variant="outline" className="w-full sm:w-auto">Cancel</Button></Link>
          <Button type="submit" disabled={submitting} className="w-full sm:w-auto bg-[#581C87] hover:bg-[#3B0764] text-white"><Loader2 className={`w-4 h-4 mr-2 ${submitting ? "animate-spin" : "hidden"}`} />{submitting ? "Saving..." : <><Save className="w-4 h-4 mr-2" />Save Business</>}</Button>
        </div>
      </form>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="space-y-1.5"><label className="text-xs font-semibold text-[#18121F]">{label}</label>{children}</div>;
}

function FeatureSwitch({ label, description, checked, disabled, onChange }: { label: string; description: string; checked: boolean; disabled?: boolean; onChange: (value: boolean) => void }) {
  return (
    <div className={`flex items-center justify-between gap-4 rounded-xl border border-[#EAE5EF] p-4 ${disabled ? "opacity-60" : ""}`}>
      <div><div className="text-sm font-semibold text-[#18121F]">{label}</div><p className="mt-0.5 text-xs text-[#716879]">{description}</p></div>
      <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)} className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${checked ? "bg-[#581C87]" : "bg-[#D8D1DE]"}`}><span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${checked ? "left-6" : "left-1"}`} /></button>
    </div>
  );
}
