"use client";

import React from "react";

export default function BusinessError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="min-h-[55vh] flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl border border-[#EAE5EF] bg-white p-7 text-center shadow-sm space-y-4">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-rose-50 text-rose-600 font-bold border border-rose-200">
          !
        </div>
        <h2 className="text-base font-bold text-[#18121F]">Business Workspace Error</h2>
        <p className="text-xs text-[#716879]">
          This section failed to load properly. Click retry to recover without losing saved data.
        </p>
        {error.digest && (
          <p className="text-[11px] font-mono text-[#716879] bg-[#FAFAFC] border border-[#EAE5EF] rounded-lg px-2.5 py-1">
            Error ID: {error.digest}
          </p>
        )}
        <button
          type="button"
          onClick={reset}
          className="h-9 rounded-lg bg-[#581C87] px-4 text-xs font-semibold text-white hover:bg-[#3B0764] transition cursor-pointer"
        >
          Retry Section
        </button>
      </div>
    </div>
  );
}
