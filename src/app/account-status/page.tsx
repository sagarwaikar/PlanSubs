"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { AlertTriangle, LogOut, ArrowLeft, Shield } from "lucide-react";

function AccountStatusCard() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const reason = searchParams.get("reason");
  const [signingOut, setSigningOut] = useState(false);

  const isSuspended = reason === "suspended";
  const isNotStarted = reason === "not_started";
  const isArchived = reason === "archived";

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Ignore
    }
    try {
      localStorage.removeItem("membership_renewal_saas_store_v1");
    } catch {
      // Ignore
    }
    router.replace("/login");
    router.refresh();
  }

  return (
    <main className="min-h-screen bg-[#FAFAFC] px-4 py-12 sm:grid sm:place-items-center">
      <section className="w-full max-w-lg rounded-2xl border border-[#EAE5EF] bg-white p-7 text-center shadow-sm">
        <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-amber-50 text-amber-600 border border-amber-200">
          <AlertTriangle className="h-7 w-7" />
        </div>

        <h1 className="text-2xl font-bold tracking-tight text-[#18121F]">
          {isArchived
            ? "Business Account Archived"
            : isSuspended
            ? "Business Account Suspended"
            : isNotStarted
            ? "Subscription Not Yet Active"
            : "Subscription Requires Attention"}
        </h1>

        <p className="mt-3 text-sm leading-relaxed text-[#716879]">
          {isArchived
            ? "This business workspace has been archived and is unavailable for normal operations. Contact an authorized WAIKORA Super Admin if you believe this was unexpected."
            : isSuspended
            ? "Your WAIKORA business workspace access is temporarily paused. Please contact your WAIKORA platform Super Admin to settle subscription dues and reactivate your centre."
            : isNotStarted
            ? "Your business subscription is scheduled for a future start date. Contact the platform administrator if you need early activation."
            : "This business subscription has expired. All customer records and payment history remain securely preserved. Contact your Super Admin for license renewal."}
        </p>

        <div className="mt-5 p-3 rounded-xl bg-neutral-50 border border-neutral-200 text-xs text-[#716879] flex items-center justify-center gap-2">
          <Shield className="h-4 w-4 text-[#9333EA]" />
          <span>Tenant data isolation is maintained. Records are not deleted.</span>
        </div>

        <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
          <button
            type="button"
            disabled={signingOut}
            onClick={handleSignOut}
            className="w-full sm:w-auto inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[#581C87] px-5 text-sm font-semibold text-white hover:bg-[#3b0764] transition cursor-pointer disabled:opacity-60"
          >
            <LogOut className="h-4 w-4" />
            <span>{signingOut ? "Signing out…" : "Sign Out"}</span>
          </button>

          <Link
            href="/"
            className="w-full sm:w-auto inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-[#EAE5EF] bg-white px-5 text-sm font-semibold text-[#18121F] hover:bg-[#FAF7FC] transition"
          >
            <ArrowLeft className="h-4 w-4 text-[#716879]" />
            <span>Back to Home</span>
          </Link>
        </div>
      </section>
    </main>
  );
}

export default function AccountStatusPage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-[#FAFAFC]" aria-label="Loading account status" />}>
      <AccountStatusCard />
    </Suspense>
  );
}
