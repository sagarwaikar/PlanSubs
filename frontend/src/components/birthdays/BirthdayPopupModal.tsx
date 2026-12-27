import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Cake, CheckCircle2, MessageSquare, X } from "lucide-react";
import { toast } from "sonner";
import type { TodayBirthdaysResponse } from "@shared/types/birthdays-public";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/api-client";

export function BirthdayPopupModal() {
  const { business } = useAuth();
  const queryClient = useQueryClient();
  const featureEnabled = business?.features.birthdayRemindersEnabled === true;

  const { data } = useQuery({
    queryKey: ["business-birthdays-today"],
    queryFn: () => apiRequest<TodayBirthdaysResponse>("/api/business/birthdays/today"),
    enabled: featureEnabled,
  });

  const actionMutation = useMutation({
    mutationFn: (payload: { memberId?: string; action: "sent" | "dismissed"; dismissAll?: boolean }) =>
      apiRequest("/api/business/birthdays/action", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: (_res, vars) => {
      if (vars.action === "sent") {
        toast.success("Birthday wish marked as sent");
      }
      void queryClient.invalidateQueries({ queryKey: ["business-birthdays-today"] });
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

  if (!featureEnabled || !data?.showPopup || data.members.length === 0) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl overflow-hidden">
        <div className="bg-[#581C87] px-6 py-4 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Cake className="h-5 w-5 text-amber-300" />
            <div>
              <h2 className="text-base font-bold">
                Today&apos;s Birthdays ({data.members.length})
              </h2>
              <p className="text-[11px] text-white/80">
                {data.todayDate} · Send warm wishes to celebrating members
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Dismiss birthday popup"
            onClick={() => actionMutation.mutate({ action: "dismissed", dismissAll: true })}
            className="rounded-lg p-1 text-white/80 hover:bg-white/15 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 max-h-[60vh] overflow-y-auto">
          {data.members.map((m) => (
            <div
              key={m.memberId}
              className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-10 w-10 shrink-0 rounded-full bg-[#581C87] text-white font-bold text-xs flex items-center justify-center">
                  {m.fullName
                    .split(" ")
                    .map((w) => w[0])
                    .join("")
                    .slice(0, 2)
                    .toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#18121F] truncate">{m.fullName}</div>
                  <div className="text-xs text-[#716879]">
                    {m.phone} · {m.memberCode}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={m.whatsappUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                >
                  <MessageSquare className="h-3.5 w-3.5" /> WhatsApp
                </a>
                {m.status === "sent" ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                    <CheckCircle2 className="h-4 w-4" /> Sent
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      actionMutation.mutate({ memberId: m.memberId, action: "sent" })
                    }
                    className="inline-flex h-8 items-center rounded-lg bg-[#581C87] px-3 text-xs font-semibold text-white hover:bg-[#3B0764] cursor-pointer"
                  >
                    Mark as Sent
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="border-t border-[#EAE5EF] px-5 py-3 flex items-center justify-end gap-2 bg-white">
          <button
            type="button"
            onClick={() => actionMutation.mutate({ action: "dismissed", dismissAll: true })}
            className="h-9 rounded-xl border border-[#EAE5EF] px-4 text-xs font-semibold text-[#716879] hover:text-[#18121F] cursor-pointer"
          >
            Dismiss for Today
          </button>
        </div>
      </div>
    </div>
  );
}
