import Link from "next/link";

export default function NotFound() {
  return (
    <main className="min-h-screen bg-[#FAFAFC] flex items-center justify-center p-6">
      <section className="w-full max-w-md rounded-2xl border border-[#EAE5EF] bg-white p-8 text-center shadow-sm space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F3EFF7] text-[#581C87] font-bold text-lg">
          404
        </div>
        <h1 className="text-xl font-bold text-[#18121F]">Page Not Found</h1>
        <p className="text-sm text-[#716879]">
          The WAIKORA page you requested does not exist or is no longer available.
        </p>
        <div className="pt-2">
          <Link
            href="/login"
            className="inline-flex h-10 items-center justify-center rounded-xl bg-[#581C87] px-5 text-sm font-semibold text-white hover:bg-[#3B0764] transition"
          >
            Go to Sign In
          </Link>
        </div>
      </section>
    </main>
  );
}
