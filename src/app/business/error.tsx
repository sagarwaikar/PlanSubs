"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { reportClientError } from "@/lib/error-logger";

export default function BusinessError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    reportClientError("business", error);
  }, [error]);

  return (
    <div className="min-h-[55vh] flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl border border-[#E6DDF0] bg-white p-7 text-center shadow-[var(--memsubs-shadow-card)] space-y-4">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-rose-50 text-rose-600 font-bold border border-rose-200">
          !
        </div>
        <h2 className="text-base font-bold text-[#18121F]">Business Workspace Error</h2>
        <p className="text-xs text-[#5F5768]">
          This section failed to load properly. Click retry to recover without losing saved data.
        </p>
        {error.digest && (
          <p className="text-[11px] font-mono text-[#5F5768] bg-[#FAFAFC] border border-[#EAE5EF] rounded-lg px-2.5 py-1">
            Error ID: {error.digest}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={reset}
            className="h-9 rounded-lg bg-[#581C87] px-4 text-xs font-semibold text-white hover:bg-[#3B0764] transition cursor-pointer"
          >
            Retry Section
          </button>
          <Link
            href="/contact"
            className="inline-flex h-9 items-center rounded-lg border border-[#EAE5EF] bg-white px-4 text-xs font-semibold text-[#581C87] hover:bg-[#FAF7FC] transition"
          >
            Contact Support
          </Link>
        </div>
      </div>
    </div>
  );
}
