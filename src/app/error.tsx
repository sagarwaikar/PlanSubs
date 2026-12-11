"use client";

import React, { useEffect } from "react";
import Link from "next/link";

export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Route error boundary triggered:", error.digest || "unknown");
  }, [error]);

  return (
    <main className="min-h-[60vh] flex items-center justify-center p-6">
      <section className="w-full max-w-md rounded-2xl border border-[#EAE5EF] bg-white p-7 text-center shadow-sm space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 font-bold border border-rose-200">
          !
        </div>
        <h1 className="text-lg font-bold text-[#18121F]">Unable to display this page</h1>
        <p className="text-sm text-[#716879]">
          An unexpected error occurred while rendering this view. Please retry or return to the dashboard.
        </p>
        {error.digest && (
          <p className="text-xs font-mono text-[#716879] bg-[#FAFAFC] border border-[#EAE5EF] rounded-lg px-3 py-1.5">
            Error ID: {error.digest}
          </p>
        )}
        <div className="flex items-center justify-center gap-3 pt-1">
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
        </div>
      </section>
    </main>
  );
}
