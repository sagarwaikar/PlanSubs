import { Suspense, cache } from "react";
import { connection } from "next/server";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Phone } from "lucide-react";
import { getPublicBusinessBySlug } from "@/lib/public-enquiry-server";
import { buildBrandThemeCssVars } from "@/lib/brand-themes";
import PublicEnquiryForm from "./public-enquiry-form";

export const instant = false;

const getCachedPublicBusiness = cache(async (slug: string) => {
  return getPublicBusinessBySlug(slug);
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ "business-slug": string }>;
}): Promise<Metadata> {
  const { "business-slug": slug } = await params;
  const business = await getCachedPublicBusiness(slug);
  if (
    !business ||
    !business.public_enquiry_enabled ||
    business.leads_management_enabled === false ||
    business.public_enquiry_feature_enabled === false ||
    !business.is_active
  ) {
    return { title: "Enquiry Form Unavailable" };
  }
  return {
    title: `${business.name} — Enquiry Form`,
    description: business.business_description || `Send an enquiry to ${business.name}.`,
  };
}

function getInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase() || "B";
}

async function PublicBusinessEnquiryContent({
  params,
}: {
  params: Promise<{ "business-slug": string }>;
}) {
  await connection();
  const { "business-slug": slug } = await params;
  const business = await getCachedPublicBusiness(slug);
  if (!business) notFound();

  const isOpen =
    business.public_enquiry_enabled &&
    business.leads_management_enabled !== false &&
    business.public_enquiry_feature_enabled !== false &&
    business.is_active;
  const themeVars = buildBrandThemeCssVars(business.brand_theme);

  return (
    <main
      style={themeVars}
      className="min-h-screen bg-[#FAFAFC] px-4 py-8 sm:py-12 flex flex-col items-center justify-center font-sans"
    >
      <div className="w-full max-w-lg rounded-2xl border border-[#EAE5EF] bg-white shadow-xs overflow-hidden">
        {/* Top Accent Bar */}
        <div
          className="h-1.5 w-full"
          style={{
            background:
              "linear-gradient(90deg, var(--brand-primary, #581C87), var(--brand-secondary, #9333EA))",
          }}
        />

        <div className="p-6 sm:p-8 space-y-6">
          {/* A. Business Information */}
          <header className="flex flex-col items-center text-center space-y-3">
            {business.logo_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={business.logo_url}
                alt={`${business.name} logo`}
                className="h-16 w-16 rounded-2xl border border-[#EAE5EF] bg-white object-cover"
              />
            ) : (
              <div
                aria-hidden="true"
                style={{
                  backgroundColor: "var(--brand-soft, #F3EFF7)",
                  borderColor: "var(--brand-soft-border, #E4D8F3)",
                  color: "var(--brand-primary, #581C87)",
                }}
                className="grid h-16 w-16 place-items-center rounded-2xl border text-xl font-bold"
              >
                {getInitials(business.name)}
              </div>
            )}

            <div className="space-y-1.5">
              <h1 className="!text-xl sm:!text-2xl font-bold tracking-tight text-[#18121F]">
                {business.name}
              </h1>
              {business.business_description && (
                <p className="text-sm text-[#716879] leading-relaxed max-w-md mx-auto whitespace-pre-line">
                  {business.business_description}
                </p>
              )}
            </div>

            {business.phone && (
              <a
                href={`tel:${business.phone}`}
                style={{ color: "var(--brand-primary, #581C87)" }}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#EAE5EF] bg-[#FAFAFC] px-3.5 py-1.5 text-xs font-semibold hover:bg-[var(--brand-soft,#F3EFF7)] transition"
              >
                <Phone className="w-3.5 h-3.5" />
                <span>{business.phone}</span>
              </a>
            )}
          </header>

          {(business.instagram_url || business.facebook_url || business.google_business_url) && (
            <nav aria-label="Business social links" className="flex flex-wrap justify-center gap-2.5">
              {business.instagram_url && (
                <a
                  href={business.instagram_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Instagram"
                  style={{ color: "var(--brand-primary, #581C87)" }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#EAE5EF] bg-white px-3.5 py-1.5 text-xs font-semibold shadow-2xs transition hover:border-[var(--brand-soft-border,#E5DAF1)] hover:bg-[var(--brand-soft,#F3EFF7)]"
                >
                  <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
                    <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                    <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
                  </svg>
                  <span>Instagram</span>
                </a>
              )}
              {business.facebook_url && (
                <a
                  href={business.facebook_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Facebook"
                  style={{ color: "var(--brand-primary, #581C87)" }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#EAE5EF] bg-white px-3.5 py-1.5 text-xs font-semibold shadow-2xs transition hover:border-[var(--brand-soft-border,#E5DAF1)] hover:bg-[var(--brand-soft,#F3EFF7)]"
                >
                  <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M14 13.5h2.5l1-4H14v-2c0-1.03 0-2 2-2h1.5V2.14c-.326-.043-1.557-.14-2.857-.14C11.928 2 10 3.657 10 6.7v2.8H7v4h3V22h4v-8.5z" />
                  </svg>
                  <span>Facebook</span>
                </a>
              )}
              {business.google_business_url && (
                <a
                  href={business.google_business_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Google Business Profile"
                  style={{ color: "var(--brand-primary, #581C87)" }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#EAE5EF] bg-white px-3.5 py-1.5 text-xs font-semibold shadow-2xs transition hover:border-[var(--brand-soft-border,#E5DAF1)] hover:bg-[var(--brand-soft,#F3EFF7)]"
                >
                  <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
                    <circle cx="12" cy="10" r="3" />
                  </svg>
                  <span>Google Profile</span>
                </a>
              )}
            </nav>
          )}

          <div className="border-t border-[#EAE5EF]" />

          {/* B. Enquiry Form (or Closed Notice) */}
          {!isOpen ? (
            <div className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] p-6 text-center space-y-1.5">
              <h2 className="text-base font-semibold text-[#18121F]">
                Enquiry Form Currently Closed
              </h2>
              <p className="text-sm text-[#716879]">
                This business is not accepting online enquiries right now.
                {business.phone ? " Please call the contact number above." : ""}
              </p>
            </div>
          ) : (
            <PublicEnquiryForm
              slug={business.slug}
              options={business.public_enquiry_options}
            />
          )}
        </div>
      </div>

      {/* Minimal Footer */}
      <footer className="mt-6 text-center text-xs text-[#716879]">
        Powered by <span className="font-semibold text-[#581C87]">MemSubs</span>
      </footer>
    </main>
  );
}

function PublicEnquirySkeleton() {
  return (
    <main className="min-h-screen bg-[#FAFAFC] px-4 py-8 sm:py-12 flex flex-col items-center justify-center font-sans">
      <div className="w-full max-w-lg rounded-2xl border border-[#EAE5EF] bg-white p-8 shadow-xs space-y-5">
        <div className="h-16 w-16 rounded-2xl bg-[#F3EFF7] mx-auto animate-pulse" />
        <div className="h-6 w-48 bg-[#F3EFF7] rounded mx-auto animate-pulse" />
        <div className="h-48 w-full bg-[#FAFAFC] rounded-xl border border-[#EAE5EF] animate-pulse" />
      </div>
    </main>
  );
}

export default function PublicBusinessEnquiryPage(props: {
  params: Promise<{ "business-slug": string }>;
}) {
  return (
    <Suspense fallback={<PublicEnquirySkeleton />}>
      <PublicBusinessEnquiryContent params={props.params} />
    </Suspense>
  );
}
