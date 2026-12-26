"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { toast as sonnerToast } from "sonner";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  ExternalLink,
  Eye,
  Globe,
  ImagePlus,
  Loader2,
  MapPin,
  MessageSquareText,
  Plus,
  RefreshCw,
  Save,
  Share2,
  Trash2,
  Upload,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { prepareImageForUpload } from "@/lib/image-upload-client";
import {
  buildPublicWebsiteMediaUrl,
  DEFAULT_ENQUIRY_FORM_CONFIG,
  MAX_ENQUIRY_OPTIONS,
  MAX_WEBSITE_GALLERY_ITEMS,
  MAX_WEBSITE_SERVICES,
  type PublicWebsiteConfig,
  type PublicWebsiteServiceItem,
} from "@/lib/public-website";
import type { BusinessPublicWebsiteSettings } from "@/lib/public-website-server";

export function PublicWebsiteSettingsPanel() {
  const [settings, setSettings] = useState<BusinessPublicWebsiteSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [uploadingGallery, setUploadingGallery] = useState(false);
  const [replacingGalleryId, setReplacingGalleryId] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Editable form state
  const [published, setPublished] = useState(false);
  const [tagline, setTagline] = useState("");
  const [about, setAbout] = useState("");
  const [services, setServices] = useState<PublicWebsiteServiceItem[]>([]);
  const [contactPhone, setContactPhone] = useState("");
  const [whatsappNumber, setWhatsappNumber] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [address, setAddress] = useState("");
  const [googleMapsUrl, setGoogleMapsUrl] = useState("");
  const [instagram, setInstagram] = useState("");
  const [facebook, setFacebook] = useState("");
  const [youtube, setYoutube] = useState("");
  const [linkedin, setLinkedin] = useState("");
  const [pinterest, setPinterest] = useState("");
  const [websiteUrl, setWebsiteUrl] = useState("");

  // Section 6: Contact & Enquiry Form state
  const [enquiryHeading, setEnquiryHeading] = useState(DEFAULT_ENQUIRY_FORM_CONFIG.heading);
  const [enquiryDescription, setEnquiryDescription] = useState("");
  const [enquirySubmitLabel, setEnquirySubmitLabel] = useState(
    DEFAULT_ENQUIRY_FORM_CONFIG.submit_label
  );
  const [enquiryEmailEnabled, setEnquiryEmailEnabled] = useState(false);
  const [enquiryInterestedEnabled, setEnquiryInterestedEnabled] = useState(true);
  const [enquiryInterestedOptions, setEnquiryInterestedOptions] = useState<string[]>([]);
  const [enquiryMessageEnabled, setEnquiryMessageEnabled] = useState(true);
  const [newOptionDraft, setNewOptionDraft] = useState("");

  // New service draft
  const [newServiceName, setNewServiceName] = useState("");
  const [newServiceDesc, setNewServiceDesc] = useState("");

  const coverInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);

  const hydrateFromSettings = useCallback((data: BusinessPublicWebsiteSettings) => {
    setSettings(data);
    setPublished(data.public_website_published === true);
    const cfg = data.config || {};
    setTagline(cfg.tagline || "");
    setAbout(cfg.about || "");
    setServices(Array.isArray(cfg.services) ? cfg.services : []);
    setContactPhone(cfg.contact_phone || "");
    setWhatsappNumber(cfg.whatsapp_number || "");
    setContactEmail(cfg.contact_email || "");
    setAddress(cfg.address || "");
    setGoogleMapsUrl(cfg.google_maps_url || "");
    setInstagram(cfg.social_links?.instagram || "");
    setFacebook(cfg.social_links?.facebook || "");
    setYoutube(cfg.social_links?.youtube || "");
    setLinkedin(cfg.social_links?.linkedin || "");
    setPinterest(cfg.social_links?.pinterest || "");
    setWebsiteUrl(cfg.social_links?.website || "");
    const ef = cfg.enquiry_form || {};
    setEnquiryHeading(ef.heading || DEFAULT_ENQUIRY_FORM_CONFIG.heading);
    setEnquiryDescription(ef.description || "");
    setEnquirySubmitLabel(ef.submit_label || DEFAULT_ENQUIRY_FORM_CONFIG.submit_label);
    setEnquiryEmailEnabled(ef.email_enabled === true);
    setEnquiryInterestedEnabled(ef.interested_in_enabled !== false);
    setEnquiryInterestedOptions(
      Array.isArray(ef.interested_in_options) ? ef.interested_in_options : []
    );
    setEnquiryMessageEnabled(ef.message_enabled !== false);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/business/public-website");
        if (cancelled) return;
        if (res.status === 403) {
          setSettings(null);
          return;
        }
        const data = (await res.json().catch(() => null)) as
          | BusinessPublicWebsiteSettings
          | { error?: string }
          | null;
        if (cancelled) return;
        if (!res.ok || !data || !("business_id" in data)) {
          setError(
            (data && "error" in data && data.error) || "Could not load Public Website settings."
          );
          return;
        }
        hydrateFromSettings(data);
      } catch {
        if (!cancelled) setError("Network error loading Public Website settings.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [hydrateFromSettings]);

  const handleSave = async (overrides?: {
    published?: boolean;
  }) => {
    setSaving(true);
    setError(null);
    try {
      const nextPublished = overrides?.published ?? published;
      const configPayload: PublicWebsiteConfig = {
        tagline,
        about,
        cover_image_filename: settings?.config.cover_image_filename ?? null,
        services,
        gallery: settings?.config.gallery ?? [],
        contact_phone: contactPhone,
        whatsapp_number: whatsappNumber,
        contact_email: contactEmail,
        address,
        google_maps_url: googleMapsUrl,
        social_links: {
          instagram: instagram || undefined,
          facebook: facebook || undefined,
          youtube: youtube || undefined,
          linkedin: linkedin || undefined,
          pinterest: pinterest || undefined,
          website: websiteUrl || undefined,
        },
        enquiry_form: {
          heading: enquiryHeading.trim() || DEFAULT_ENQUIRY_FORM_CONFIG.heading,
          description: enquiryDescription.trim(),
          submit_label: enquirySubmitLabel.trim() || DEFAULT_ENQUIRY_FORM_CONFIG.submit_label,
          email_enabled: enquiryEmailEnabled,
          interested_in_enabled: enquiryInterestedEnabled,
          interested_in_options: enquiryInterestedOptions,
          message_enabled: enquiryMessageEnabled,
        },
      };

      const res = await fetch("/api/business/public-website", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          public_website_published: nextPublished,
          config: configPayload,
        }),
      });
      const data = (await res.json().catch(() => null)) as BusinessPublicWebsiteSettings | { error?: string } | null;
      if (!res.ok || !data || !("business_id" in data)) {
        const msg = (data && "error" in data && data.error) || "Could not save Public Website settings.";
        setError(msg);
        sonnerToast.error(msg);
        return;
      }
      hydrateFromSettings(data);
      sonnerToast.success(
        nextPublished ? "Public Website saved & published ✅" : "Public Website draft saved ✅"
      );
    } catch {
      setError("Network error while saving Public Website settings.");
      sonnerToast.error("Network error while saving Public Website settings.");
    } finally {
      setSaving(false);
    }
  };

  const handleUploadMedia = async (
    file: File,
    kind: "cover" | "gallery",
    replaceId?: string | null
  ) => {
    const preset = kind === "cover" ? "website_cover" : "website_gallery";
    const prepared = await prepareImageForUpload(file, preset);
    if (!prepared.ok) {
      sonnerToast.error(prepared.error);
      return;
    }

    const fd = new FormData();
    fd.append("kind", kind);
    fd.append("file", prepared.file);
    if (replaceId) fd.append("replaceId", replaceId);

    const res = await fetch("/api/business/public-website/media", {
      method: "POST",
      body: fd,
    });
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      settings?: BusinessPublicWebsiteSettings;
    };
    if (!res.ok || !body.settings) {
      sonnerToast.error(body.error || "Could not upload image. Existing image preserved.");
      return;
    }
    hydrateFromSettings(body.settings);
    sonnerToast.success(kind === "cover" ? "Cover image updated ✅" : "Gallery photo saved ✅");
  };

  const handleDeleteMedia = async (kind: "cover" | "gallery", filename?: string) => {
    const qs = new URLSearchParams({ kind });
    if (filename) qs.set("filename", filename);
    const res = await fetch(`/api/business/public-website/media?${qs.toString()}`, {
      method: "DELETE",
    });
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      settings?: BusinessPublicWebsiteSettings;
    };
    if (!res.ok || !body.settings) {
      sonnerToast.error(body.error || "Could not remove image.");
      return;
    }
    hydrateFromSettings(body.settings);
    sonnerToast.success("Image removed.");
  };

  const handleAddService = () => {
    const name = newServiceName.trim();
    if (!name) {
      sonnerToast.error("Enter a service or facility name.");
      return;
    }
    if (services.length >= MAX_WEBSITE_SERVICES) {
      sonnerToast.error(`You can add up to ${MAX_WEBSITE_SERVICES} services.`);
      return;
    }
    setServices((prev) => [
      ...prev,
      {
        id: `svc-${Date.now()}`,
        name: name.slice(0, 100),
        description: newServiceDesc.trim().slice(0, 500),
      },
    ]);
    setNewServiceName("");
    setNewServiceDesc("");
  };

  if (loading) {
    return (
      <Card className="border-[#EAE5EF] bg-white">
        <CardContent className="p-6 flex items-center gap-2 text-xs text-[#5F5768]">
          <Loader2 className="w-4 h-4 animate-spin text-[#581C87]" /> Loading Public Website settings…
        </CardContent>
      </Card>
    );
  }

  if (!settings) {
    return null;
  }

  const gallery = settings.config.gallery || [];
  const coverUrl = settings.config.cover_image_filename
    ? buildPublicWebsiteMediaUrl(settings.business_id, settings.config.cover_image_filename)
    : null;
  const previewPath = settings.public_username
    ? `/${settings.public_username}?preview=1`
    : null;

  return (
    <Card className="border-[#EAE5EF] bg-white">
      <CardHeader className="p-5 pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base font-bold text-[#18121F] flex items-center gap-2">
              <Globe className="w-4 h-4 text-[#581C87]" />
              Public Website
            </CardTitle>
            <CardDescription className="text-xs text-[#5F5768] mt-0.5">
              Configure your one-page business website and enquiry form. Save drafts anytime and publish when ready.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={published ? "success" : "secondary"} className="text-[10px]">
              {published ? "Published" : "Unpublished (Draft)"}
            </Badge>
          </div>
        </div>
      </CardHeader>

      <CardContent className="p-5 pt-2 space-y-6">
        {error && (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
            {error}
          </div>
        )}

        {/* Assigned Public URL & Publishing Control */}
        <div
          className={`rounded-2xl border p-4 sm:p-5 space-y-4 transition-colors ${
            published
              ? "border-emerald-200 bg-emerald-50/40"
              : "border-[#E5DAF1] bg-[#FAF7FC]"
          }`}
        >
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-block h-2.5 w-2.5 rounded-full ${
                    published ? "bg-emerald-500" : "bg-amber-500"
                  }`}
                  aria-hidden="true"
                />
                <p className="text-sm font-bold text-[#18121F]">
                  {published ? "Public Website is Live" : "Public Website is Unpublished (Draft)"}
                </p>
                <Badge
                  variant={published ? "success" : "secondary"}
                  className="text-[10px] font-semibold"
                >
                  {published ? "Visible to Visitors" : "Hidden from Public"}
                </Badge>
              </div>
              <p className="text-xs text-[#5F5768]">
                Username:{" "}
                <strong className="font-mono text-[#581C87]">
                  /{settings.public_username || "not-assigned"}
                </strong>{" "}
                · Managed exclusively by the platform Super Admin.
              </p>
            </div>

            {/* Segmented Publish Toggle */}
            <div
              role="radiogroup"
              aria-label="Website publication status"
              className="inline-grid grid-cols-2 rounded-xl border border-[#EAE5EF] bg-white p-1 shadow-2xs shrink-0 sm:w-64"
            >
              <button
                type="button"
                role="radio"
                aria-checked={!published}
                onClick={() => setPublished(false)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A855F7]/40 cursor-pointer ${
                  !published
                    ? "bg-[#581C87] text-white shadow-2xs"
                    : "text-[#5F5768] hover:text-[#18121F]"
                }`}
              >
                Unpublished
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={published}
                onClick={() => setPublished(true)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 cursor-pointer ${
                  published
                    ? "bg-emerald-600 text-white shadow-2xs"
                    : "text-[#5F5768] hover:text-[#18121F]"
                }`}
              >
                Published
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 pt-3 border-t border-[#EAE5EF]/80">
            <div className="flex-1 min-w-0 rounded-lg border border-[#EAE5EF] bg-white px-3 py-2 font-mono text-xs text-[#581C87] truncate">
              {settings.public_url}
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {published && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-9 text-xs gap-1.5 bg-white border-[#EAE5EF] hover:border-[#D8C4EC]"
                  onClick={() => {
                    navigator.clipboard?.writeText(settings.public_url);
                    setCopiedUrl(true);
                    window.setTimeout(() => setCopiedUrl(false), 2000);
                  }}
                >
                  {copiedUrl ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-[#581C87]" aria-hidden="true" />
                  )}
                  {copiedUrl ? "Copied URL" : "Copy URL"}
                </Button>
              )}
              {previewPath && (
                <a
                  href={published ? `/${settings.public_username}` : previewPath}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#EAE5EF] bg-white px-3 text-xs font-semibold text-[#18121F] hover:border-[#D8C4EC] hover:bg-[#FAF7FC] transition"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-[#581C87]" aria-hidden="true" />
                  {published ? "View Live Website" : "Preview Draft"}
                </a>
              )}
            </div>
          </div>
        </div>

        {/* 1. Business Information & Cover Image */}
        <div className="space-y-3 border-t border-[#EAE5EF] pt-5">
          <h4 className="text-sm font-bold text-[#18121F]">1. Business Information &amp; Cover Image</h4>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Tagline</label>
              <Input
                maxLength={140}
                placeholder="A short one-line introduction for your business"
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Cover / Hero Image</label>
              <input
                ref={coverInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  setUploadingCover(true);
                  await handleUploadMedia(file, "cover");
                  setUploadingCover(false);
                }}
              />
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={uploadingCover}
                  onClick={() => coverInputRef.current?.click()}
                  className="h-10 text-xs gap-1.5"
                >
                  {uploadingCover ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                  {coverUrl ? "Replace Cover" : "Upload Cover"}
                </Button>
                {coverUrl && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => handleDeleteMedia("cover")}
                    className="h-10 text-xs text-rose-700 hover:bg-rose-50 gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Remove
                  </Button>
                )}
              </div>
            </div>
          </div>

          {coverUrl && (
            <div className="overflow-hidden rounded-xl border border-[#EAE5EF] bg-[#FAFAFC]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={coverUrl} alt="Website cover preview" className="h-40 w-full object-cover" />
            </div>
          )}

          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#18121F]">About Business</label>
            <textarea
              rows={4}
              maxLength={2500}
              placeholder="Tell visitors about your business, experience, timings, and what makes it special."
              value={about}
              onChange={(e) => setAbout(e.target.value)}
              className="w-full rounded-lg border border-[#EAE5EF] bg-white px-3 py-2.5 text-sm leading-relaxed text-[#18121F] focus:border-[#9333EA] focus:outline-none focus:ring-2 focus:ring-[#A855F7]/30"
            />
          </div>
        </div>

        {/* 2. Services & Facilities */}
        <div className="space-y-3 border-t border-[#EAE5EF] pt-5">
          <div>
            <h4 className="text-sm font-bold text-[#18121F]">2. Services &amp; Facilities</h4>
            <p className="text-xs text-[#5F5768]">
              Add the services, classes, facilities, or offerings you want to highlight. Leave empty to hide this section.
            </p>
          </div>

          {services.length > 0 && (
            <div className="space-y-2.5">
              {services.map((svc, idx) => (
                <div key={svc.id} className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] p-3 space-y-2">
                  <div className="flex items-center gap-2">
                    <Input
                      value={svc.name}
                      maxLength={100}
                      onChange={(e) =>
                        setServices((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item))
                        )
                      }
                      placeholder="Service name"
                      className="h-9 text-xs font-semibold bg-white"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setServices((prev) => prev.filter((_, i) => i !== idx))}
                      className="h-9 px-2.5 text-rose-700 hover:bg-rose-50"
                      aria-label={`Remove ${svc.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={svc.description}
                    onChange={(e) =>
                      setServices((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, description: e.target.value } : item
                        )
                      )
                    }
                    placeholder="Short description of this service or facility"
                    className="w-full rounded-lg border border-[#EAE5EF] bg-white px-2.5 py-2 text-xs text-[#18121F] focus:border-[#9333EA] focus:outline-none"
                  />
                </div>
              ))}
            </div>
          )}

          <div className="rounded-xl border border-dashed border-[#D9C9E8] bg-[#FAF7FC]/60 p-3.5 space-y-2.5">
            <Input
              value={newServiceName}
              maxLength={100}
              onChange={(e) => setNewServiceName(e.target.value)}
              placeholder="New service or facility name"
              className="h-9 text-xs bg-white"
            />
            <textarea
              rows={2}
              maxLength={500}
              value={newServiceDesc}
              onChange={(e) => setNewServiceDesc(e.target.value)}
              placeholder="Describe this service or facility (optional)"
              className="w-full rounded-lg border border-[#EAE5EF] bg-white px-2.5 py-2 text-xs text-[#18121F] focus:border-[#9333EA] focus:outline-none"
            />
            <Button type="button" size="sm" variant="outline" onClick={handleAddService} className="h-8 text-xs gap-1">
              <Plus className="w-3.5 h-3.5" /> Add Service
            </Button>
          </div>
        </div>

        {/* 3. Photo Gallery */}
        <div className="space-y-3 border-t border-[#EAE5EF] pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-[#18121F]">3. Photo Gallery</h4>
              <p className="text-xs text-[#5F5768]">
                Upload up to {MAX_WEBSITE_GALLERY_ITEMS} photos ({gallery.length} / {MAX_WEBSITE_GALLERY_ITEMS} used). Supports JPG, PNG, WebP, and iPhone HEIC.
              </p>
            </div>
            <div>
              <input
                ref={galleryInputRef}
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
                className="hidden"
                onChange={async (e) => {
                  const files = Array.from(e.target.files || []);
                  e.target.value = "";
                  if (files.length === 0) return;
                  setUploadingGallery(true);
                  for (const file of files) {
                    await handleUploadMedia(file, "gallery");
                  }
                  setUploadingGallery(false);
                }}
              />
              <input
                ref={replaceInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  const targetId = replacingGalleryId;
                  e.target.value = "";
                  setReplacingGalleryId(null);
                  if (!file || !targetId) return;
                  setUploadingGallery(true);
                  await handleUploadMedia(file, "gallery", targetId);
                  setUploadingGallery(false);
                }}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={uploadingGallery || gallery.length >= MAX_WEBSITE_GALLERY_ITEMS}
                onClick={() => galleryInputRef.current?.click()}
                className="h-8 text-xs gap-1.5"
              >
                {uploadingGallery ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImagePlus className="w-3.5 h-3.5" />}
                Upload Photos
              </Button>
            </div>
          </div>

          {gallery.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {gallery.map((item) => (
                <div key={item.id} className="overflow-hidden rounded-xl border border-[#EAE5EF] bg-white">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={buildPublicWebsiteMediaUrl(settings.business_id, item.filename)}
                    alt={item.caption || "Gallery photo"}
                    className="h-28 w-full object-cover"
                  />
                  <div className="flex items-center justify-between gap-1 p-2 border-t border-[#EAE5EF]">
                    <button
                      type="button"
                      onClick={() => {
                        setReplacingGalleryId(item.id);
                        replaceInputRef.current?.click();
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#581C87] hover:underline cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" /> Replace
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteMedia("gallery", item.filename)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-700 hover:underline cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" /> Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 4. Contact & Google Maps */}
        <div className="space-y-3 border-t border-[#EAE5EF] pt-5">
          <h4 className="text-sm font-bold text-[#18121F] flex items-center gap-1.5">
            <MapPin className="w-4 h-4 text-[#581C87]" /> 4. Contact Information &amp; Location
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Phone Number</label>
              <Input value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} placeholder="+91 98765 43210" />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">WhatsApp Number</label>
              <Input value={whatsappNumber} onChange={(e) => setWhatsappNumber(e.target.value)} placeholder="+91 98765 43210" />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Email Address</label>
              <Input type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} placeholder="contact@yourbusiness.com" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Complete Business Address</label>
              <textarea
                rows={2}
                maxLength={500}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Street, area, city, state, PIN code"
                className="w-full rounded-lg border border-[#EAE5EF] bg-white px-3 py-2 text-xs text-[#18121F] focus:border-[#9333EA] focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Google Maps URL</label>
              <Input
                type="url"
                value={googleMapsUrl}
                onChange={(e) => setGoogleMapsUrl(e.target.value)}
                placeholder="https://maps.google.com/..."
              />
            </div>
          </div>
        </div>

        {/* 5. Social Media Links */}
        <div className="space-y-3 border-t border-[#EAE5EF] pt-5">
          <h4 className="text-sm font-bold text-[#18121F] flex items-center gap-1.5">
            <Share2 className="w-4 h-4 text-[#581C87]" /> 5. Social Media Links (Optional)
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Instagram</label>
              <Input type="url" value={instagram} onChange={(e) => setInstagram(e.target.value)} placeholder="https://instagram.com/..." />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Facebook</label>
              <Input type="url" value={facebook} onChange={(e) => setFacebook(e.target.value)} placeholder="https://facebook.com/..." />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">YouTube</label>
              <Input type="url" value={youtube} onChange={(e) => setYoutube(e.target.value)} placeholder="https://youtube.com/..." />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">LinkedIn</label>
              <Input type="url" value={linkedin} onChange={(e) => setLinkedin(e.target.value)} placeholder="https://linkedin.com/..." />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Pinterest</label>
              <Input type="url" value={pinterest} onChange={(e) => setPinterest(e.target.value)} placeholder="https://pinterest.com/..." />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#18121F]">Other Website URL</label>
              <Input type="url" value={websiteUrl} onChange={(e) => setWebsiteUrl(e.target.value)} placeholder="https://yourwebsite.com" />
            </div>
          </div>
        </div>

        {/* 6. Contact & Enquiry Form Settings + Live Preview */}
        <div className="space-y-4 border-t border-[#EAE5EF] pt-5">
          <div>
            <h4 className="text-sm font-bold text-[#18121F] flex items-center gap-1.5">
              <MessageSquareText className="w-4 h-4 text-[#581C87]" /> 6. Contact &amp; Enquiry Form
            </h4>
            <p className="text-xs text-[#5F5768] mt-0.5">
              Customize the enquiry form embedded on your Public Website. All submissions automatically enter your Leads list with source <strong>Public Website</strong>.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
            {/* Left: Form Configuration */}
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#18121F]">Form Heading</label>
                  <Input
                    maxLength={100}
                    value={enquiryHeading}
                    onChange={(e) => setEnquiryHeading(e.target.value)}
                    placeholder="Send an Enquiry"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#18121F]">Submit Button Text</label>
                  <Input
                    maxLength={40}
                    value={enquirySubmitLabel}
                    onChange={(e) => setEnquirySubmitLabel(e.target.value)}
                    placeholder="Submit Enquiry"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#18121F]">Form Description (Optional)</label>
                <Input
                  maxLength={300}
                  value={enquiryDescription}
                  onChange={(e) => setEnquiryDescription(e.target.value)}
                  placeholder="Share your details and our team will contact you shortly."
                />
              </div>

              {/* Field Toggles */}
              <div className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] p-3.5 space-y-2.5">
                <p className="text-xs font-semibold text-[#18121F]">Form Fields</p>
                <div className="flex items-center justify-between text-xs py-1">
                  <span className="font-medium text-[#18121F]">Full Name</span>
                  <Badge variant="secondary" className="text-[10px]">Always Required</Badge>
                </div>
                <div className="flex items-center justify-between text-xs py-1 border-t border-[#EAE5EF]">
                  <span className="font-medium text-[#18121F]">Mobile Number</span>
                  <Badge variant="secondary" className="text-[10px]">Always Required</Badge>
                </div>
                <label className="flex items-center justify-between text-xs py-1 border-t border-[#EAE5EF] cursor-pointer">
                  <span className="font-medium text-[#18121F]">Email Field (Optional)</span>
                  <input
                    type="checkbox"
                    checked={enquiryEmailEnabled}
                    onChange={(e) => setEnquiryEmailEnabled(e.target.checked)}
                    className="h-4 w-4 accent-[#581C87] rounded cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between text-xs py-1 border-t border-[#EAE5EF] cursor-pointer">
                  <span className="font-medium text-[#18121F]">Interested In Dropdown</span>
                  <input
                    type="checkbox"
                    checked={enquiryInterestedEnabled}
                    onChange={(e) => setEnquiryInterestedEnabled(e.target.checked)}
                    className="h-4 w-4 accent-[#581C87] rounded cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between text-xs py-1 border-t border-[#EAE5EF] cursor-pointer">
                  <span className="font-medium text-[#18121F]">Message Field (Optional)</span>
                  <input
                    type="checkbox"
                    checked={enquiryMessageEnabled}
                    onChange={(e) => setEnquiryMessageEnabled(e.target.checked)}
                    className="h-4 w-4 accent-[#581C87] rounded cursor-pointer"
                  />
                </label>
              </div>

              {/* Business-Specific Interested In Options */}
              {enquiryInterestedEnabled && (
                <div className="rounded-xl border border-[#EAE5EF] bg-white p-3.5 space-y-3">
                  <div>
                    <p className="text-xs font-semibold text-[#18121F]">
                      Interested In Dropdown Options ({enquiryInterestedOptions.length} / {MAX_ENQUIRY_OPTIONS})
                    </p>
                    <p className="text-[11px] text-[#716879]">
                      Add options tailored to your business (classes, plans, batches, trial sessions, or services).
                    </p>
                  </div>

                  {enquiryInterestedOptions.length > 0 && (
                    <div className="space-y-1.5">
                      {enquiryInterestedOptions.map((opt, idx) => (
                        <div key={`${idx}-${opt}`} className="flex items-center gap-1.5">
                          <Input
                            value={opt}
                            maxLength={80}
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              setEnquiryInterestedOptions((prev) =>
                                prev.map((item, i) => (i === idx ? nextVal : item))
                              );
                            }}
                            className="h-8 text-xs flex-1"
                          />
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={idx === 0}
                            onClick={() =>
                              setEnquiryInterestedOptions((prev) => {
                                if (idx === 0) return prev;
                                const copy = [...prev];
                                [copy[idx - 1], copy[idx]] = [copy[idx], copy[idx - 1]];
                                return copy;
                              })
                            }
                            className="h-8 w-8 p-0 text-[#5F5768]"
                            aria-label="Move option up"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={idx === enquiryInterestedOptions.length - 1}
                            onClick={() =>
                              setEnquiryInterestedOptions((prev) => {
                                if (idx === prev.length - 1) return prev;
                                const copy = [...prev];
                                [copy[idx], copy[idx + 1]] = [copy[idx + 1], copy[idx]];
                                return copy;
                              })
                            }
                            className="h-8 w-8 p-0 text-[#5F5768]"
                            aria-label="Move option down"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              setEnquiryInterestedOptions((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="h-8 w-8 p-0 text-rose-700 hover:bg-rose-50"
                            aria-label={`Delete ${opt}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex gap-2">
                    <Input
                      value={newOptionDraft}
                      maxLength={80}
                      onChange={(e) => setNewOptionDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          const clean = newOptionDraft.trim().replace(/\s+/g, " ");
                          if (!clean) return;
                          if (enquiryInterestedOptions.some((o) => o.toLowerCase() === clean.toLowerCase())) {
                            sonnerToast.error("That option already exists.");
                            return;
                          }
                          if (enquiryInterestedOptions.length >= MAX_ENQUIRY_OPTIONS) {
                            sonnerToast.error(`Maximum ${MAX_ENQUIRY_OPTIONS} options allowed.`);
                            return;
                          }
                          setEnquiryInterestedOptions((prev) => [...prev, clean]);
                          setNewOptionDraft("");
                        }
                      }}
                      placeholder="Add dropdown option (e.g. Monthly Membership)"
                      className="h-9 text-xs"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const clean = newOptionDraft.trim().replace(/\s+/g, " ");
                        if (!clean) {
                          sonnerToast.error("Enter a non-empty option.");
                          return;
                        }
                        if (enquiryInterestedOptions.some((o) => o.toLowerCase() === clean.toLowerCase())) {
                          sonnerToast.error("That option already exists.");
                          return;
                        }
                        if (enquiryInterestedOptions.length >= MAX_ENQUIRY_OPTIONS) {
                          sonnerToast.error(`Maximum ${MAX_ENQUIRY_OPTIONS} options allowed.`);
                          return;
                        }
                        setEnquiryInterestedOptions((prev) => [...prev, clean]);
                        setNewOptionDraft("");
                      }}
                      className="h-9 text-xs gap-1 shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add
                    </Button>
                  </div>
                </div>
              )}
            </div>

            {/* Right: Live Enquiry Form Preview */}
            <div className="rounded-2xl border border-[#D9C9E8] bg-[#FAF7FC] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#581C87]">
                  <Eye className="w-3.5 h-3.5" /> Live Form Preview
                </span>
                <span className="text-[11px] text-[#716879]">Save to update public page</span>
              </div>

              <div className="rounded-xl border border-[#EAE5EF] bg-white p-5 space-y-3.5 shadow-2xs">
                <div className="text-center space-y-1">
                  <h5 className="text-base font-bold text-[#18121F]">
                    {enquiryHeading.trim() || "Send an Enquiry"}
                  </h5>
                  {enquiryDescription.trim() && (
                    <p className="text-xs text-[#5F5768]">{enquiryDescription.trim()}</p>
                  )}
                </div>

                <div className="space-y-2.5 text-xs">
                  <div>
                    <span className="block font-medium text-[#18121F] mb-1">
                      Full Name <span className="text-rose-600">*</span>
                    </span>
                    <div className="h-9 rounded-lg border border-[#EAE5EF] bg-[#FAFAFC] px-3 flex items-center text-[#9B93A3]">
                      Enter your full name
                    </div>
                  </div>
                  <div>
                    <span className="block font-medium text-[#18121F] mb-1">
                      Mobile Number <span className="text-rose-600">*</span>
                    </span>
                    <div className="h-9 rounded-lg border border-[#EAE5EF] bg-[#FAFAFC] px-3 flex items-center text-[#9B93A3]">
                      e.g. 98765 43210
                    </div>
                  </div>
                  {enquiryEmailEnabled && (
                    <div>
                      <span className="block font-medium text-[#18121F] mb-1">Email (Optional)</span>
                      <div className="h-9 rounded-lg border border-[#EAE5EF] bg-[#FAFAFC] px-3 flex items-center text-[#9B93A3]">
                        you@example.com
                      </div>
                    </div>
                  )}
                  {enquiryInterestedEnabled && enquiryInterestedOptions.length > 0 && (
                    <div>
                      <span className="block font-medium text-[#18121F] mb-1">
                        Interested In (Optional)
                      </span>
                      <select
                        disabled
                        className="h-9 w-full rounded-lg border border-[#EAE5EF] bg-[#FAFAFC] px-2.5 text-xs text-[#5F5768]"
                      >
                        <option>Select an option ({enquiryInterestedOptions.length} options)</option>
                      </select>
                    </div>
                  )}
                  {enquiryMessageEnabled && (
                    <div>
                      <span className="block font-medium text-[#18121F] mb-1">Message (Optional)</span>
                      <div className="h-16 rounded-lg border border-[#EAE5EF] bg-[#FAFAFC] p-2.5 text-[#9B93A3]">
                        Enter your message
                      </div>
                    </div>
                  )}
                  <div className="pt-1">
                    <div className="h-9 rounded-lg bg-[#581C87] text-white font-semibold flex items-center justify-center">
                      {enquirySubmitLabel.trim() || "Submit Enquiry"}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Save & Publish Footer Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] px-4 py-3">
          <p className="text-xs text-[#5F5768]">
            {published
              ? "Saving will update your live public website immediately."
              : "Your website is currently hidden from public visitors until published."}
          </p>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => handleSave({ published: false })}
              className="h-9 text-xs font-medium gap-1.5 bg-white border-[#EAE5EF]"
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" /> Save Draft
            </Button>
            <Button
              type="button"
              disabled={saving}
              onClick={() => handleSave({ published: true })}
              className="h-9 text-xs font-semibold gap-1.5 bg-[#581C87] hover:bg-[#3B0764] text-white shadow-sm"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Globe className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {published ? "Save & Keep Live" : "Publish Website"}
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
