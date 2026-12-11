"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (password.length < 10) return setError("Use at least 10 characters for your password.");
    if (password !== confirmation) return setError("The passwords do not match.");
    setBusy(true);
    const supabase = createClient();
    if (!supabase) {
      setError("Password update is not configured. Please contact your administrator.");
      setBusy(false);
      return;
    }
    const { error: updateError } = await supabase.auth.updateUser({ password });
    if (updateError) {
      setError("This password link may have expired. Request a new one and try again.");
      setBusy(false);
      return;
    }
    router.replace("/login?password_updated=1");
  }

  return (
    <main className="min-h-screen bg-[#FAFAFC] px-4 py-10 sm:grid sm:place-items-center">
      <section className="w-full max-w-md rounded-2xl border border-[#EAE5EF] bg-white p-6 shadow-sm sm:p-8">
        <Link href="/login" className="mb-6 inline-flex items-center gap-2 text-sm font-bold text-[#581C87]"><span className="grid h-9 w-9 place-items-center rounded-lg bg-[#581C87] text-white">W</span>WAIKORA</Link>
        <h1 className="text-2xl font-bold text-[#18121F]">Create a new password</h1>
        <p className="mt-2 text-sm text-[#716879]">Choose a password with at least 10 characters.</p>
        <form onSubmit={submit} className="mt-6 space-y-4">
          {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
          <label className="block space-y-1.5 text-sm font-medium text-[#342A3E]">New password<input required type="password" autoComplete="new-password" minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} className="h-11 w-full rounded-lg border border-[#D9D0E2] px-3 outline-none focus:border-[#9333EA] focus:ring-2 focus:ring-[#9333EA]/15" /></label>
          <label className="block space-y-1.5 text-sm font-medium text-[#342A3E]">Confirm new password<input required type="password" autoComplete="new-password" minLength={10} value={confirmation} onChange={(e) => setConfirmation(e.target.value)} className="h-11 w-full rounded-lg border border-[#D9D0E2] px-3 outline-none focus:border-[#9333EA] focus:ring-2 focus:ring-[#9333EA]/15" /></label>
          <button disabled={busy} className="h-11 w-full rounded-lg bg-[#581C87] font-semibold text-white hover:bg-[#3b0764] disabled:opacity-60">{busy ? "Saving…" : "Save new password"}</button>
        </form>
      </section>
    </main>
  );
}
