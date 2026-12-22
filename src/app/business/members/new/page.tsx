"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { useDataStore } from "@/lib/use-store";
import { validateDateOfBirth } from "@/lib/member-validation";
import { formatCurrency, formatPlanDuration } from "@/lib/utils";
import { getEnabledMemberPaymentModes } from "@/lib/payment-options";
import { getBusinessLocalDateString } from "@/lib/attendance-utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { MemberPhotoPicker } from "@/components/members/member-photo-picker";
import { MemberCapacityBanner } from "@/components/business/member-capacity-banner";
import { readMemberPhotoAsDataUrl } from "@/lib/member-photo";
import type { BloodGroup } from "@/types";
import { IndiaAddressFields } from "@/components/forms/india-address-fields";

const BLOOD_GROUPS: BloodGroup[] = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];

export default function NewMemberPage() {
  const router = useRouter();
  const { currentBusiness, businessPlans, memberDataMode, memberCapacity, addMember, refreshBusinessMemberData } = useDataStore();
  const today = getBusinessLocalDateString(new Date(), currentBusiness?.timezone || "Asia/Kolkata");
  const activePlans = businessPlans.filter((plan) => plan.is_active);
  const [photo, setPhoto] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dobError, setDobError] = useState<string | null>(null);
  const [form, setForm] = useState({
    fullName: "", phone: "", email: "", gender: "male" as "male" | "female" | "other",
    dateOfBirth: "", bloodGroup: "" as "" | BloodGroup, address: "", city: "", state: "", pinCode: "",
    emergencyContactName: "", emergencyContactPhone: "", planId: "",
    paidAmount: null as number | null, paymentMode: "upi" as "cash" | "upi" | "manual" | "razorpay",
    discount: 0, notes: "",
  });
  const effectivePlanId = form.planId || activePlans[0]?.id || "";
  const effectivePaidAmount = form.paidAmount !== null ? form.paidAmount : (activePlans[0]?.price ?? 0);
  const selectedPlan = useMemo(() => activePlans.find((plan) => plan.id === effectivePlanId), [activePlans, effectivePlanId]);
  const update = (key: string, value: string | number) => setForm((current) => ({ ...current, [key]: value }));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const dob = validateDateOfBirth(form.dateOfBirth, { todayIso: today });
    if (!dob.ok) { setDobError(dob.error); return; }
    if (!form.fullName.trim() || !form.phone.trim() || !effectivePlanId) { setError("Name, phone and membership plan are required."); return; }
    if (memberDataMode === "loading" || memberDataMode === "error") { setError("Member records are still loading. Please try again."); return; }
    setSaving(true);
    try {
      const localPhotoUrl = memberDataMode === "local" && photo ? await readMemberPhotoAsDataUrl(photo) : undefined;
      const statePin = [form.state.trim(), form.pinCode.trim()].filter(Boolean).join(" - ");
      const composedAddress = [form.address.trim(), statePin].filter(Boolean).join(", ");
      const memberId = await addMember({
        ...form,
        address: composedAddress,
        planId: effectivePlanId,
        paidAmount: effectivePaidAmount,
        dateOfBirth: dob.value,
        bloodGroup: form.bloodGroup || undefined,
        photoUrl: localPhotoUrl,
      });
      if (memberDataMode === "database" && photo) {
        const body = new FormData(); body.append("photo", photo);
        await fetch(`/api/business/members/${encodeURIComponent(memberId)}/photo`, { method: "POST", body });
        await refreshBusinessMemberData();
      }
      router.push(`/business/members/${encodeURIComponent(memberId)}`);
    } catch (err) { setError(err instanceof Error ? err.message : "Could not save member."); setSaving(false); }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-start gap-3">
        <Link href="/business/members" className="mt-1 rounded-lg p-2 text-[#716879] hover:bg-[#F3EFF7]" aria-label="Back to members"><ArrowLeft className="h-5 w-5" /></Link>
        <div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#9333EA]">Member directory</p><h1 className="text-2xl font-bold text-[#18121F]">Add new member</h1><p className="text-sm text-[#716879]">Create a member profile, assign a plan and record the first payment.</p></div>
      </div>
      <form onSubmit={submit} className="space-y-5">
        <MemberCapacityBanner capacity={memberCapacity} />
        {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-800">{error}</div>}
        <Card><CardHeader><CardTitle>1. Basic information</CardTitle><CardDescription>Contact and identity details used across the workspace.</CardDescription></CardHeader><CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2"><MemberPhotoPicker fullName={form.fullName} file={photo} onFileChange={setPhoto} onRemove={() => setPhoto(null)} /></div>
          <label className="field">Full name *<Input required value={form.fullName} onChange={(e) => update("fullName", e.target.value)} /></label>
          <label className="field">Phone number *<Input required value={form.phone} onChange={(e) => update("phone", e.target.value)} /></label>
          <label className="field">Email address<Input type="email" value={form.email} onChange={(e) => update("email", e.target.value)} /></label>
          <label className="field">Gender<select className="h-10 rounded-lg border border-[#EAE5EF] px-3" value={form.gender} onChange={(e) => update("gender", e.target.value)}><option value="male">Male</option><option value="female">Female</option><option value="other">Other</option></select></label>
          <label className="field">Date of birth<Input type="date" max={today} value={form.dateOfBirth} onChange={(e) => { update("dateOfBirth", e.target.value); const check = validateDateOfBirth(e.target.value, { todayIso: today }); setDobError(check.ok ? null : check.error); }} />{dobError && <span className="text-xs text-rose-600">{dobError}</span>}</label>
          <label className="field">Blood group<select className="h-10 rounded-lg border border-[#EAE5EF] px-3" value={form.bloodGroup} onChange={(e) => update("bloodGroup", e.target.value)}><option value="">Select</option>{BLOOD_GROUPS.map((group) => <option key={group}>{group}</option>)}</select></label>
          <label className="field sm:col-span-2">Address<Input value={form.address} onChange={(e) => update("address", e.target.value)} /></label>
          <div className="sm:col-span-2 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"><IndiaAddressFields state={form.state} city={form.city} pinCode={form.pinCode} onChange={(address) => setForm((current) => ({ ...current, ...address }))} /></div>
        </CardContent></Card>
        <Card><CardHeader><CardTitle>2. Membership & plan</CardTitle><CardDescription>Choose a live plan and review exactly what will be assigned.</CardDescription></CardHeader><CardContent className="space-y-4"><label className="field">Membership plan *<select required className="h-10 rounded-lg border border-[#EAE5EF] px-3" value={effectivePlanId} onChange={(e) => { const plan = activePlans.find((item) => item.id === e.target.value); setForm((current) => ({ ...current, planId: e.target.value, paidAmount: plan?.price || 0 })); }}>{activePlans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name} — {formatCurrency(plan.price, currentBusiness?.currency || "INR")}</option>)}</select></label>{selectedPlan && <div className="rounded-xl border border-[#D9C9E8] bg-[#FAF7FC] p-4"><div className="flex items-start justify-between gap-3"><div className="min-w-0 flex-1"><p className="font-semibold text-[#18121F]">{selectedPlan.name}</p><p className="text-xs font-medium text-[#5F5768] mt-0.5">{formatPlanDuration(selectedPlan.duration_days)}</p><p className="mt-1.5 text-xs text-[#716879] whitespace-pre-line break-words leading-relaxed">{selectedPlan.description || "Standard membership plan"}</p></div><p className="text-lg font-bold text-[#581C87] shrink-0">{formatCurrency(selectedPlan.price, currentBusiness?.currency || "INR")}</p></div><div className="mt-3 flex items-center gap-2 text-xs text-[#716879]"><CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />Plan preview updates automatically when you change the selection.</div></div>}</CardContent></Card>
        <Card><CardHeader><CardTitle>3. Payment information</CardTitle><CardDescription>Record the collection now; payment logic remains unchanged.</CardDescription></CardHeader><CardContent className="grid gap-4 sm:grid-cols-3"><label className="field">Discount (₹)<Input type="number" min={0} value={form.discount} onChange={(e) => update("discount", Number(e.target.value))} /></label><label className="field">Amount paid (₹) *<Input required type="number" min={0} value={effectivePaidAmount} onChange={(e) => update("paidAmount", Number(e.target.value))} /></label><label className="field">Payment method<select className="h-10 rounded-lg border border-[#EAE5EF] px-3" value={getEnabledMemberPaymentModes(currentBusiness?.payment_options).some((m) => m.value === form.paymentMode) ? form.paymentMode : getEnabledMemberPaymentModes(currentBusiness?.payment_options)[0].value} onChange={(e) => update("paymentMode", e.target.value)}>{getEnabledMemberPaymentModes(currentBusiness?.payment_options).map((mode) => (<option key={mode.value} value={mode.value}>{mode.label}</option>))}</select></label></CardContent></Card>
        <Card><CardHeader><CardTitle>4. Other information</CardTitle></CardHeader><CardContent className="grid gap-4 sm:grid-cols-2"><label className="field">Emergency contact name<Input value={form.emergencyContactName} onChange={(e) => update("emergencyContactName", e.target.value)} /></label><label className="field">Emergency contact phone<Input value={form.emergencyContactPhone} onChange={(e) => update("emergencyContactPhone", e.target.value)} /></label><label className="field sm:col-span-2">Notes<Input value={form.notes} onChange={(e) => update("notes", e.target.value)} placeholder="Optional notes" /></label></CardContent></Card>
        <div className="flex justify-end gap-3"><Button type="button" variant="outline" onClick={() => router.push("/business/members")}>Cancel</Button><Button type="submit" disabled={saving || (memberCapacity !== null && !memberCapacity.can_add_members)}>{saving ? "Saving..." : "Complete registration"}</Button></div>
      </form>
    </div>
  );
}
