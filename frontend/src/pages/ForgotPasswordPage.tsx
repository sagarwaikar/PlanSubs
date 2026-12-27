import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { KeyRound, CheckCircle2 } from "lucide-react";
import { apiRequest, ApiClientError } from "@/services/api-client";

export function ForgotPasswordPage() {
  const [identifier, setIdentifier] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await apiRequest("/api/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify({ identifier: identifier.trim() }),
      });
      setSubmitted(true);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not process request.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#FAFAFC] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-[#EAE5EF] bg-white p-8 shadow-sm space-y-5">
        <div className="text-center space-y-2">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#581C87]/10 text-[#581C87]">
            <KeyRound className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-bold text-[#18121F]">Reset Password</h1>
          <p className="text-xs text-[#716879]">
            Enter your username or registered email address.
          </p>
        </div>

        {submitted ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900 flex items-start gap-2.5">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>
              If an account matches those details, a password reset link has been issued. You can also contact your platform administrator for an immediate password reset.
            </span>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <input
              type="text"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="Username or email"
              className="h-11 w-full rounded-xl border border-[#EAE5EF] px-3.5 text-sm text-[#18121F] focus:border-[#581C87] focus:outline-none"
            />
            {error && <p className="text-xs font-medium text-rose-700">{error}</p>}
            <button
              type="submit"
              disabled={loading}
              className="h-11 w-full rounded-xl bg-[#581C87] text-sm font-semibold text-white hover:bg-[#3B0764] transition cursor-pointer"
            >
              {loading ? "Sending..." : "Request Reset Link"}
            </button>
          </form>
        )}

        <div className="text-center text-xs">
          <Link to="/login" className="font-semibold text-[#581C87] hover:underline">
            ← Return to Sign In
          </Link>
        </div>
      </div>
    </main>
  );
}
