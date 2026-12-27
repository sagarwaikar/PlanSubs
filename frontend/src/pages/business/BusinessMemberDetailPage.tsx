import { useParams, Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Cake, Phone, Mail, Calendar } from "lucide-react";
import type { BusinessMemberRecord } from "@shared/types/business";
import { apiRequest } from "@/services/api-client";

export function BusinessMemberDetailPage() {
  const { id } = useParams<{ id: string }>();

  const { data, isLoading } = useQuery({
    queryKey: ["business-member", id],
    queryFn: () => apiRequest<{ member: BusinessMemberRecord }>(`/api/business/members/${id}`),
    enabled: Boolean(id),
  });

  if (isLoading || !data?.member) {
    return <div className="p-6 text-sm text-[#716879]">Loading member profile...</div>;
  }

  const m = data.member;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Link
          to="/business/members"
          className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#EAE5EF] bg-white text-[#18121F]"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="text-xl font-bold text-[#18121F]">{m.fullName}</h1>
          <p className="text-xs text-[#716879]">
            {m.memberCode} · Joined {m.joinDate}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-[#EAE5EF] bg-white p-5 space-y-2 text-sm">
          <div className="text-xs font-bold uppercase text-[#716879]">Contact &amp; Profile</div>
          <div className="flex items-center gap-2 text-[#18121F]">
            <Phone className="h-4 w-4 text-[#581C87]" /> {m.phone}
          </div>
          {m.email && (
            <div className="flex items-center gap-2 text-[#716879]">
              <Mail className="h-4 w-4 text-[#581C87]" /> {m.email}
            </div>
          )}
          <div className="flex items-center gap-2 text-[#716879]">
            <Cake className="h-4 w-4 text-[#581C87]" /> DOB: {m.dateOfBirth || "Not recorded"}
          </div>
        </div>

        <div className="rounded-2xl border border-[#EAE5EF] bg-white p-5 space-y-2 text-sm">
          <div className="text-xs font-bold uppercase text-[#716879]">Current Membership</div>
          <div className="text-base font-bold text-[#18121F]">{m.planName || "No active plan"}</div>
          <div className="flex items-center gap-2 text-xs text-[#716879]">
            <Calendar className="h-3.5 w-3.5" /> {m.startDate || "—"} → {m.endDate || "—"}
          </div>
        </div>

        <div className="rounded-2xl border border-[#EAE5EF] bg-white p-5 space-y-1 text-sm">
          <div className="text-xs font-bold uppercase text-[#716879]">Financial Summary</div>
          <div className="text-xs text-[#716879]">Total Fee: ₹{m.finalAmount.toLocaleString("en-IN")}</div>
          <div className="text-xs text-emerald-700 font-semibold">
            Paid: ₹{m.paidAmount.toLocaleString("en-IN")}
          </div>
          <div className="text-base font-bold text-rose-700">
            Balance: ₹{m.balanceAmount.toLocaleString("en-IN")}
          </div>
        </div>
      </div>
    </div>
  );
}
