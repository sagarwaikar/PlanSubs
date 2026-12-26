"use client";

import React, { useState } from "react";
import {
  CURATED_BRAND_THEMES,
  DEFAULT_BRAND_THEME,
  derivePaletteFromPrimary,
  extractBrandPaletteFromImage,
  getContrastRatio,
  getReadableTextColor,
  isValidHexColor,
  processSafeLogoUpload,
  sanitizeBrandTheme,
} from "@/lib/brand-themes";
import { BusinessBrandMark } from "@/components/layout/business-brand-mark";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Check,
  CheckCircle2,
  AlertTriangle,
  Palette,
  RotateCcw,
  Save,
  Sparkles,
  Upload,
  Wand2,
  Loader2,
  Trash2,
} from "lucide-react";
import type { BrandThemeConfig } from "@/types";

interface BusinessBrandingPanelProps {
  businessName: string;
  initialLogoUrl: string;
  initialTheme?: BrandThemeConfig | null;
  onSaved: (payload: { logo_url: string; brand_theme: BrandThemeConfig }) => void;
}

export function BusinessBrandingPanel({
  businessName,
  initialLogoUrl,
  initialTheme,
  onSaved,
}: BusinessBrandingPanelProps) {
  const [logoUrl, setLogoUrl] = useState(initialLogoUrl || "");
  const [draftTheme, setDraftTheme] = useState<BrandThemeConfig>(() =>
    sanitizeBrandTheme(initialTheme)
  );
  const [primaryHexInput, setPrimaryHexInput] = useState(
    () => sanitizeBrandTheme(initialTheme).primary
  );
  const [secondaryHexInput, setSecondaryHexInput] = useState(
    () => sanitizeBrandTheme(initialTheme).secondary
  );

  // Suggested palette from uploaded logo (never applied automatically without approval)
  const [logoSuggestion, setLogoSuggestion] = useState<{
    theme: BrandThemeConfig;
    swatches: string[];
  } | null>(null);
  const [analysing, setAnalysing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const primaryFg = getReadableTextColor(draftTheme.primary);
  const contrastRatio = getContrastRatio(draftTheme.primary, primaryFg);
  const contrastPassesAA = contrastRatio >= 4.5;

  const applyDraft = (next: BrandThemeConfig) => {
    setDraftTheme(next);
    setPrimaryHexInput(next.primary);
    setSecondaryHexInput(next.secondary);
    setNotice(null);
  };

  const runLogoAnalysis = async (src: string) => {
    if (!src) return;
    setAnalysing(true);
    try {
      const result = await extractBrandPaletteFromImage(src);
      setLogoSuggestion({
        theme: result.suggested,
        swatches: result.swatches,
      });
    } finally {
      setAnalysing(false);
    }
  };

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setNotice(null);
    const processed = await processSafeLogoUpload(file);
    if (!processed.ok) {
      setNotice({ type: "error", text: processed.error });
      return;
    }

    setLogoUrl(processed.dataUrl);
    await runLogoAnalysis(processed.dataUrl);
  };

  const handleManualPrimaryChange = (hex: string) => {
    setPrimaryHexInput(hex);
    if (isValidHexColor(hex)) {
      const derived = derivePaletteFromPrimary(hex, draftTheme.secondary, "custom", "custom");
      setDraftTheme(derived);
    }
  };

  const handleManualSecondaryChange = (hex: string) => {
    setSecondaryHexInput(hex);
    if (isValidHexColor(hex)) {
      const derived = derivePaletteFromPrimary(draftTheme.primary, hex, "custom", "custom");
      setDraftTheme(derived);
    }
  };

  const handleSaveTheme = async (themeToSave = draftTheme, logoToSave = logoUrl) => {
    setSaving(true);
    setNotice(null);
    try {
      const safeTheme = sanitizeBrandTheme(themeToSave);
      const res = await fetch("/api/business/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          logo_url: logoToSave,
          brand_theme: safeTheme,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ type: "error", text: data?.error || "Could not save branding theme." });
        return;
      }

      onSaved({ logo_url: logoToSave, brand_theme: safeTheme });
      setNotice({
        type: "success",
        text: "Business branding & theme saved! Applied across your workspace, Public Enquiry Form, and QR Check-In.",
      });
    } catch {
      setNotice({ type: "error", text: "Network error while saving branding theme." });
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefault = async () => {
    applyDraft({ ...DEFAULT_BRAND_THEME });
    await handleSaveTheme({ ...DEFAULT_BRAND_THEME }, logoUrl);
  };

  return (
    <div className="space-y-5">
      {notice && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-center gap-2 ${
            notice.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          {notice.type === "success" ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* LEFT (7 cols): Logo Upload, Auto-Suggestion, Presets & Manual Tuning */}
        <div className="xl:col-span-7 space-y-5">
          {/* 1. Logo Upload & Colour Analysis */}
          <Card className="border-[#EAE5EF] bg-white">
            <CardHeader className="p-5 pb-3">
              <CardTitle className="text-base font-bold text-[#18121F] flex items-center gap-2">
                <Upload className="w-4 h-4" style={{ color: "var(--brand-primary, #581C87)" }} />
                1. Business Logo & Automatic Colour Analysis
              </CardTitle>
              <CardDescription className="text-xs text-[#716879]">
                Upload a PNG, JPG, or WEBP logo (max 2 MB). We analyse its colours locally to suggest a matching palette — nothing changes until you approve and save.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-5 pt-2 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center gap-4 rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] p-4">
                <BusinessBrandMark name={businessName} logoUrl={logoUrl} size="lg" />
                <div className="flex-1 min-w-0 space-y-2">
                  <div className="text-sm font-semibold text-[#18121F] truncate">
                    {businessName}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#EAE5EF] bg-white px-3 py-1.5 text-xs font-semibold text-[#18121F] hover:bg-[#F3EFF7] transition cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      {logoUrl ? "Replace Logo" : "Upload Logo"}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/heic,image/heif,.heic,.heif"
                        onChange={handleLogoFileChange}
                        className="hidden"
                      />
                    </label>

                    {logoUrl && (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={analysing}
                          onClick={() => void runLogoAnalysis(logoUrl)}
                          className="h-8 text-xs gap-1.5"
                        >
                          {analysing ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Wand2 className="w-3.5 h-3.5" />
                          )}
                          Analyse Logo Colours
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setLogoUrl("");
                            setLogoSuggestion(null);
                          }}
                          className="h-8 text-xs text-rose-600 hover:text-rose-700 gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Remove
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Suggested Palette Strip (Requires explicit approval click) */}
              {logoSuggestion && (
                <div className="rounded-xl border border-[#E5DAF1] bg-[#FAF7FC] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#18121F]">
                      <Sparkles className="w-4 h-4 text-[#9333EA]" />
                      <span>Suggested Brand Palette from Your Logo</span>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => applyDraft(logoSuggestion.theme)}
                      className="h-7 text-xs gap-1.5"
                    >
                      <Check className="w-3.5 h-3.5" /> Preview Suggestion
                    </Button>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[#716879]">Detected:</span>
                      {logoSuggestion.swatches.map((hex, i) => (
                        <button
                          key={`${hex}-${i}`}
                          type="button"
                          title={`Use ${hex} as primary`}
                          onClick={() =>
                            applyDraft(
                              derivePaletteFromPrimary(hex, undefined, "logo", "logo-suggested")
                            )
                          }
                          className="h-6 w-6 rounded-full border border-white shadow-xs ring-1 ring-black/10 cursor-pointer hover:scale-110 transition"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                    <span className="text-[#EAE5EF]">|</span>
                    <div className="flex items-center gap-2">
                      <span className="text-[#716879]">Suggested Primary:</span>
                      <span
                        className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold"
                        style={{
                          backgroundColor: logoSuggestion.theme.primary,
                          color: getReadableTextColor(logoSuggestion.theme.primary),
                        }}
                      >
                        {logoSuggestion.theme.primary}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* 2. Curated Palettes & Manual Adjustment */}
          <Card className="border-[#EAE5EF] bg-white">
            <CardHeader className="p-5 pb-3">
              <CardTitle className="text-base font-bold text-[#18121F] flex items-center gap-2">
                <Palette className="w-4 h-4" style={{ color: "var(--brand-primary, #581C87)" }} />
                2. Brand Colour Palette
              </CardTitle>
              <CardDescription className="text-xs text-[var(--memsubs-muted,#5F5768)]">
                MemSubs Purple is the official brand theme. You can also fine-tune your custom primary and accent hex colours below. Semantic status colours (Paid green, Pending amber, Expired red) stay locked for clarity.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-5 pt-2 space-y-5">
              {/* Official Brand Theme */}
              <div className="grid grid-cols-1 sm:max-w-sm gap-2.5">
                {CURATED_BRAND_THEMES.map((preset) => {
                  const isSelected =
                    draftTheme.preset === preset.id &&
                    draftTheme.primary.toUpperCase() === preset.primary.toUpperCase();
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyDraft({ ...preset })}
                      className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                        isSelected
                          ? "border-[#18121F] bg-[#FAFAFC] ring-1 ring-[#18121F]/20"
                          : "border-[#EAE5EF] bg-white hover:bg-[#FAFAFC]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <div className="flex items-center gap-1">
                          <span
                            className="h-4 w-4 rounded-full border border-black/10"
                            style={{ backgroundColor: preset.sidebar }}
                            title="Sidebar"
                          />
                          <span
                            className="h-4 w-4 rounded-full border border-black/10"
                            style={{ backgroundColor: preset.primary }}
                            title="Primary"
                          />
                          <span
                            className="h-4 w-4 rounded-full border border-black/10"
                            style={{ backgroundColor: preset.accent }}
                            title="Accent"
                          />
                        </div>
                        {isSelected && <Check className="w-3.5 h-3.5 text-[#18121F]" />}
                      </div>
                      <div className="text-xs font-bold text-[#18121F]">{preset.label}</div>
                      <div className="text-[10px] text-[#716879] mt-0.5 line-clamp-1">
                        {preset.tagline}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Manual Hex & Colour Picker */}
              <div className="pt-4 border-t border-[#EAE5EF] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#18121F]">
                    Manual Colour Adjustment
                  </span>
                  <Badge variant={contrastPassesAA ? "success" : "warning"} className="text-[10px]">
                    Contrast {contrastRatio}:1 ({contrastPassesAA ? "WCAG AA Pass" : "Low Contrast"})
                  </Badge>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-[#716879]">
                      Primary Brand Colour
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        aria-label="Pick primary brand colour"
                        value={draftTheme.primary}
                        onChange={(e) => handleManualPrimaryChange(e.target.value.toUpperCase())}
                        className="h-9 w-11 rounded-lg border border-[#EAE5EF] bg-white p-1 cursor-pointer shrink-0"
                      />
                      <Input
                        value={primaryHexInput}
                        onChange={(e) => handleManualPrimaryChange(e.target.value)}
                        placeholder="#581C87"
                        className="h-9 font-mono text-xs uppercase"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-[#716879]">
                      Secondary / Accent Colour
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        aria-label="Pick secondary accent colour"
                        value={draftTheme.secondary}
                        onChange={(e) => handleManualSecondaryChange(e.target.value.toUpperCase())}
                        className="h-9 w-11 rounded-lg border border-[#EAE5EF] bg-white p-1 cursor-pointer shrink-0"
                      />
                      <Input
                        value={secondaryHexInput}
                        onChange={(e) => handleManualSecondaryChange(e.target.value)}
                        placeholder="#9333EA"
                        className="h-9 font-mono text-xs uppercase"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Save & Reset Actions */}
              <div className="pt-3 border-t border-[#EAE5EF] flex flex-wrap items-center justify-between gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={saving}
                  onClick={() => void handleResetDefault()}
                  className="text-xs gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Reset to Default MemSubs Theme
                </Button>

                <Button
                  type="button"
                  size="sm"
                  disabled={saving}
                  onClick={() => void handleSaveTheme()}
                  style={{
                    backgroundColor: draftTheme.primary,
                    color: primaryFg,
                  }}
                  className="text-xs gap-1.5"
                >
                  {saving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  Apply & Save Theme
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* RIGHT (5 cols): Live Mini-Dashboard Preview */}
        <div className="xl:col-span-5">
          <Card className="border-[#EAE5EF] bg-white sticky top-20 overflow-hidden">
            <CardHeader className="p-4 pb-3 border-b border-[#EAE5EF]">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-sm font-bold text-[#18121F]">
                    Live Dashboard Preview
                  </CardTitle>
                  <CardDescription className="text-[11px] text-[#716879]">
                    Preview your theme before saving.
                  </CardDescription>
                </div>
                <Badge variant="secondary" className="text-[10px] capitalize">
                  {draftTheme.mode}
                </Badge>
              </div>
            </CardHeader>

            <CardContent className="p-4 bg-[#FAFAFC]">
              {/* Mini Simulated App Shell */}
              <div className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] overflow-hidden shadow-sm flex min-h-[320px]">
                {/* Mini Sidebar */}
                <div
                  style={{ backgroundColor: draftTheme.sidebar }}
                  className="w-28 sm:w-32 p-3 text-white flex flex-col justify-between shrink-0"
                >
                  <div className="space-y-3">
                    <div className="flex items-center gap-2">
                      {logoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={logoUrl}
                          alt="Preview logo"
                          className="h-6 w-6 rounded-md object-cover bg-white"
                        />
                      ) : (
                        <div
                          className="h-6 w-6 rounded-md flex items-center justify-center text-[10px] font-bold text-white"
                          style={{ backgroundColor: draftTheme.accent }}
                        >
                          {businessName.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <span className="text-[10px] font-semibold truncate">{businessName}</span>
                    </div>

                    <div className="space-y-1 text-[10px]">
                      <div className="rounded-md bg-white/15 px-2 py-1.5 font-semibold flex items-center gap-1.5">
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: draftTheme.accent }}
                        />
                        Dashboard
                      </div>
                      <div className="px-2 py-1 text-white/65">Members</div>
                      <div className="px-2 py-1 text-white/65">Leads</div>
                      <div className="px-2 py-1 text-white/65">Payments</div>
                      <div className="px-2 py-1 text-white/65">Settings</div>
                    </div>
                  </div>

                  <div className="rounded-md bg-white/10 px-2 py-1 text-[9px] text-white/70">
                    Sidebar tint
                  </div>
                </div>

                {/* Mini Main Canvas */}
                <div className="flex-1 p-3.5 space-y-3 min-w-0">
                  {/* Top Bar */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-[#18121F] truncate">{businessName}</div>
                    <span
                      style={{
                        backgroundColor: draftTheme.primary,
                        color: primaryFg,
                      }}
                      className="rounded-md px-2 py-1 text-[10px] font-semibold shrink-0"
                    >
                      + New Member
                    </span>
                  </div>

                  {/* Mini Tabs */}
                  <div className="inline-flex rounded-lg bg-white border border-[#EAE5EF] p-0.5 text-[10px] gap-1">
                    <span
                      className="rounded-md px-2 py-0.5 font-semibold"
                      style={{
                        color: draftTheme.primary,
                        backgroundColor: `${draftTheme.primary}14`,
                      }}
                    >
                      Overview
                    </span>
                    <span className="px-2 py-0.5 text-[#716879]">Renewals</span>
                    <span className="px-2 py-0.5 text-[#716879]">Ledger</span>
                  </div>

                  {/* Mini KPI Cards */}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-lg border border-[#EAE5EF] bg-white p-2.5">
                      <div className="text-[9px] uppercase text-[#716879] font-semibold">
                        Active
                      </div>
                      <div
                        className="text-base font-bold mt-0.5"
                        style={{ color: draftTheme.primary }}
                      >
                        142
                      </div>
                    </div>
                    <div className="rounded-lg border border-[#EAE5EF] bg-white p-2.5">
                      <div className="text-[9px] uppercase text-[#716879] font-semibold">
                        Collected
                      </div>
                      <div className="text-base font-bold text-[#18121F] mt-0.5">₹1.4L</div>
                    </div>
                  </div>

                  {/* Mini Chart */}
                  <div className="rounded-lg border border-[#EAE5EF] bg-white p-2.5 space-y-2">
                    <div className="text-[10px] font-semibold text-[#18121F]">
                      Collections Trend
                    </div>
                    <div className="flex items-end gap-1.5 h-12">
                      {[42, 65, 52, 84, 70, 96].map((h, i) => (
                        <div
                          key={i}
                          className="flex-1 rounded-t"
                          style={{
                            height: `${h}%`,
                            backgroundColor:
                              i === 5 ? draftTheme.primary : `${draftTheme.secondary}99`,
                          }}
                        />
                      ))}
                    </div>
                  </div>

                  {/* Protected Semantic Status Pills */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="rounded-full bg-emerald-100 text-emerald-800 px-2 py-0.5 text-[9px] font-semibold">
                      Paid / Active
                    </span>
                    <span className="rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 text-[9px] font-semibold">
                      Pending
                    </span>
                    <span className="rounded-full bg-rose-100 text-rose-800 px-2 py-0.5 text-[9px] font-semibold">
                      Expired
                    </span>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
