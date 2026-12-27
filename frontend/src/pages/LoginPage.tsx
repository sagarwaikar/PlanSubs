import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Lock, User, Eye, EyeOff, Building2 } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { ApiClientError } from "@/services/api-client";

export function LoginPage() {
  const navigate = useNavigate();
  const { login } = useAuth();

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await login({
        identifier: identifier.trim(),
        password,
        rememberMe,
        portal: "business",
      });
      navigate(res.redirectTo, { replace: true });
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Unable to sign in. Please check your credentials."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#FAFAFC] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-[#EAE5EF] bg-white p-8 shadow-sm space-y-6">
        <div className="text-center space-y-2">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#581C87] text-white shadow-sm">
            <Building2 className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-[#18121F]">
            Business Portal Sign In
          </h1>
          <p className="text-sm text-[#716879]">
            Sign in to manage members, renewals, leads, and collections.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="biz-identifier" className="block text-xs font-semibold text-[#18121F]">
              Username or Email
            </label>
            <div className="relative">
              <User className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#716879]" />
              <input
                id="biz-identifier"
                type="text"
                autoComplete="username"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="e.g. W9876543210 or email"
                className="h-11 w-full rounded-xl border border-[#EAE5EF] bg-white pl-10 pr-3 text-sm text-[#18121F] focus:border-[#581C87] focus:outline-none focus:ring-2 focus:ring-[#581C87]/15"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="biz-password" className="block text-xs font-semibold text-[#18121F]">
              Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#716879]" />
              <input
                id="biz-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="h-11 w-full rounded-xl border border-[#EAE5EF] bg-white pl-10 pr-10 text-sm text-[#18121F] focus:border-[#581C87] focus:outline-none focus:ring-2 focus:ring-[#581C87]/15"
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#716879] hover:text-[#18121F] cursor-pointer"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between text-xs">
            <label className="inline-flex items-center gap-2 text-[#716879] cursor-pointer">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="h-4 w-4 rounded accent-[#581C87]"
              />
              Keep me signed in (30 days)
            </label>
            <Link to="/forgot-password" className="font-semibold text-[#581C87] hover:underline">
              Forgot password?
            </Link>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="h-11 w-full rounded-xl bg-[#581C87] text-sm font-semibold text-white hover:bg-[#3B0764] transition disabled:opacity-60 cursor-pointer"
          >
            {submitting ? "Signing in..." : "Sign In to Workspace"}
          </button>
        </form>

        <div className="border-t border-[#EAE5EF] pt-4 text-center text-xs text-[#716879]">
          Platform administrator?{" "}
          <Link to="/admin/login" className="font-semibold text-[#581C87] hover:underline">
            Super Admin Sign In →
          </Link>
        </div>
      </div>
    </main>
  );
}
