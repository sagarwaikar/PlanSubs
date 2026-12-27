import { useNavigate } from "react-router-dom";
import { AlertTriangle, LogOut } from "lucide-react";
import { useAuth } from "@/context/AuthContext";

export function AccountStatusPage() {
  const navigate = useNavigate();
  const { user, business, logout } = useAuth();

  const handleLogout = async () => {
    await logout();
    navigate("/login", { replace: true });
  };

  return (
    <main className="min-h-screen bg-[#FAFAFC] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-amber-200 bg-white p-8 text-center shadow-sm space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 border border-amber-200">
          <AlertTriangle className="h-6 w-6" />
        </div>
        <h1 className="text-xl font-bold text-[#18121F]">Workspace Access Suspended</h1>
        <p className="text-sm text-[#716879]">
          {business?.name || user?.fullName || "This business account"} is currently suspended. Your records remain safely preserved—please contact the MemSubs administrator to restore access.
        </p>
        <button
          type="button"
          onClick={() => void handleLogout()}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-[#EAE5EF] bg-white px-5 text-sm font-semibold text-[#18121F] hover:bg-[#FAF7FC] transition cursor-pointer"
        >
          <LogOut className="h-4 w-4" /> Sign Out
        </button>
      </div>
    </main>
  );
}
