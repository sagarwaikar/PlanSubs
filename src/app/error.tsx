"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { reportClientError } from "@/lib/error-logger";

export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    reportClientError("root", error);
  }, [error]);

  return (
    <main className="min-h-[70vh] bg-[#FAFAFC] flex items-center justify-center p-6">
      <section className="w-full max-w-md rounded-2xl border border-[#E6DDF0] bg-white p-7 text-center shadow-[var(--memsubs-shadow-card)] space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 font-bold border border-rose-200">
          !
        </div>
        <h1 className="text-lg font-bold text-[#18121F]">Unable to display this page</h1>
        <p className="text-sm text-[#5F5768]">
          An unexpected error occurred while loading this page. Please retry, or reach out to{" "}
          <a href="mailto:info@plansubs.com" className="font-semibold text-[#581C87] hover:underline">
            info@plansubs.com
          </a>{" "}
          if the issue continues.
        </p>
        {error.digest && (
          <p className="text-xs font-mono text-[#5F5768] bg-[#FAFAFC] border border-[#EAE5EF] rounded-lg px-3 py-1.5">
            Error ID: {error.digest}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
          <button
            type="button"
            onClick={reset}
            className="h-10 rounded-xl bg-[#581C87] px-5 text-sm font-semibold text-white hover:bg-[#3B0764] transition cursor-pointer"
          >
            Reload View
          </button>
          <Link
            href="/"
            className="inline-flex h-10 items-center rounded-xl border border-[#EAE5EF] bg-white px-5 text-sm font-semibold text-[#18121F] hover:bg-[#FAF7FC] transition"
          >
            Home
          </Link>
          <Link
            href="/contact"
            className="inline-flex h-10 items-center rounded-xl border border-[#EAE5EF] bg-white px-5 text-sm font-semibold text-[#581C87] hover:bg-[#FAF7FC] transition"
          >
            Contact Support
          </Link>
        </div>
      </section>
    </main>
  );
}
