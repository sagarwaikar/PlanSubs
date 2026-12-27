import { useNavigate } from "react-router-dom";
import { LogOut, ShieldCheck, Building2 } from "lucide-react";
import { useAuth } from "@/context/AuthContext";

export function PortalShellPlaceholder({ portal }: { portal: "super_admin" | "business_admin" }) {
  const navigate = useNavigate();
  const { user, business, logout } = useAuth();

  const handleLogout = async () => {
    await logout();
    navigate(portal === "super_admin" ? "/admin/login" : "/login", { replace: true });
  };

  return (
    <main className="min-h-screen bg-[#FAFAFC] p-6 flex items-center justify-center">
      <div className="w-full max-w-xl rounded-2xl border border-[#EAE5EF] bg-white p-8 shadow-sm space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-xl bg-[#581C87] text-white flex items-center justify-center">
              {portal === "super_admin" ? (
                <ShieldCheck className="h-5 w-5" />
              ) : (
                <Building2 className="h-5 w-5" />
              )}
            </div>
            <div>
              <h1 className="text-lg font-bold text-[#18121F]">
                {portal === "super_admin"
                  ? "Super Admin Portal (Authenticated)"
                  : business?.name || "Business Admin Portal"}
              </h1>
              <p className="text-xs text-[#716879]">
                Signed in as <strong>{user?.fullName}</strong> ({user?.username})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#EAE5EF] px-3 py-2 text-xs font-semibold text-[#18121F] hover:bg-[#FAF7FC] cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign Out
          </button>
        </div>

        <div className="rounded-xl border border-[#EAE5EF] bg-[#FAFAFC] p-4 text-xs text-[#716879] space-y-1">
          <p>
            <strong className="text-[#18121F]">Role:</strong> {user?.role}
          </p>
          {business && (
            <p>
              <strong className="text-[#18121F]">Tenant Business ID:</strong>{" "}
              <span className="font-mono">{business.id}</span> ({business.businessCode})
            </p>
          )}
          <p>
            <strong className="text-[#18121F]">Status:</strong> Phase 5 Auth Verified — Ready for Phase 6–8 Portal Migration
          </p>
        </div>
      </div>
    </main>
  );
}
