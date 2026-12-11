"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Link2,
  Copy,
  Check,
  ExternalLink,
  Plus,
  X,
  Save,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";

interface PublicEnquiryConfig {
  public_enquiry_slug: string;
  public_enquiry_enabled: boolean;
  public_phone_enabled: boolean;
  business_description: string;
  public_enquiry_options: string[];
  business_name: string;
  logo_url: string;
  phone: string;
  enquiry_url: string;
  total_enquiries: number;
}

export function PublicEnquirySettingsCard({
  onDescriptionSync,
}: {
  onDescriptionSync?: (description: string) => void;
}) {
  const [config, setConfig] = useState<PublicEnquiryConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(
    null
  );

  // Editable form state
  const [enabled, setEnabled] = useState(true);
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [showPhone, setShowPhone] = useState(true);
  const [options, setOptions] = useState<string[]>([]);
  const [newOption, setNewOption] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/business/public-enquiry", { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (!active) return;
        if (res.ok && data) {
          setConfig(data);
          setEnabled(Boolean(data.public_enquiry_enabled));
          setSlug(data.public_enquiry_slug || "");
          setDescription(data.business_description || "");
          setShowPhone(Boolean(data.public_phone_enabled));
          setOptions(Array.isArray(data.public_enquiry_options) ? data.public_enquiry_options : []);
        } else {
          setFeedback({
            type: "error",
            message: data?.error || "Could not load Public Enquiry Form settings.",
          });
        }
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setFeedback({ type: "error", message: "Network error while loading settings." });
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const publicUrl = config
    ? config.enquiry_url.startsWith("http")
      ? config.enquiry_url
      : typeof window !== "undefined"
        ? `${window.location.origin}/e/${config.public_enquiry_slug}`
        : `/e/${config.public_enquiry_slug}`
    : "";

  async function saveChanges(overrides?: Partial<{ enabled: boolean }>) {
    setSaving(true);
    setFeedback(null);
    const nextEnabled = overrides?.enabled !== undefined ? overrides.enabled : enabled;

    try {
      const res = await fetch("/api/business/public-enquiry", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          public_enquiry_enabled: nextEnabled,
          public_enquiry_slug: slug.trim().toLowerCase(),
          business_description: description,
          public_phone_enabled: showPhone,
          public_enquiry_options: options,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          type: "error",
          message: data.error || "Could not save Public Enquiry Form settings.",
        });
        setSaving(false);
        return;
      }

      setConfig(data);
      setEnabled(Boolean(data.public_enquiry_enabled));
      setSlug(data.public_enquiry_slug || "");
      setDescription(data.business_description || "");
      setShowPhone(Boolean(data.public_phone_enabled));
      setOptions(Array.isArray(data.public_enquiry_options) ? data.public_enquiry_options : []);
      onDescriptionSync?.(data.business_description || "");
      setFeedback({ type: "success", message: "Public Enquiry Form settings saved." });
    } catch {
      setFeedback({ type: "error", message: "Network error while saving settings." });
    } finally {
      setSaving(false);
    }
  }

  async function handleCopyUrl() {
    if (!publicUrl) return;
    try {
      await navigator.clipboard.writeText(publicUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setFeedback({ type: "error", message: "Could not copy URL automatically." });
    }
  }

  function handleAddOption() {
    const clean = newOption.trim().replace(/\s+/g, " ");
    if (!clean) return;
    if (options.some((o) => o.toLowerCase() === clean.toLowerCase())) {
      setNewOption("");
      return;
    }
    setOptions((prev) => [...prev, clean].slice(0, 20));
    setNewOption("");
  }

  function handleRemoveOption(optionToRemove: string) {
    setOptions((prev) => prev.filter((item) => item !== optionToRemove));
  }

  return (
    <Card className="border-[#E4D8F3] bg-white">
      <CardHeader className="p-5 pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="space-y-1">
          <CardTitle className="text-base font-bold text-[#18121F] flex items-center gap-2">
            <span className="h-7 w-7 rounded-lg bg-[#F3EFF7] text-[#581C87] inline-flex items-center justify-center">
              <Link2 className="w-4 h-4" />
            </span>
            Public Enquiry Form
            {config && (
              <Badge variant={enabled ? "success" : "secondary"} className="text-[10px]">
                {enabled ? "Enabled" : "Disabled"}
              </Badge>
            )}
          </CardTitle>
          <CardDescription className="text-xs text-[#716879]">
            Share one simple public link on WhatsApp, Instagram, or Google Business Profile. Submissions appear automatically in{" "}
            <Link href="/business/leads" className="font-semibold text-[#581C87] hover:underline">
              Leads
            </Link>
            .
          </CardDescription>
        </div>

        <label className="inline-flex items-center gap-2 rounded-lg border border-[#EAE5EF] bg-[#FAFAFC] px-3 py-2 text-xs font-semibold text-[#18121F] cursor-pointer shrink-0">
          <input
            type="checkbox"
            disabled={loading || saving}
            checked={enabled}
            onChange={(e) => {
              const nextVal = e.target.checked;
              setEnabled(nextVal);
              void saveChanges({ enabled: nextVal });
            }}
            className="h-4 w-4 rounded accent-[#581C87]"
          />
          <span>{enabled ? "Form Active" : "Form Disabled"}</span>
        </label>
      </CardHeader>

      <CardContent className="p-5 pt-2 space-y-5">
        {loading ? (
          <div className="h-32 rounded-xl bg-[#F3EFF7]/60 animate-pulse" />
        ) : (
          <>
            {feedback && (
              <div
                role="status"
                className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium flex items-center gap-2 ${
                  feedback.type === "success"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                    : "border-rose-200 bg-rose-50 text-rose-900"
                }`}
              >
                {feedback.type === "success" ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                )}
                <span>{feedback.message}</span>
              </div>
            )}

            {/* Unique Public URL Banner */}
            <div className="rounded-xl border border-[#EAE5EF] bg-[#FAF7FC] p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="min-w-0">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#716879] block">
                  Your Unique Public URL
                </span>
                <div className="mt-0.5 font-mono text-xs sm:text-sm font-semibold text-[#581C87] truncate">
                  {publicUrl}
                </div>
                <span className="text-[11px] text-[#716879]">
                  {config?.total_enquiries ?? 0} total public{" "}
                  {(config?.total_enquiries ?? 0) === 1 ? "enquiry" : "enquiries"} received
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleCopyUrl}
                  className="text-xs gap-1.5 h-8"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" /> Copy URL
                    </>
                  )}
                </Button>

                {config && (
                  <a
                    href={`/e/${config.public_enquiry_slug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <Button type="button" size="sm" variant="secondary" className="text-xs gap-1.5 h-8">
                      <ExternalLink className="w-3.5 h-3.5" /> Preview Form
                    </Button>
                  </a>
                )}
              </div>
            </div>

            {/* Safe Slug Editor + Contact Toggle */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#18121F] block">
                  Custom URL Slug
                </label>
                <div className="flex items-center">
                  <span className="inline-flex h-9 items-center rounded-l-lg border border-r-0 border-[#EAE5EF] bg-[#FAFAFC] px-2.5 text-xs font-mono text-[#716879]">
                    /e/
                  </span>
                  <Input
                    value={slug}
                    onChange={(e) =>
                      setSlug(
                        e.target.value
                          .toLowerCase()
                          .replace(/[^a-z0-9-]/g, "")
                      )
                    }
                    placeholder="your-business-name"
                    className="h-9 rounded-l-none text-xs font-mono border-[#EAE5EF]"
                  />
                </div>
                <p className="text-[11px] text-[#716879]">
                  Lowercase letters, numbers, and hyphens only. Existing links stay unchanged unless you save a new slug.
                </p>
              </div>

              <div className="space-y-2">
                <span className="text-xs font-semibold text-[#18121F] block">
                  Public Display Options
                </span>
                <label className="flex items-start gap-2.5 rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] p-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showPhone}
                    onChange={(e) => setShowPhone(e.target.checked)}
                    className="mt-0.5 rounded accent-[#581C87]"
                  />
                  <span className="text-xs">
                    <strong className="block text-[#18121F]">Show Business Contact Number</strong>
                    <span className="text-[11px] text-[#716879]">
                      Displays your official phone ({config?.phone || "from Business Info"}) on the public form.
                    </span>
                  </span>
                </label>
              </div>
            </div>

            {/* Short Business Description */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#18121F] block">
                Short Business Description (Optional)
              </label>
              <textarea
                rows={2}
                maxLength={600}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="e.g. Strength training, CrossFit & personal coaching in Indiranagar. Fill the form for a free trial."
                className="w-full rounded-lg border border-[#EAE5EF] bg-white px-3 py-2 text-xs text-[#18121F] outline-none focus:border-[#9333EA] focus:ring-2 focus:ring-[#9333EA]/15"
              />
              <p className="text-[11px] text-[#716879]">
                Your Business Name and Logo are automatically reused from the Business Branding settings above.
              </p>
            </div>

            {/* Configurable "Interested In" Dropdown Options */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#18121F] block">
                &ldquo;Interested In&rdquo; Dropdown Options
              </label>
              <div className="flex items-center gap-2">
                <Input
                  value={newOption}
                  onChange={(e) => setNewOption(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddOption();
                    }
                  }}
                  placeholder="Add an option (e.g. Monthly Membership, Personal Training, Free Trial)"
                  className="h-9 text-xs border-[#EAE5EF]"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleAddOption}
                  className="h-9 text-xs gap-1 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" /> Add
                </Button>
              </div>

              {options.length === 0 ? (
                <p className="text-[11px] text-[#716879]">
                  No options configured yet. Add options above so visitors can choose what they are interested in.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {options.map((opt) => (
                    <span
                      key={opt}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#E4D8F3] bg-[#F3EFF7] px-3 py-1 text-xs font-medium text-[#581C87]"
                    >
                      <span>{opt}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveOption(opt)}
                        aria-label={`Remove ${opt}`}
                        className="rounded-full p-0.5 hover:bg-[#E4D8F3] cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-[#EAE5EF]">
              <Link
                href="/business/leads"
                className="text-xs font-semibold text-[#581C87] hover:underline"
              >
                View received enquiries in Leads →
              </Link>
              <Button
                type="button"
                size="sm"
                disabled={saving}
                onClick={() => void saveChanges()}
                className="text-xs gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? "Saving…" : "Save Public Form Settings"}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
