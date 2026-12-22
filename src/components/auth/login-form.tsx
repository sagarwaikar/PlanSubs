"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Eye,
  EyeOff,
  LockKeyhole,
  UserRound,
  ShieldCheck,
  Building2,
  AlertTriangle,
} from "lucide-react";

interface LoginFormProps {
  demoAuthEnabled: boolean;
}

function isAllowedNextPath(nextPath: string | null, prefix: "/super-admin" | "/business"): boolean {
  if (!nextPath) return false;
  if (nextPath.startsWith("//") || nextPath.includes("\\")) return false;
  return nextPath === prefix || nextPath.startsWith(`${prefix}/`);
}

export function LoginForm({ demoAuthEnabled }: LoginFormProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const nextPath = searchParams.get("next");
  const notice =
    searchParams.get("error") === "account_unavailable"
      ? "This account is not linked to an active business. Contact the platform administrator."
      : searchParams.get("error") === "link_expired"
        ? "That invitation or recovery link has expired. Request a new link and try again."
        : searchParams.get("password_updated") === "1"
          ? "Your password has been updated. Sign in with your new password."
          : "";

  async function performLogin(identifier: string, pass: string) {
    setError("");
    setBusy(true);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: identifier.trim(),
          password: pass,
          rememberMe,
        }),
      });

      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        setError(result.error || "Username or password is incorrect.");
        setBusy(false);
        return;
      }

      if (result.accountStatus === "suspended") {
        router.replace("/account-status?reason=suspended");
        router.refresh();
        return;
      }

      if (result.role === "super_admin") {
        const dest = isAllowedNextPath(nextPath, "/super-admin") ? nextPath! : "/super-admin";
        router.replace(dest);
        router.refresh();
        return;
      }

      if (result.role === "business_admin") {
        const dest = isAllowedNextPath(nextPath, "/business") ? nextPath! : "/business";
        router.replace(dest);
        router.refresh();
        return;
      }

      setError("This account does not have an active MemSubs role.");
      setBusy(false);
    } catch {
      setError("Unable to connect to login service. Please check your network connection.");
      setBusy(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await performLogin(username, password);
  }

  function handleQuickLogin(user: string, pass: string) {
    if (!demoAuthEnabled) return;
    setUsername(user);
    setPassword(pass);
    void performLogin(user, pass);
  }

  return (
    <main className="min-h-screen bg-[#FAFAFC] px-4 py-8 sm:grid sm:place-items-center sm:py-12">
      <section className="mx-auto w-full max-w-md">
        <Link href="/" className="mb-6 flex items-center justify-center gap-3" aria-label="MemSubs home">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-[#581C87] text-xl font-bold text-white shadow-md shadow-purple-900/20">
            W
          </span>
          <span>
            <span className="block text-xl font-bold tracking-tight text-[#18121F]">MemSubs</span>
            <span className="text-xs text-[#716879]">Membership & Renewal Manager</span>
          </span>
        </Link>

        <div className="rounded-2xl border border-[#EAE5EF] bg-white p-6 shadow-sm sm:p-8">
          <div className="mb-6">
            <p className="mb-1 text-xs font-semibold uppercase tracking-[0.16em] text-[#9333EA]">
              Secure Access
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-[#18121F]">Sign in to MemSubs</h1>
            <p className="mt-1.5 text-sm text-[#716879]">
              Enter your username, registered mobile number, or email to access your workspace.
            </p>
          </div>

          {error && (
            <p
              role="alert"
              className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-800"
            >
              {error}
            </p>
          )}

          {!error && notice && (
            <p
              role="status"
              className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm font-medium text-emerald-800"
            >
              {notice}
            </p>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <label className="block space-y-1.5 text-sm font-medium text-[#342A3E]">
              Username, Mobile Number, or Email
              <span className="relative block">
                <UserRound className="absolute left-3 top-3 h-4 w-4 text-[#9b93a3]" />
                <input
                  required
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="h-11 w-full rounded-xl border border-[#D9D0E2] bg-white pl-10 pr-3 text-sm text-[#18121F] outline-none transition focus:border-[#9333EA] focus:ring-2 focus:ring-[#9333EA]/15"
                  placeholder="Enter username, 10-digit mobile, or email"
                />
              </span>
            </label>

            <label className="block space-y-1.5 text-sm font-medium text-[#342A3E]">
              Password
              <span className="relative block">
                <LockKeyhole className="absolute left-3 top-3 h-4 w-4 text-[#9b93a3]" />
                <input
                  required
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="h-11 w-full rounded-xl border border-[#D9D0E2] bg-white pl-10 pr-11 text-sm text-[#18121F] outline-none transition focus:border-[#9333EA] focus:ring-2 focus:ring-[#9333EA]/15"
                  placeholder="Enter your password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((val) => !val)}
                  className="absolute right-3 top-2.5 rounded p-0.5 text-[#716879] hover:text-[#581C87] transition cursor-pointer"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                </button>
              </span>
            </label>

            <div className="flex items-center justify-between gap-3 pt-1 text-sm">
              <label className="flex items-center gap-2 text-xs text-[#716879] cursor-pointer">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="h-4 w-4 rounded border-[#cbbfd6] accent-[#581C87] cursor-pointer"
                />
                Keep me signed in
              </label>
              <Link
                href="/forgot-password"
                className="text-xs font-semibold text-[#6B21A8] hover:text-[#3b0764]"
              >
                Forgot password?
              </Link>
            </div>

            <button
              disabled={busy}
              type="submit"
              className="h-11 w-full rounded-xl bg-[#581C87] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[#3b0764] disabled:cursor-wait disabled:opacity-60 cursor-pointer"
            >
              {busy ? "Authenticating…" : "Sign in to Dashboard"}
            </button>
          </form>

          {/* Local/Development Demo Shortcuts — never rendered in production */}
          {demoAuthEnabled && (
            <div className="mt-6 pt-5 border-t border-[#EAE5EF] space-y-2.5">
              <span className="block text-xs font-semibold uppercase tracking-wider text-[#9b93a3] text-center mb-2">
                Local Development Quick Login
              </span>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleQuickLogin("admin", "admin123")}
                  className="flex items-center justify-center gap-2 rounded-xl border border-purple-200 bg-purple-50/80 p-2.5 text-xs font-semibold text-[#581C87] hover:bg-purple-100/80 transition cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4 text-[#9333EA]" />
                  <span>Super Admin</span>
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleQuickLogin("fitness", "business123")}
                  className="flex items-center justify-center gap-2 rounded-xl border border-purple-200 bg-purple-50/80 p-2.5 text-xs font-semibold text-[#581C87] hover:bg-purple-100/80 transition cursor-pointer"
                >
                  <Building2 className="w-4 h-4 text-[#9333EA]" />
                  <span>Business Admin</span>
                </button>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() => handleQuickLogin("titan", "suspended123")}
                className="w-full flex items-center justify-center gap-2 rounded-xl border border-amber-200 bg-amber-50/60 p-2 text-xs font-medium text-amber-800 hover:bg-amber-100/60 transition cursor-pointer"
              >
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                <span>Test Suspended Account Lockout</span>
              </button>
            </div>
          )}
        </div>

        <p className="mt-4 text-center text-xs text-[#9b93a3]">
          MemSubs SaaS • Membership & Renewal Manager
        </p>
      </section>
    </main>
  );
}
