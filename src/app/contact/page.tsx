import type { Metadata } from "next";
import Link from "next/link";
import { Mail, ArrowLeft, Clock, ShieldCheck } from "lucide-react";

export const metadata: Metadata = {
  title: "Contact & Support | MemSubs",
  description: "Contact MemSubs support at info@plansubs.com for onboarding, billing, or technical help.",
};

export default function ContactPage() {
  return (
    <main className="min-h-screen bg-[#FAFAFC] py-10 px-4 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-2xl space-y-6">
        <Link
          href="/login"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#581C87] hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to MemSubs
        </Link>

        <section className="rounded-2xl border border-[#E6DDF0] bg-white p-6 sm:p-8 shadow-[var(--memsubs-shadow-card)] space-y-6">
          <header className="space-y-2 border-b border-[#EAE5EF] pb-5">
            <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#EDE4F8] text-[#581C87] ring-1 ring-[#DECFF2]">
              <Mail className="h-5 w-5" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-[#18121F]">
              Contact &amp; Support
            </h1>
            <p className="text-sm text-[#5F5768]">
              Have a question about MemSubs onboarding, plans, billing, or technical support? Reach
              our team directly by email.
            </p>
          </header>

          <div className="rounded-xl border border-[#E5DAF1] bg-[#FAF7FC] p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#5F5768]">
                Official Support Email
              </p>
              <a
                href="mailto:info@plansubs.com"
                className="text-lg font-bold text-[#581C87] hover:underline break-all"
              >
                info@plansubs.com
              </a>
            </div>
            <a
              href="mailto:info@plansubs.com?subject=MemSubs%20Support%20Request"
              className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#581C87] px-5 text-sm font-semibold text-white hover:bg-[#3B0764] transition"
            >
              <Mail className="h-4 w-4" /> Send Email
            </a>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="rounded-xl border border-[#EAE5EF] bg-white p-4 space-y-1.5">
              <div className="flex items-center gap-2 font-semibold text-[#18121F]">
                <Clock className="h-4 w-4 text-[#581C87]" />
                <span>Support Scope</span>
              </div>
              <p className="text-[#5F5768] leading-relaxed">
                Workspace onboarding, SaaS plan upgrades, password recovery assistance, and bug
                reports (include any Error ID shown on screen).
              </p>
            </div>
            <div className="rounded-xl border border-[#EAE5EF] bg-white p-4 space-y-1.5">
              <div className="flex items-center gap-2 font-semibold text-[#18121F]">
                <ShieldCheck className="h-4 w-4 text-[#581C87]" />
                <span>Privacy &amp; Data Requests</span>
              </div>
              <p className="text-[#5F5768] leading-relaxed">
                For account closure or member data erasure requests, email{" "}
                <a href="mailto:info@plansubs.com" className="font-semibold text-[#581C87] hover:underline">
                  info@plansubs.com
                </a>{" "}
                from your registered business email.
              </p>
            </div>
          </div>

          <footer className="border-t border-[#EAE5EF] pt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[#5F5768]">
            <span>MemSubs · PlanSubs</span>
            <div className="flex items-center gap-4">
              <Link href="/privacy" className="font-semibold text-[#581C87] hover:underline">
                Privacy Policy
              </Link>
              <Link href="/terms" className="font-semibold text-[#581C87] hover:underline">
                Terms of Service
              </Link>
            </div>
          </footer>
        </section>
      </div>
    </main>
  );
}
