import type { Metadata } from "next";
import Link from "next/link";
import { ShieldCheck, ArrowLeft } from "lucide-react";

export const metadata: Metadata = {
  title: "Privacy Policy (Draft) | MemSubs",
  description: "Draft Privacy Policy for MemSubs multi-tenant membership management software.",
};

export default function PrivacyPolicyPage() {
  return (
    <main className="min-h-screen bg-[#FAFAFC] py-10 px-4 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex items-center justify-between gap-4">
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#581C87] hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to MemSubs
          </Link>
          <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-[11px] font-semibold text-amber-800">
            Draft — Review Before Legal Publication
          </span>
        </div>

        <article className="rounded-2xl border border-[#E6DDF0] bg-white p-6 sm:p-8 shadow-[var(--memsubs-shadow-card)] space-y-6">
          <header className="space-y-2 border-b border-[#EAE5EF] pb-5">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#EDE4F8] text-[#581C87]">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-[#18121F]">
              Privacy Policy (Draft)
            </h1>
            <p className="text-xs text-[#5F5768]">
              Last updated: December 2026 · Contact:{" "}
              <a href="mailto:info@plansubs.com" className="font-semibold text-[#581C87] hover:underline">
                info@plansubs.com
              </a>
            </p>
          </header>

          <section className="space-y-2 text-sm leading-relaxed text-[#4B4255]">
            <h2 className="text-base font-bold text-[#18121F]">1. Who We Are</h2>
            <p>
              MemSubs (&ldquo;we&rdquo;, &ldquo;our&rdquo;, &ldquo;us&rdquo;) provides multi-tenant membership,
              renewal, attendance, and enquiry management software for gyms, coaching classes,
              libraries, studios, and academies.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-[#4B4255]">
            <h2 className="text-base font-bold text-[#18121F]">2. Information Collected</h2>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>
                <strong>Business Account Information:</strong> Business name, owner name, contact
                email, phone number, address, branding assets, and platform subscription history.
              </li>
              <li>
                <strong>Member &amp; Lead Records (Tenant Data):</strong> Names, phone numbers,
                optional emails, membership dates, payment receipts, attendance logs, and public
                enquiry form submissions entered by or for each business.
              </li>
              <li>
                <strong>Location Data (Optional QR Attendance):</strong> Used solely at check-in
                time to verify that a member is within the business&apos;s configured check-in
                radius when QR attendance is enabled.
              </li>
              <li>
                <strong>Security &amp; Session Cookies:</strong> Strictly necessary{" "}
                <code>HttpOnly</code> authentication cookies to keep accounts signed in securely.
              </li>
            </ul>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-[#4B4255]">
            <h2 className="text-base font-bold text-[#18121F]">3. Multi-Tenant Isolation &amp; Security</h2>
            <p>
              Each business&apos;s members, payments, leads, and attendance records are logically
              isolated by business tenant ID. Passwords are stored using salted one-way cryptographic
              hashing, and platform SaaS billing is kept strictly separate from member payments.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-[#4B4255]">
            <h2 className="text-base font-bold text-[#18121F]">4. Data Retention &amp; Erasure Rights</h2>
            <p>
              Businesses may archive inactive member records and request permanent deletion of
              personal data in accordance with applicable privacy regulations (including DPDP
              requirements). To submit a privacy or erasure request, email{" "}
              <a href="mailto:info@plansubs.com" className="font-semibold text-[#581C87] hover:underline">
                info@plansubs.com
              </a>
              .
            </p>
          </section>

          <footer className="border-t border-[#EAE5EF] pt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[#5F5768]">
            <span>MemSubs · PlanSubs</span>
            <div className="flex items-center gap-4">
              <Link href="/terms" className="font-semibold text-[#581C87] hover:underline">
                Terms of Service
              </Link>
              <Link href="/contact" className="font-semibold text-[#581C87] hover:underline">
                Contact Us
              </Link>
            </div>
          </footer>
        </article>
      </div>
    </main>
  );
}
