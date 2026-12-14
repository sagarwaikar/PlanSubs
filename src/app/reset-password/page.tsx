"use client";

import { FormEvent, Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

function ResetPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token")?.trim() ?? "";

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
    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          password,
          confirmPassword: confirmation,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setError(
          payload.error || "This password link may have expired. Request a new one and try again."
        );
        return;
      }
      router.replace("/login?password_updated=1");
    } catch {
      setError("Network error while saving your password. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-6 space-y-4">
      {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      <label className="block space-y-1.5 text-sm font-medium text-[#342A3E]">New password<input required type="password" autoComplete="new-password" minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} className="h-11 w-full rounded-lg border border-[#D9D0E2] px-3 outline-none focus:border-[#9333EA] focus:ring-2 focus:ring-[#9333EA]/15" /></label>
      <label className="block space-y-1.5 text-sm font-medium text-[#342A3E]">Confirm new password<input required type="password" autoComplete="new-password" minLength={10} value={confirmation} onChange={(e) => setConfirmation(e.target.value)} className="h-11 w-full rounded-lg border border-[#D9D0E2] px-3 outline-none focus:border-[#9333EA] focus:ring-2 focus:ring-[#9333EA]/15" /></label>
      <button disabled={busy} className="h-11 w-full rounded-lg bg-[#581C87] font-semibold text-white hover:bg-[#3b0764] disabled:opacity-60">{busy ? "Saving…" : "Save new password"}</button>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <main className="min-h-screen bg-[#FAFAFC] px-4 py-10 sm:grid sm:place-items-center">
      <section className="w-full max-w-md rounded-2xl border border-[#EAE5EF] bg-white p-6 shadow-sm sm:p-8">
        <Link href="/login" className="mb-6 inline-flex items-center gap-2 text-sm font-bold text-[#581C87]"><span className="grid h-9 w-9 place-items-center rounded-lg bg-[#581C87] text-white">W</span>WAIKORA</Link>
        <h1 className="text-2xl font-bold text-[#18121F]">Create a new password</h1>
        <p className="mt-2 text-sm text-[#716879]">Choose a password with at least 10 characters.</p>
        <Suspense fallback={<p className="mt-6 text-sm text-[#716879]">Loading reset form…</p>}>
          <ResetPasswordForm />
        </Suspense>
      </section>
    </main>
  );
}
