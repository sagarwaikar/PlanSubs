import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Lock, CheckCircle2 } from "lucide-react";
import { apiRequest, ApiClientError } from "@/services/api-client";

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get("token") || "";
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      await apiRequest("/api/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({ token, newPassword }),
      });
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not reset password.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#FAFAFC] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-[#EAE5EF] bg-white p-8 shadow-sm space-y-5">
        <div className="text-center space-y-2">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#581C87]/10 text-[#581C87]">
            <Lock className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-bold text-[#18121F]">Set New Password</h1>
        </div>

        {done ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>Your password has been updated securely.</span>
            </div>
            <Link
              to="/login"
              className="flex h-11 w-full items-center justify-center rounded-xl bg-[#581C87] text-sm font-semibold text-white hover:bg-[#3B0764]"
            >
              Continue to Sign In
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (min 8 chars)"
              className="h-11 w-full rounded-xl border border-[#EAE5EF] px-3.5 text-sm text-[#18121F] focus:border-[#581C87] focus:outline-none"
            />
            <input
              type="password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Confirm new password"
              className="h-11 w-full rounded-xl border border-[#EAE5EF] px-3.5 text-sm text-[#18121F] focus:border-[#581C87] focus:outline-none"
            />
            {error && <p className="text-xs font-medium text-rose-700">{error}</p>}
            <button
              type="submit"
              disabled={loading || !token}
              className="h-11 w-full rounded-xl bg-[#581C87] text-sm font-semibold text-white hover:bg-[#3B0764] transition disabled:opacity-60 cursor-pointer"
            >
              {loading ? "Updating..." : "Update Password"}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
