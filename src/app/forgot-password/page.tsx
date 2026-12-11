"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    const supabase = createClient();
    if (!supabase) {
      setError(
        "Password reset email delivery is not configured in this environment. Please contact your WAIKORA platform administrator for assistance."
      );
      setBusy(false);
      return;
    }
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/auth/callback?next=/reset-password`,
    });
    if (resetError) setError("We could not process that request right now. Please try again later.");
    else setSent(true);
    setBusy(false);
  }

  return (
    <main className="min-h-screen bg-[#FAFAFC] px-4 py-10 sm:grid sm:place-items-center">
      <section className="w-full max-w-md rounded-2xl border border-[#EAE5EF] bg-white p-6 shadow-sm sm:p-8">
        <Link href="/login" className="mb-6 inline-flex items-center gap-2 text-sm font-bold text-[#581C87]"><span className="grid h-9 w-9 place-items-center rounded-lg bg-[#581C87] text-white">W</span>WAIKORA</Link>
        <h1 className="text-2xl font-bold text-[#18121F]">Reset your password</h1>
        <p className="mt-2 text-sm text-[#716879]">Enter your account email and we’ll send recovery instructions if an account matches.</p>
        {sent ? <p role="status" className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">If an account matches that email, password reset instructions are on the way.</p> : (
          <form onSubmit={submit} className="mt-6 space-y-4">
            {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
            <label className="block space-y-1.5 text-sm font-medium text-[#342A3E]">Email address<input required type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="h-11 w-full rounded-lg border border-[#D9D0E2] px-3 outline-none focus:border-[#9333EA] focus:ring-2 focus:ring-[#9333EA]/15" /></label>
            <button disabled={busy} className="h-11 w-full rounded-lg bg-[#581C87] font-semibold text-white hover:bg-[#3b0764] disabled:opacity-60">{busy ? "Sending…" : "Send reset link"}</button>
          </form>
        )}
        <Link href="/login" className="mt-5 block text-center text-sm font-semibold text-[#6B21A8]">Back to sign in</Link>
      </section>
    </main>
  );
}
