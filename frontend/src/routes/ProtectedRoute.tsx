import { Navigate, Outlet } from "react-router-dom";
import type { UserRole } from "@shared/types";
import { useAuth } from "@/context/AuthContext";

interface ProtectedRouteProps {
  requiredRole: UserRole;
}

export function ProtectedRoute({ requiredRole }: ProtectedRouteProps) {
  const { user, isLoading, isAuthenticated } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#FAFAFC] flex items-center justify-center">
        <div className="h-8 w-8 rounded-full border-2 border-[#581C87] border-t-transparent animate-spin" />
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return (
      <Navigate
        to={requiredRole === "super_admin" ? "/admin/login" : "/login"}
        replace
      />
    );
  }

  if (user.role !== requiredRole) {
    return (
      <Navigate
        to={user.role === "super_admin" ? "/super-admin" : "/business"}
        replace
      />
    );
  }

  if (requiredRole === "business_admin" && user.accountStatus !== "active") {
    return <Navigate to="/account-status" replace />;
  }

  return <Outlet />;
}
