import type { Metadata } from "next";
import Link from "next/link";
import { FileText, ArrowLeft } from "lucide-react";

export const metadata: Metadata = {
  title: "Terms of Service (Draft) | MemSubs",
  description: "Draft Terms of Service for MemSubs membership management SaaS.",
};

export default function TermsOfServicePage() {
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
              <FileText className="h-5 w-5" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-[#18121F]">
              Terms of Service (Draft)
            </h1>
            <p className="text-xs text-[#5F5768]">
              Last updated: December 2026 · Contact:{" "}
              <a href="mailto:info@plansubs.com" className="font-semibold text-[#581C87] hover:underline">
                info@plansubs.com
              </a>
            </p>
          </header>

          <section className="space-y-2 text-sm leading-relaxed text-[#4B4255]">
            <h2 className="text-base font-bold text-[#18121F]">1. Use of the Service</h2>
            <p>
              By accessing or using MemSubs, you agree to use the platform only for lawful
              membership, billing, renewal, lead, and attendance administration for your authorized
              business workspace.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-[#4B4255]">
            <h2 className="text-base font-bold text-[#18121F]">2. Business Accounts &amp; Subscriptions</h2>
            <p>
              Platform access is governed by your active SaaS subscription plan and member capacity
              limits. Platform subscription payments are billed separately from payments collected
              directly by your business from its own members (e.g., via Cash or Direct UPI).
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-[#4B4255]">
            <h2 className="text-base font-bold text-[#18121F]">3. Customer &amp; Member Data Responsibility</h2>
            <p>
              Each business administrator is responsible for obtaining appropriate consent from its
              members and enquiry visitors, maintaining accurate payment records, and keeping login
              credentials confidential.
            </p>
          </section>

          <section className="space-y-2 text-sm leading-relaxed text-[#4B4255]">
            <h2 className="text-base font-bold text-[#18121F]">4. Availability &amp; Support</h2>
            <p>
              We aim to provide reliable service and timely support. For questions, billing
              inquiries, or account assistance, contact us at{" "}
              <a href="mailto:info@plansubs.com" className="font-semibold text-[#581C87] hover:underline">
                info@plansubs.com
              </a>
              .
            </p>
          </section>

          <footer className="border-t border-[#EAE5EF] pt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[#5F5768]">
            <span>MemSubs · PlanSubs</span>
            <div className="flex items-center gap-4">
              <Link href="/privacy" className="font-semibold text-[#581C87] hover:underline">
                Privacy Policy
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
