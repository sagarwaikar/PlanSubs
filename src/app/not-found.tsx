import Link from "next/link";

export default function NotFound() {
  return (
    <main className="min-h-screen bg-[#FAFAFC] flex items-center justify-center p-6">
      <section className="w-full max-w-md rounded-2xl border border-[#E6DDF0] bg-white p-8 text-center shadow-[var(--memsubs-shadow-card)] space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EDE4F8] text-[#581C87] font-bold text-lg ring-1 ring-[#DECFF2]">
          404
        </div>
        <h1 className="text-xl font-bold text-[#18121F]">Page Not Found</h1>
        <p className="text-sm text-[#5F5768]">
          The MemSubs page you requested does not exist or is no longer available.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Link
            href="/login"
            className="inline-flex h-10 items-center justify-center rounded-xl bg-[#581C87] px-5 text-sm font-semibold text-white hover:bg-[#3B0764] transition"
          >
            Go to Sign In
          </Link>
          <Link
            href="/contact"
            className="inline-flex h-10 items-center justify-center rounded-xl border border-[#EAE5EF] bg-white px-5 text-sm font-semibold text-[#18121F] hover:bg-[#FAF7FC] transition"
          >
            Contact Support
          </Link>
        </div>
        <p className="text-xs text-[#5F5768] pt-1">
          Need help? Email{" "}
          <a href="mailto:info@plansubs.com" className="font-semibold text-[#581C87] hover:underline">
            info@plansubs.com
          </a>
        </p>
      </section>
    </main>
  );
}
