import React, { Suspense } from "react";
import { connection } from "next/server";
import { getPublicAttendanceBusinessByToken } from "@/lib/attendance-server";
import { buildBrandThemeCssVars } from "@/lib/brand-themes";
import { QrCheckInForm } from "./qr-checkin-form";
import { BusinessBrandMark } from "@/components/layout/business-brand-mark";
import { AlertTriangle, QrCode } from "lucide-react";

export const instant = false;

async function QrCheckInContent({
  params,
}: {
  params: PageProps<"/a/[qr-token]">["params"];
}) {
  await connection();
  const resolvedParams = await params;
  const qrToken = resolvedParams["qr-token"] || "";
  const lookup = await getPublicAttendanceBusinessByToken(qrToken);
  const themeVars = buildBrandThemeCssVars(lookup.business?.brand_theme);

  return (
    <div
      style={themeVars}
      className="min-h-screen bg-[#FAFAFC] flex flex-col items-center justify-center px-4 py-8 font-sans"
    >
      <div className="w-full max-w-md space-y-5">
        <div className="rounded-2xl border border-[#E6DDF0] bg-white shadow-[var(--memsubs-shadow-card)] overflow-hidden">
          <div
            className="h-1.5 w-full"
            style={{
              background:
                "linear-gradient(90deg, var(--brand-primary, #581C87), var(--brand-secondary, #9333EA), var(--brand-accent, #A855F7))",
            }}
          />
          <div className="p-6 sm:p-7 space-y-6">
            {lookup.business ? (
              <div className="flex flex-col items-center text-center space-y-2.5">
                <BusinessBrandMark
                  name={lookup.business.name}
                  logoUrl={lookup.business.logo_url}
                  size="lg"
                />
                <div>
                  <h1 className="text-xl font-bold tracking-tight text-[#18121F]">
                    {lookup.business.name}
                  </h1>
                  <p className="text-xs text-[#5F5768] mt-0.5 inline-flex items-center gap-1">
                    <QrCode
                      className="w-3.5 h-3.5"
                      style={{ color: "var(--brand-primary, #581C87)" }}
                    />{" "}
                    Member QR Attendance Check-In
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center text-center space-y-2">
                <div className="h-12 w-12 rounded-xl bg-[#F3EFF7] text-[#581C87] flex items-center justify-center">
                  <AlertTriangle className="w-6 h-6" />
                </div>
                <h1 className="text-lg font-bold text-[#18121F]">QR Check-In Unavailable</h1>
              </div>
            )}

            {lookup.isOpen && lookup.business ? (
              <QrCheckInForm
                qrToken={qrToken}
                businessName={lookup.business.name}
                timezone={lookup.business.timezone}
              />
            ) : (
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-center space-y-1.5">
                <p className="text-xs font-semibold text-amber-900">
                  {lookup.reason === "disabled"
                    ? "QR attendance is currently disabled for this business."
                    : lookup.reason === "suspended"
                      ? "Check-in is temporarily unavailable for this business."
                      : "This QR check-in link is invalid or has been replaced."}
                </p>
                <p className="text-[11px] text-amber-800">
                  Please ask the front desk staff to record your attendance manually or provide the latest QR code.
                </p>
              </div>
            )}
          </div>
        </div>

        <footer className="text-center text-[11px] text-[#5F5768]">
          Powered by <span className="font-semibold text-[#581C87]">MemSubs</span>
        </footer>
      </div>
    </div>
  );
}

function QrCheckInSkeleton() {
  return (
    <div className="min-h-screen bg-[#FAFAFC] flex flex-col items-center justify-center px-4 py-8 font-sans">
      <div className="w-full max-w-md rounded-2xl border border-[#EAE5EF] bg-white p-7 shadow-sm space-y-4">
        <div className="h-12 w-12 rounded-xl bg-[#F3EFF7] mx-auto animate-pulse" />
        <div className="h-5 w-48 bg-[#F3EFF7] rounded mx-auto animate-pulse" />
        <div className="h-28 w-full bg-[#FAFAFC] rounded-xl border border-[#EAE5EF] animate-pulse" />
      </div>
    </div>
  );
}

export default function PublicQrCheckInPage(props: PageProps<"/a/[qr-token]">) {
  return (
    <Suspense fallback={<QrCheckInSkeleton />}>
      <QrCheckInContent params={props.params} />
    </Suspense>
  );
}
