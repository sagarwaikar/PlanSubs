import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Server, AlertCircle, RefreshCw } from "lucide-react";
import type { ApiHealthResponse } from "@shared/types";
import { apiRequest } from "@/services/api-client";

export function FoundationStatusPage() {
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["system-health"],
    queryFn: () => apiRequest<ApiHealthResponse>("/api/health"),
  });

  return (
    <main className="min-h-screen bg-[#FAFAFC] flex items-center justify-center p-6">
      <div className="w-full max-w-lg rounded-2xl border border-[#EAE5EF] bg-white p-8 shadow-sm space-y-6">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-xl bg-[#581C87] text-white flex items-center justify-center">
            <Server className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[#18121F]">
              MemSubs — React + Vite + Express Foundation
            </h1>
            <p className="text-xs text-[#716879]">
              Phase 3 Stack Verification Console
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] p-4 space-y-2">
          {isLoading ? (
            <p className="text-sm text-[#716879]">Connecting to Express backend...</p>
          ) : isError ? (
            <div className="flex items-start gap-2.5 text-rose-700 text-sm">
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
              <span>
                Backend unreachable: {error instanceof Error ? error.message : "Unknown error"}
              </span>
            </div>
          ) : data ? (
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-emerald-700 font-semibold text-sm">
                <CheckCircle2 className="h-4 w-4" />
                Express API Connected ({data.service} v{data.version})
              </div>
              <dl className="grid grid-cols-2 gap-2 text-xs text-[#716879] pt-1">
                <div>
                  <dt className="font-medium text-[#18121F]">Storage Mode</dt>
                  <dd className="font-mono">{data.storageMode}</dd>
                </div>
                <div>
                  <dt className="font-medium text-[#18121F]">Timezone</dt>
                  <dd className="font-mono">{data.timezone}</dd>
                </div>
              </dl>
            </div>
          ) : null}
        </div>

        <div className="flex items-center justify-between pt-2">
          <span className="text-xs text-[#716879]">
            Next: Phase 4 (MySQL + Prisma) &amp; Phase 5 (Auth)
          </span>
          <button
            type="button"
            onClick={() => void refetch()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#581C87] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#3B0764] transition cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Re-check Health
          </button>
        </div>
      </div>
    </main>
  );
}
