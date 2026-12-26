"use client";

import React from "react";
import Link from "next/link";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#FAFAFC] text-[#18121F] flex items-center justify-center p-6 font-sans antialiased">
        <main className="w-full max-w-md rounded-2xl border border-[#EAE5EF] bg-white p-8 text-center shadow-sm space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 font-bold text-lg border border-rose-200">
            !
          </div>
          <h1 className="text-xl font-bold tracking-tight">Something went wrong</h1>
          <p className="text-sm text-[#716879]">
            MemSubs encountered an unexpected application error. Your data has not been modified.
          </p>
          {error.digest && (
            <p className="text-xs font-mono text-[#716879] bg-[#FAFAFC] border border-[#EAE5EF] rounded-lg px-3 py-1.5">
              Reference ID: {error.digest}
            </p>
          )}
          <div className="flex items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={reset}
              className="h-10 rounded-xl bg-[#581C87] px-5 text-sm font-semibold text-white hover:bg-[#3B0764] transition cursor-pointer"
            >
              Try Again
            </button>
            <Link
              href="/login"
              className="inline-flex h-10 items-center rounded-xl border border-[#EAE5EF] bg-white px-5 text-sm font-semibold text-[#18121F] hover:bg-[#FAF7FC] transition"
            >
              Return to Sign In
            </Link>
          </div>
        </main>
      </body>
    </html>
  );
}
