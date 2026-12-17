"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";

export default function ForgotPasswordPage() {
  const [identifier, setIdentifier] = useState("");
  const [sent, setSent] = useState(false);
  const [sentMessage, setSentMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const response = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: identifier.trim() }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
      };
      if (!response.ok) {
        setError(
          payload.error || "We could not process that request right now. Please try again later."
        );
        return;
      }
      setSentMessage(
        payload.message ||
          "If a matching account exists, password reset instructions have been processed."
      );
      setSent(true);
    } catch {
      setError("Network error while requesting password recovery. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#FAFAFC] px-4 py-10 sm:grid sm:place-items-center">
      <section className="w-full max-w-md rounded-2xl border border-[#EAE5EF] bg-white p-6 shadow-sm sm:p-8">
        <Link href="/login" className="mb-6 inline-flex items-center gap-2 text-sm font-bold text-[#581C87]"><span className="grid h-9 w-9 place-items-center rounded-lg bg-[#581C87] text-white">W</span>MemSubs</Link>
        <h1 className="text-2xl font-bold text-[#18121F]">Reset your password</h1>
        <p className="mt-2 text-sm text-[#716879]">Enter your account username or email and we’ll process recovery instructions if an account matches.</p>
        {sent ? (
          <p role="status" className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
            {sentMessage}
          </p>
        ) : (
          <form onSubmit={submit} className="mt-6 space-y-4">
            {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
            <label className="block space-y-1.5 text-sm font-medium text-[#342A3E]">
              Username or email address
              <input
                required
                type="text"
                autoComplete="username"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                className="h-11 w-full rounded-lg border border-[#D9D0E2] px-3 outline-none focus:border-[#9333EA] focus:ring-2 focus:ring-[#9333EA]/15"
              />
            </label>
            <button disabled={busy} className="h-11 w-full rounded-lg bg-[#581C87] font-semibold text-white hover:bg-[#3b0764] disabled:opacity-60">{busy ? "Sending…" : "Send reset link"}</button>
          </form>
        )}
        <Link href="/login" className="mt-5 block text-center text-sm font-semibold text-[#6B21A8]">Back to sign in</Link>
      </section>
    </main>
  );
}
