"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { processSafeLogoUpload } from "@/lib/brand-themes";
import type { BusinessCategory, SaaSPlan } from "@/types";
import { IndiaAddressFields } from "@/components/forms/india-address-fields";

export default function EditBusinessPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const businessId = params.id;
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [plans, setPlans] = useState<SaaSPlan[]>([]);
  const [currentMemberCount, setCurrentMemberCount] = useState<number | null>(null);
  const [form, setForm] = useState({
    name: "",
    ownerName: "",
    category: "gym" as BusinessCategory,
    phone: "",
    email: "",
    address: "",
    city: "",
    state: "",
    pinCode: "",
    logoUrl: "",
    plan: "",
    memberLimitOverride: "",
  });

  const loadBusiness = useCallback(async () => {
    setError(null);
    try {
      const [response, plansRes] = await Promise.all([
        fetch(`/api/admin/businesses/${encodeURIComponent(businessId)}`, { cache: "no-store" }),
        fetch("/api/admin/saas-plans", { cache: "no-store" }),
      ]);
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error || "Business not found.");
      const business = data.business;
      if (plansRes.ok) {
        const planData = await plansRes.json();
        if (Array.isArray(planData?.plans)) setPlans(planData.plans);
      }
      setCurrentMemberCount(
        typeof business.member_count === "number" ? business.member_count : null
      );
      setForm({
        name: business.name || "",
        ownerName: business.owner_name || business.business_admin?.full_name || "",
        category: business.category || "other",
        phone: business.phone || "",
        email: business.email || "",
        address: business.address || "",
        city: "",
        state: "",
        pinCode: "",
        logoUrl: business.logo_url || "",
        plan: business.subscription_plan || "",
        memberLimitOverride:
          typeof business.member_limit_override === "number"
            ? String(business.member_limit_override)
            : "",
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load business.");
    } finally {
      setLoading(false);
    }
  }, [businessId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadBusiness();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadBusiness]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/businesses/${encodeURIComponent(businessId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name,
          ownerName: form.ownerName,
          category: form.category,
          phone: form.phone,
          email: form.email,
          address: [form.address, form.city, form.state, form.pinCode].filter(Boolean).join(", "),
          logoUrl: form.logoUrl,
          plan: form.plan || undefined,
          memberLimitOverride: form.memberLimitOverride.trim()
            ? Number(form.memberLimitOverride.trim())
            : null,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data?.error || "Could not save business changes.");
        return;
      }
      window.dispatchEvent(new Event("waikora:admin-updated"));
      router.push(`/super-admin/businesses/${businessId}`);
    } catch {
      setError("Network error while saving business changes.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="h-48 rounded-xl border border-[#EAE5EF] bg-white flex items-center justify-center text-xs text-[#716879]"><Loader2 className="mr-2 h-4 w-4 animate-spin text-[#581C87]" />Loading business...</div>;
  }

  return (
    <div className="space-y-5">
      <Link href={`/super-admin/businesses/${businessId}`} className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#716879] hover:text-[#581C87]"><ArrowLeft className="w-4 h-4" />Back to Business Details</Link>
      <div><h1 className="text-2xl font-bold text-[#18121F]">Edit Business</h1><p className="mt-1 text-sm text-[#716879]">Update business and owner details without changing subscription or feature settings.</p></div>
      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">{error}</div>}
      <form onSubmit={handleSubmit} className="space-y-5">
        <Card className="border-[#EAE5EF] bg-white">
          <CardHeader className="p-5 pb-3"><CardTitle className="text-sm">Business & Owner Information</CardTitle><CardDescription>Existing values are preserved unless changed here.</CardDescription></CardHeader>
          <CardContent className="p-5 pt-2 grid grid-cols-1 md:grid-cols-2 gap-4">
            <Field label="Business Name *"><Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="Business Category">
              <select className="h-9 w-full rounded-lg border border-[#EAE5EF] bg-white px-3 text-sm" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as BusinessCategory })}><option value="gym">Gym & Fitness</option><option value="coaching">Tuition & Coaching</option><option value="library">Library / Reading Room</option><option value="yoga">Yoga Studio</option><option value="dance">Dance & Music</option><option value="sports">Sports Academy</option><option value="other">Other</option></select>
            </Field>
            <Field label="Owner Name *"><Input required value={form.ownerName} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} /></Field>
            <Field label="Mobile Number *"><Input required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
            <Field label="Email"><Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
            <Field label="Business Logo Upload"><input type="file" accept="image/png,image/jpeg,image/webp" onChange={async (e) => { const file = e.target.files?.[0]; e.currentTarget.value = ""; if (!file) return; const processed = await processSafeLogoUpload(file, "Logo"); if (!processed.ok) { setError(processed.error); return; } setError(null); setForm((current) => ({ ...current, logoUrl: processed.dataUrl })); }} className="block w-full rounded-lg border border-[#EAE5EF] p-2 text-xs" />{form.logoUrl && <img src={form.logoUrl} alt="Business logo preview" className="mt-2 h-16 w-16 rounded-lg border border-[#EAE5EF] object-contain" />}</Field>
            <div className="md:col-span-2"><Field label="Business Address"><Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field></div>
            <div className="md:col-span-2 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"><IndiaAddressFields state={form.state} city={form.city} pinCode={form.pinCode} onChange={(address) => setForm({ ...form, ...address })} /></div>
          </CardContent>
        </Card>
        <Card className="border-[#EAE5EF] bg-white">
          <CardHeader className="p-5 pb-3">
            <CardTitle className="text-sm">Subscription Package & Member Capacity</CardTitle>
            <CardDescription>
              Package capacity updates when you change the plan. Leave override blank to use the package limit.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-5 pt-2 grid grid-cols-1 md:grid-cols-3 gap-4">
            <Field label="Subscription Package">
              <select
                className="h-9 w-full rounded-lg border border-[#EAE5EF] bg-white px-3 text-sm"
                value={form.plan}
                onChange={(e) => setForm({ ...form, plan: e.target.value })}
              >
                {plans.map((plan) => (
                  <option key={plan.id} value={plan.name}>
                    {plan.name} ({plan.max_members === null ? "Unlimited" : `${plan.max_members} members`})
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-[#716879]">
                Package limit:{" "}
                <strong className="text-[#18121F]">
                  {(() => {
                    const matched = plans.find((p) => p.name.toLowerCase() === form.plan.toLowerCase());
                    return matched
                      ? matched.max_members === null
                        ? "Unlimited"
                        : `${matched.max_members} members`
                      : "Unlimited";
                  })()}
                </strong>
              </p>
            </Field>
            <Field label="Individual Capacity Override (Optional)">
              <Input
                type="number"
                min={1}
                placeholder="Package default"
                value={form.memberLimitOverride}
                onChange={(e) => setForm({ ...form, memberLimitOverride: e.target.value })}
              />
              <p className="text-[11px] text-[#716879]">Blank = inherit package limit.</p>
            </Field>
            <Field label="Current Member Count (Read-only)">
              <div className="h-9 flex items-center rounded-lg border border-[#EAE5EF] bg-[#FAFAFC] px-3 text-sm font-semibold text-[#18121F]">
                {currentMemberCount === null ? "Unavailable" : `${currentMemberCount} members`}
              </div>
              <p className="text-[11px] text-[#716879]">Calculated from database records.</p>
            </Field>
          </CardContent>
        </Card>
        <div className="sticky bottom-0 z-10 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 border-t border-[#EAE5EF] bg-white/95 px-4 py-3 backdrop-blur">
          <Link href={`/super-admin/businesses/${businessId}`}><Button type="button" variant="outline" className="w-full sm:w-auto">Cancel</Button></Link>
          <Button type="submit" disabled={saving} className="w-full sm:w-auto bg-[#581C87] hover:bg-[#3B0764] text-white">{saving ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Saving...</> : <><Save className="mr-2 h-4 w-4" />Save Changes</>}</Button>
        </div>
      </form>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="space-y-1.5"><label className="text-xs font-semibold text-[#18121F]">{label}</label>{children}</div>;
}
