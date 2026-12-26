import React from "react";
import {
  ArrowRight,
  Award,
  Building2,
  CheckCircle2,
  ExternalLink,
  Globe,
  Images,
  Layers,
  Mail,
  MapPin,
  MessageCircle,
  MessageSquareText,
  Phone,
  ShieldCheck,
  Sparkles,
  Star,
} from "lucide-react";
import { buildBrandThemeCssVars } from "@/lib/brand-themes";
import { buildPublicWebsiteMediaUrl } from "@/lib/public-website";
import { buildWhatsAppLink } from "@/lib/utils";
import type { PublicWebsiteRenderData } from "@/lib/public-website-server";
import PublicEnquiryForm from "@/components/public/public-enquiry-form";

function getInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase() || "B";
}

const SERVICE_ACCENTS = [
  {
    bg: "bg-purple-50",
    border: "border-purple-200/80",
    text: "text-purple-700",
    bar: "from-purple-600 to-fuchsia-500",
    Icon: Sparkles,
  },
  {
    bg: "bg-indigo-50",
    border: "border-indigo-200/80",
    text: "text-indigo-700",
    bar: "from-indigo-600 to-violet-500",
    Icon: Layers,
  },
  {
    bg: "bg-emerald-50",
    border: "border-emerald-200/80",
    text: "text-emerald-700",
    bar: "from-emerald-600 to-teal-500",
    Icon: CheckCircle2,
  },
  {
    bg: "bg-amber-50",
    border: "border-amber-200/80",
    text: "text-amber-700",
    bar: "from-amber-500 to-orange-500",
    Icon: Star,
  },
  {
    bg: "bg-sky-50",
    border: "border-sky-200/80",
    text: "text-sky-700",
    bar: "from-sky-600 to-cyan-500",
    Icon: ShieldCheck,
  },
  {
    bg: "bg-rose-50",
    border: "border-rose-200/80",
    text: "text-rose-700",
    bar: "from-rose-600 to-pink-500",
    Icon: Award,
  },
] as const;

type SocialPlatform = "Instagram" | "Facebook" | "YouTube" | "LinkedIn" | "Pinterest" | "Website";

function SocialIcon({ platform }: { platform: SocialPlatform }) {
  switch (platform) {
    case "Instagram":
      return (
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
          <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
          <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
        </svg>
      );
    case "Facebook":
      return (
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M14 13.5h2.5l1-4H14v-2c0-1.03 0-2 2-2h1.5V2.14c-.326-.043-1.557-.14-2.857-.14C11.928 2 10 3.657 10 6.7v2.8H7v4h3V22h4v-8.5z" />
        </svg>
      );
    case "YouTube":
      return (
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M23.5 6.2a3.01 3.01 0 0 0-2.12-2.13C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.38.57A3.01 3.01 0 0 0 .5 6.2C0 8.1 0 12 0 12s0 3.9.5 5.8a3.01 3.01 0 0 0 2.12 2.13C4.5 20.5 12 20.5 12 20.5s7.5 0 9.38-.57a3.01 3.01 0 0 0 2.12-2.13C24 15.9 24 12 24 12s0-3.9-.5-5.8zM9.6 15.6V8.4l6.3 3.6-6.3 3.6z" />
        </svg>
      );
    case "LinkedIn":
      return (
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M6.94 5a2 2 0 1 1-4-.002 2 2 0 0 1 4 .002ZM7 8.48H3V21h4V8.48Zm6.32 0H9.34V21h3.94v-6.57c0-3.66 4.77-4 4.77 0V21H22v-7.93c0-6.17-7.06-5.94-8.72-2.91l.04-1.68Z" />
        </svg>
      );
    case "Pinterest":
      return (
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12.017 2C6.486 2 2 6.486 2 12.017c0 4.242 2.636 7.868 6.357 9.327-.088-.792-.167-2.008.035-2.872.182-.78 1.175-4.978 1.175-4.978s-.3-.6-.3-1.486c0-1.392.807-2.432 1.812-2.432.854 0 1.267.641 1.267 1.41 0 .859-.547 2.144-.83 3.334-.236.998.5 1.812 1.484 1.812 1.781 0 3.151-1.878 3.151-4.588 0-2.398-1.723-4.075-4.184-4.075-2.851 0-4.524 2.138-4.524 4.349 0 .861.332 1.784.746 2.286.082.1.094.187.07.289-.076.316-.246.998-.279 1.137-.044.184-.146.223-.337.134-1.258-.585-2.044-2.423-2.044-3.9 0-3.176 2.307-6.092 6.652-6.092 3.492 0 6.207 2.488 6.207 5.814 0 3.47-2.188 6.263-5.226 6.263-1.02 0-1.98-.53-2.308-1.157l-.628 2.393c-.227.875-.842 1.971-1.253 2.639.944.292 1.945.45 2.984.45 5.531 0 10.017-4.486 10.017-10.017C22.034 6.486 17.548 2 12.017 2Z" />
        </svg>
      );
    case "Website":
    default:
      return <Globe className="h-4 w-4 shrink-0" aria-hidden="true" />;
  }
}

const SOCIAL_STYLES: Record<SocialPlatform, string> = {
  Instagram: "border-pink-200 bg-pink-50/70 text-pink-700 hover:bg-pink-100/80",
  Facebook: "border-blue-200 bg-blue-50/70 text-blue-700 hover:bg-blue-100/80",
  YouTube: "border-red-200 bg-red-50/70 text-red-700 hover:bg-red-100/80",
  LinkedIn: "border-sky-200 bg-sky-50/70 text-sky-700 hover:bg-sky-100/80",
  Pinterest: "border-rose-200 bg-rose-50/70 text-rose-700 hover:bg-rose-100/80",
  Website: "border-[#E5DAF1] bg-[#FAF7FC] text-[#581C87] hover:bg-[#F3EFF7]",
};

export function PublicBusinessWebsite({
  data,
  isPreview = false,
}: {
  data: PublicWebsiteRenderData;
  isPreview?: boolean;
}) {
  const themeVars = buildBrandThemeCssVars(data.brand_theme);
  const coverUrl = data.config.cover_image_filename
    ? buildPublicWebsiteMediaUrl(data.id, data.config.cover_image_filename)
    : null;
  const services = (data.config.services || []).filter((s) => s.name.trim());
  const gallery = data.config.gallery || [];

  const hasAbout = Boolean(data.about.trim());
  const hasServices = services.length > 0;
  const hasGallery = gallery.length > 0;
  const hasMapLink = Boolean(
    data.google_maps_url || (data.latitude !== null && data.longitude !== null)
  );
  const mapHref =
    data.google_maps_url ||
    (data.latitude !== null && data.longitude !== null
      ? `https://www.google.com/maps/search/?api=1&query=${data.latitude},${data.longitude}`
      : "");
  const hasContact = Boolean(
    data.contact_phone ||
      data.whatsapp_number ||
      data.contact_email ||
      data.address ||
      hasMapLink
  );

  const socialItems: Array<{ label: SocialPlatform; href: string }> = (
    [
      { label: "Instagram" as const, href: data.social_links.instagram },
      { label: "Facebook" as const, href: data.social_links.facebook },
      { label: "YouTube" as const, href: data.social_links.youtube },
      { label: "LinkedIn" as const, href: data.social_links.linkedin },
      { label: "Pinterest" as const, href: data.social_links.pinterest },
      { label: "Website" as const, href: data.social_links.website },
    ] as const
  ).filter((item): item is { label: SocialPlatform; href: string } => Boolean(item.href));

  const enquiryOpen = data.is_active && data.leads_management_enabled !== false;

  const whatsappHref = data.whatsapp_number
    ? buildWhatsAppLink(
        data.whatsapp_number,
        `Hello ${data.business_name}, I would like to know more about your services.`
      )
    : "";

  const navLinks = [
    ...(hasAbout ? [{ href: "#about", label: "About" }] : []),
    ...(hasServices ? [{ href: "#services", label: "Services" }] : []),
    ...(hasGallery ? [{ href: "#gallery", label: "Gallery" }] : []),
    ...(hasContact ? [{ href: "#contact", label: "Contact" }] : []),
  ];

  return (
    <div style={themeVars} className="min-h-screen bg-[#F7F5FA] text-[#18121F] font-sans scroll-smooth">
      {isPreview && !data.public_website_published && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-center text-xs font-medium text-amber-900">
          Preview Mode — This website is currently unpublished and hidden from public visitors.
        </div>
      )}

      {/* 1. STICKY HEADER */}
      <header className="sticky top-0 z-30 border-b border-[#EAE5EF] bg-white/95 backdrop-blur-md shadow-[0_1px_2px_rgba(24,18,31,0.04)]">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <a href="#top" className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            {data.logo_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={data.logo_url}
                alt={`${data.business_name} logo`}
                className="h-10 w-10 rounded-xl border border-[#EAE5EF] bg-white object-contain p-0.5 shadow-2xs shrink-0"
              />
            ) : (
              <div
                aria-hidden="true"
                style={{
                  background:
                    "linear-gradient(135deg, var(--brand-primary, #581C87), var(--brand-secondary, #9333EA))",
                }}
                className="grid h-10 w-10 place-items-center rounded-xl text-sm font-bold text-white shadow-xs shrink-0"
              >
                {getInitials(data.business_name)}
              </div>
            )}
            <span className="truncate text-sm sm:text-base font-bold tracking-tight text-[#18121F]">
              {data.business_name}
            </span>
          </a>

          {navLinks.length > 0 && (
            <nav aria-label="Website sections" className="hidden md:flex items-center gap-1">
              {navLinks.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  className="rounded-lg px-3 py-2 text-sm font-medium text-[#5F5768] hover:bg-[var(--brand-soft,#F3EFF7)] hover:text-[var(--brand-primary,#581C87)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent,#A855F7)] focus-visible:ring-offset-1 transition"
                >
                  {link.label}
                </a>
              ))}
            </nav>
          )}

          <a
            href="#enquiry"
            style={{ backgroundColor: "var(--brand-primary, #581C87)" }}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl px-4 text-xs sm:text-sm font-semibold text-white shadow-xs transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent,#A855F7)] focus-visible:ring-offset-2 shrink-0"
          >
            <span>Enquire Now</span>
            <ArrowRight className="h-3.5 w-3.5 hidden sm:inline" />
          </a>
        </div>

        {/* Mobile Quick-Jump Pill Bar */}
        {navLinks.length > 0 && (
          <nav
            aria-label="Mobile section navigation"
            className="flex md:hidden items-center gap-2 overflow-x-auto border-t border-[#F1ECF6] bg-[#FAFAFC] px-4 py-2"
          >
            {navLinks.map((link) => (
              <a
                key={`mob-${link.href}`}
                href={link.href}
                className="inline-flex min-h-9 items-center shrink-0 rounded-full border border-[#EAE5EF] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#5F5768] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent,#A855F7)] active:bg-[var(--brand-soft,#F3EFF7)] active:text-[var(--brand-primary,#581C87)]"
              >
                {link.label}
              </a>
            ))}
          </nav>
        )}
      </header>

      <main id="top">
        {/* 2. HERO SECTION (Branded Gradient or Cover Image) */}
        <section className="relative overflow-hidden border-b border-[#EAE5EF]">
          {coverUrl ? (
            <div className="relative min-h-[380px] sm:min-h-[460px] flex items-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={coverUrl}
                alt={`${data.business_name} cover`}
                className="absolute inset-0 h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-r from-[#18121F]/90 via-[#18121F]/70 to-[#18121F]/35" />
              <div className="relative mx-auto w-full max-w-6xl px-4 py-14 sm:px-6 sm:py-24 text-white">
                <div className="max-w-2xl space-y-5">
                  {data.address && (
                    <div className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 backdrop-blur px-3.5 py-1 text-xs font-medium text-white/95">
                      <MapPin className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate max-w-[260px] sm:max-w-md">{data.address}</span>
                    </div>
                  )}
                  <h1 className="!text-3xl sm:!text-4xl lg:!text-5xl font-extrabold tracking-tight leading-[1.12] !text-white">
                    {data.business_name}
                  </h1>
                  {data.tagline && (
                    <p className="text-base sm:text-lg !text-white/90 leading-relaxed max-w-xl">
                      {data.tagline}
                    </p>
                  )}
                  <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3 pt-2">
                    <a
                      href="#enquiry"
                      style={{ backgroundColor: "var(--brand-primary, #581C87)" }}
                      className="inline-flex h-12 items-center justify-center gap-2 rounded-xl px-6 text-sm font-semibold text-white shadow-lg transition hover:opacity-95"
                    >
                      <span>Enquire Now</span>
                      <ArrowRight className="h-4 w-4" />
                    </a>
                    {whatsappHref && (
                      <a
                        href={whatsappHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white shadow-md transition hover:bg-emerald-700"
                      >
                        <MessageCircle className="h-4 w-4" /> WhatsApp
                      </a>
                    )}
                    {data.contact_phone && (
                      <a
                        href={`tel:${data.contact_phone}`}
                        className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-white/30 bg-white/15 backdrop-blur px-5 text-sm font-semibold text-white transition hover:bg-white/25"
                      >
                        <Phone className="h-4 w-4" /> Call Now
                      </a>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div
              style={{
                background:
                  "linear-gradient(135deg, var(--brand-primary, #581C87) 0%, var(--brand-secondary, #7E22CE) 55%, var(--brand-primary-hover, #3B0764) 100%)",
              }}
              className="relative overflow-hidden text-white"
            >
              {/* Subtle decorative radial highlights */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-white/10 blur-3xl"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -left-20 bottom-0 h-60 w-60 rounded-full bg-fuchsia-400/15 blur-3xl"
              />

              <div className="relative mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-20">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                  {/* Left: Brand Headline & CTAs */}
                  <div className="lg:col-span-7 space-y-5">
                    {data.address && (
                      <div className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 backdrop-blur px-3.5 py-1 text-xs font-medium text-white/95">
                        <MapPin className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate max-w-[260px] sm:max-w-md">{data.address}</span>
                      </div>
                    )}

                    <h1 className="!text-3xl sm:!text-4xl lg:!text-5xl font-extrabold tracking-tight leading-[1.12] !text-white">
                      {data.business_name}
                    </h1>

                    {data.tagline && (
                      <p className="text-base sm:text-lg !text-white/90 leading-relaxed max-w-xl">
                        {data.tagline}
                      </p>
                    )}

                    <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3 pt-2">
                      <a
                        href="#enquiry"
                        style={{ color: "var(--brand-primary, #581C87)" }}
                        className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-white px-6 text-sm font-bold shadow-md transition hover:bg-[#FAF7FC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#581C87]"
                      >
                        <span>Enquire Now</span>
                        <ArrowRight className="h-4 w-4" />
                      </a>
                      {whatsappHref && (
                        <a
                          href={whatsappHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 text-sm font-semibold text-white shadow-md transition hover:bg-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#581C87]"
                        >
                          <MessageCircle className="h-4 w-4" /> WhatsApp
                        </a>
                      )}
                      {data.contact_phone && (
                        <a
                          href={`tel:${data.contact_phone}`}
                          className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-white/30 bg-white/10 backdrop-blur px-5 text-sm font-semibold text-white transition hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#581C87]"
                        >
                          <Phone className="h-4 w-4" /> {data.contact_phone}
                        </a>
                      )}
                    </div>
                  </div>

                  {/* Right: Brand Identity Summary Box */}
                  <div className="lg:col-span-5">
                    <div className="rounded-2xl border border-white/20 bg-white/10 backdrop-blur-md p-6 shadow-xl space-y-4">
                      <div className="flex items-center gap-3.5">
                        {data.logo_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={data.logo_url}
                            alt={`${data.business_name} logo`}
                            className="h-14 w-14 rounded-2xl border border-white/25 bg-white object-contain p-1 shrink-0"
                          />
                        ) : (
                          <div className="grid h-14 w-14 place-items-center rounded-2xl border border-white/25 bg-white/15 text-lg font-extrabold text-white shrink-0">
                            {getInitials(data.business_name)}
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-xs font-semibold uppercase tracking-wider !text-white/80">
                            Official Business Page
                          </p>
                          <p className="truncate text-base font-bold !text-white">
                            {data.business_name}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5 pt-1">
                        {hasServices && (
                          <div className="rounded-xl border border-white/15 bg-white/10 px-3.5 py-2.5">
                            <p className="text-xl font-bold !text-white">{services.length}+</p>
                            <p className="text-[11px] !text-white/85">Services &amp; Facilities</p>
                          </div>
                        )}
                        {data.contact_phone && (
                          <div className="rounded-xl border border-white/15 bg-white/10 px-3.5 py-2.5">
                            <p className="text-xs font-semibold !text-white/80">Direct Desk</p>
                            <p className="text-xs font-bold !text-white truncate mt-1">
                              {data.contact_phone}
                            </p>
                          </div>
                        )}
                      </div>

                      {hasMapLink && (
                        <a
                          href={mapHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center justify-between rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-xs font-semibold text-white hover:bg-white/20 transition"
                        >
                          <span className="inline-flex items-center gap-2">
                            <MapPin className="h-4 w-4" /> View Location on Google Maps
                          </span>
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* 3. ABOUT US */}
        {hasAbout && (
          <section id="about" className="scroll-mt-28 mx-auto max-w-6xl px-4 pt-12 pb-6 sm:px-6 sm:pt-16">
            <div className="overflow-hidden rounded-2xl border border-[#E6DDF0] bg-white shadow-[0_2px_12px_rgba(24,18,31,0.04)]">
              <div
                className="h-1.5 w-full"
                style={{
                  background:
                    "linear-gradient(90deg, var(--brand-primary, #581C87), var(--brand-secondary, #9333EA))",
                }}
              />
              <div className="p-6 sm:p-10 space-y-4">
                <div
                  style={{
                    backgroundColor: "var(--brand-soft, #FAF7FC)",
                    borderColor: "var(--brand-soft-border, #E5DAF1)",
                    color: "var(--brand-primary, #581C87)",
                  }}
                  className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[11px] font-bold uppercase tracking-wider"
                >
                  <Building2 className="h-3.5 w-3.5" /> About Us
                </div>
                <h2 className="!text-2xl sm:!text-3xl font-bold tracking-tight text-[#18121F]">
                  About {data.business_name}
                </h2>
                <p className="text-sm sm:text-base text-[#4A4254] leading-7 whitespace-pre-line break-words max-w-4xl">
                  {data.about}
                </p>
              </div>
            </div>
          </section>
        )}

        {/* 4. SERVICES & FACILITIES */}
        {hasServices && (
          <section id="services" className="scroll-mt-28 mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
            <div className="mb-7 space-y-2">
              <div
                style={{
                  borderColor: "var(--brand-soft-border, #E5DAF1)",
                  color: "var(--brand-primary, #581C87)",
                }}
                className="inline-flex items-center gap-2 rounded-full border bg-white px-3 py-1 text-[11px] font-bold uppercase tracking-wider shadow-2xs"
              >
                <Layers className="h-3.5 w-3.5" /> What We Offer
              </div>
              <h2 className="!text-2xl sm:!text-3xl font-bold tracking-tight text-[#18121F]">
                Services &amp; Facilities
              </h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {services.map((svc, idx) => {
                const accent = SERVICE_ACCENTS[idx % SERVICE_ACCENTS.length];
                const IconComp = accent.Icon;
                return (
                  <article
                    key={svc.id}
                    className="group relative overflow-hidden rounded-2xl border border-[#E6DDF0] bg-white p-6 shadow-[0_2px_10px_rgba(24,18,31,0.04)] motion-safe:transition motion-safe:duration-200 motion-safe:hover:-translate-y-0.5 hover:shadow-[0_8px_24px_rgba(88,28,135,0.09)] flex flex-col gap-3"
                  >
                    <div
                      className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${accent.bar} opacity-80`}
                    />
                    <div className="flex items-start justify-between gap-3">
                      <span
                        className={`grid h-11 w-11 place-items-center rounded-xl border ${accent.bg} ${accent.border} ${accent.text} shrink-0`}
                      >
                        <IconComp className="h-5 w-5" />
                      </span>
                      <span className="rounded-md bg-[#F7F5FA] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#716879]">
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                    </div>
                    <h3 className="text-base font-bold text-[#18121F] leading-snug">
                      {svc.name}
                    </h3>
                    {svc.description && (
                      <p className="text-sm text-[#5F5768] leading-relaxed whitespace-pre-line break-words">
                        {svc.description}
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {/* 5. PHOTO GALLERY */}
        {hasGallery && (
          <section id="gallery" className="scroll-mt-28 mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
            <div className="mb-7 space-y-2">
              <div
                style={{
                  borderColor: "var(--brand-soft-border, #E5DAF1)",
                  color: "var(--brand-primary, #581C87)",
                }}
                className="inline-flex items-center gap-2 rounded-full border bg-white px-3 py-1 text-[11px] font-bold uppercase tracking-wider shadow-2xs"
              >
                <Images className="h-3.5 w-3.5" /> Gallery
              </div>
              <h2 className="!text-2xl sm:!text-3xl font-bold tracking-tight text-[#18121F]">
                Photo Gallery
              </h2>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {gallery.map((item) => (
                <figure
                  key={item.id}
                  className="group overflow-hidden rounded-2xl border border-[#E6DDF0] bg-white shadow-2xs"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={buildPublicWebsiteMediaUrl(data.id, item.filename)}
                    alt={item.caption || `${data.business_name} gallery photo`}
                    loading="lazy"
                    className="h-44 sm:h-52 w-full object-cover motion-safe:transition motion-safe:duration-300 motion-safe:group-hover:scale-105"
                  />
                  {item.caption && (
                    <figcaption className="px-3 py-2 text-xs text-[#5F5768] truncate">
                      {item.caption}
                    </figcaption>
                  )}
                </figure>
              ))}
            </div>
          </section>
        )}

        {/* 6 & 7. CONTACT INFORMATION, LOCATION & SOCIAL LINKS */}
        {(hasContact || socialItems.length > 0) && (
          <section id="contact" className="scroll-mt-28 mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
            <div className="rounded-2xl border border-[#E6DDF0] bg-white p-6 sm:p-10 shadow-[0_2px_12px_rgba(24,18,31,0.04)] space-y-6">
              <div className="space-y-2">
                <div
                  style={{
                    backgroundColor: "var(--brand-soft, #FAF7FC)",
                    borderColor: "var(--brand-soft-border, #E5DAF1)",
                    color: "var(--brand-primary, #581C87)",
                  }}
                  className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[11px] font-bold uppercase tracking-wider"
                >
                  <MapPin className="h-3.5 w-3.5" /> Reach Us
                </div>
                <h2 className="!text-2xl sm:!text-3xl font-bold tracking-tight text-[#18121F]">
                  Contact &amp; Location
                </h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-stretch">
                {/* Left: Direct Contact Boxes */}
                <div className="flex flex-col gap-3">
                  {data.contact_phone && (
                    <a
                      href={`tel:${data.contact_phone}`}
                      style={{
                        backgroundColor: "var(--brand-soft, #FAF7FC)",
                        borderColor: "var(--brand-soft-border, #E5DAF1)",
                      }}
                      className="flex items-center gap-3.5 rounded-xl border px-4 py-3.5 transition hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent,#A855F7)]"
                    >
                      <span
                        style={{
                          color: "var(--brand-primary, #581C87)",
                          borderColor: "var(--brand-soft-border, #E5DAF1)",
                        }}
                        className="grid h-10 w-10 place-items-center rounded-xl bg-white shadow-2xs border shrink-0"
                      >
                        <Phone className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#716879]">
                          Phone
                        </span>
                        <span className="block text-sm font-bold text-[#18121F] truncate">
                          {data.contact_phone}
                        </span>
                      </div>
                    </a>
                  )}
                  {whatsappHref && (
                    <a
                      href={whatsappHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-3.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3.5 transition hover:bg-emerald-50"
                    >
                      <span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-600 text-white shadow-2xs shrink-0">
                        <MessageCircle className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <span className="block text-[11px] font-semibold uppercase tracking-wider text-emerald-800">
                          WhatsApp
                        </span>
                        <span className="block text-sm font-bold text-emerald-950 truncate">
                          {data.whatsapp_number}
                        </span>
                      </div>
                    </a>
                  )}
                  {data.contact_email && (
                    <a
                      href={`mailto:${data.contact_email}`}
                      className="flex items-center gap-3.5 rounded-xl border border-sky-200/80 bg-sky-50/50 px-4 py-3.5 transition hover:bg-sky-50"
                    >
                      <span className="grid h-10 w-10 place-items-center rounded-xl bg-white text-sky-700 shadow-2xs border border-sky-100 shrink-0">
                        <Mail className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#716879]">
                          Email
                        </span>
                        <span className="block text-sm font-bold text-[#18121F] break-all">
                          {data.contact_email}
                        </span>
                      </div>
                    </a>
                  )}
                </div>

                {/* Right: Location & Maps Box */}
                {(data.address || hasMapLink) && (
                  <div
                    style={{ borderColor: "var(--brand-soft-border, #E5DAF1)" }}
                    className="flex flex-col justify-between rounded-xl border bg-gradient-to-br from-[var(--brand-soft,#FAF7FC)] to-white p-5 sm:p-6 space-y-4"
                  >
                    <div className="space-y-3">
                      <div className="flex items-center gap-2.5">
                        <span
                          style={{ backgroundColor: "var(--brand-primary, #581C87)" }}
                          className="grid h-10 w-10 place-items-center rounded-xl text-white shadow-xs shrink-0"
                        >
                          <MapPin className="h-5 w-5" />
                        </span>
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#716879]">
                            Address &amp; Directions
                          </p>
                          <p className="text-sm font-bold text-[#18121F]">Visit Our Location</p>
                        </div>
                      </div>
                      {data.address && (
                        <p className="text-sm text-[#4A4254] whitespace-pre-line leading-relaxed">
                          {data.address}
                        </p>
                      )}
                    </div>

                    {hasMapLink && (
                      <a
                        href={mapHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ backgroundColor: "var(--brand-primary, #581C87)" }}
                        className="inline-flex h-11 w-full sm:w-auto items-center justify-center gap-2 rounded-xl px-5 text-xs font-semibold text-white shadow-xs transition hover:opacity-90"
                      >
                        <ExternalLink className="h-4 w-4" /> Open in Google Maps
                      </a>
                    )}
                  </div>
                )}
              </div>

              {socialItems.length > 0 && (
                <div className="border-t border-[#EAE5EF] pt-5">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#716879] mb-3">
                    Connect With Us
                  </p>
                  <nav aria-label="Social media links" className="flex flex-wrap gap-2.5">
                    {socialItems.map((item) => (
                      <a
                        key={item.label}
                        href={item.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`inline-flex h-10 items-center gap-2 rounded-xl border px-4 text-xs font-semibold shadow-2xs transition ${SOCIAL_STYLES[item.label]}`}
                      >
                        <SocialIcon platform={item.label} />
                        <span>{item.label}</span>
                      </a>
                    ))}
                  </nav>
                </div>
              )}
            </div>
          </section>
        )}

        {/* 8. CONTACT & ENQUIRY FORM */}
        <section id="enquiry" className="scroll-mt-28 mx-auto max-w-3xl px-4 py-12 sm:px-6 sm:py-16">
          <div className="overflow-hidden rounded-2xl border border-[#E6DDF0] bg-white shadow-[0_6px_28px_rgba(88,28,135,0.08)]">
            <div
              className="h-2 w-full"
              style={{
                background:
                  "linear-gradient(90deg, var(--brand-primary, #581C87), var(--brand-secondary, #9333EA))",
              }}
            />
            <div className="p-6 sm:p-10 space-y-6">
              <div className="space-y-2 text-center">
                <div
                  style={{
                    backgroundColor: "var(--brand-soft, #FAF7FC)",
                    borderColor: "var(--brand-soft-border, #E5DAF1)",
                    color: "var(--brand-primary, #581C87)",
                  }}
                  className="mx-auto grid h-12 w-12 place-items-center rounded-2xl border"
                >
                  <MessageSquareText className="h-5 w-5" />
                </div>
                <h2 className="!text-2xl sm:!text-3xl font-bold tracking-tight text-[#18121F]">
                  {data.config.enquiry_form?.heading?.trim() || "Send an Enquiry"}
                </h2>
                <p className="text-sm text-[#5F5768] max-w-md mx-auto">
                  {data.config.enquiry_form?.description?.trim() ||
                    `Share your details and our team at ${data.business_name} will get back to you.`}
                </p>
              </div>

              {enquiryOpen && (data.public_username || data.public_enquiry_slug) ? (
                <PublicEnquiryForm
                  username={data.public_username || undefined}
                  slug={data.public_enquiry_slug || data.public_username || undefined}
                  options={data.config.enquiry_form?.interested_in_options || []}
                  formConfig={data.config.enquiry_form}
                />
              ) : (
                <div className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] p-6 text-center space-y-1.5">
                  <p className="text-sm font-semibold text-[#18121F]">
                    Online Enquiries Currently Closed
                  </p>
                  <p className="text-xs text-[#5F5768]">
                    {data.contact_phone
                      ? `Please contact us directly at ${data.contact_phone}.`
                      : "Please check back later."}
                  </p>
                </div>
              )}
            </div>
          </div>
        </section>
      </main>

      {/* 9. FOOTER (Harmonized with Business Brand Sidebar Color) */}
      <footer
        style={{ backgroundColor: "var(--brand-sidebar, #241238)" }}
        className="border-t border-white/10 py-10 px-4 text-center text-xs text-white/80 space-y-4"
      >
        <div className="mx-auto max-w-6xl space-y-3">
          <div className="inline-flex items-center justify-center gap-2.5">
            {data.logo_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={data.logo_url}
                alt={`${data.business_name} logo`}
                className="h-8 w-8 rounded-lg bg-white object-contain p-0.5"
              />
            ) : (
              <span
                style={{ backgroundColor: "var(--brand-primary, #581C87)" }}
                className="grid h-8 w-8 place-items-center rounded-lg text-xs font-bold text-white"
              >
                {getInitials(data.business_name)}
              </span>
            )}
            <p className="text-sm font-bold !text-white">{data.business_name}</p>
          </div>
          {data.tagline && <p className="text-xs !text-white/75 max-w-md mx-auto">{data.tagline}</p>}
          {socialItems.length > 0 && (
            <div className="flex flex-wrap justify-center gap-4 pt-1">
              {socialItems.map((item) => (
                <a
                  key={`footer-${item.label}`}
                  href={item.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 font-medium text-white/80 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white rounded px-1.5 py-0.5 transition"
                >
                  <SocialIcon platform={item.label} />
                  <span>{item.label}</span>
                </a>
              ))}
            </div>
          )}
          <div className="border-t border-white/10 pt-4 text-[11px] text-white/65">
            © {new Date().getFullYear()} {data.business_name} · Powered by{" "}
            <span className="font-semibold text-white/90">MemSubs</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
