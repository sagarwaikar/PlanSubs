import { Routes, Route, Navigate } from "react-router-dom";
import { FoundationStatusPage } from "@/pages/FoundationStatusPage";
import { LoginPage } from "@/pages/LoginPage";
import { AdminLoginPage } from "@/pages/AdminLoginPage";
import { ForgotPasswordPage } from "@/pages/ForgotPasswordPage";
import { ResetPasswordPage } from "@/pages/ResetPasswordPage";
import { AccountStatusPage } from "@/pages/AccountStatusPage";
import { ProtectedRoute } from "@/routes/ProtectedRoute";
import { SuperAdminLayout } from "@/layouts/SuperAdminLayout";
import { SuperAdminDashboardPage } from "@/pages/super-admin/SuperAdminDashboardPage";
import { SuperAdminBusinessesPage } from "@/pages/super-admin/SuperAdminBusinessesPage";
import { SuperAdminBusinessDetailPage } from "@/pages/super-admin/SuperAdminBusinessDetailPage";
import { SuperAdminPaymentsPage } from "@/pages/super-admin/SuperAdminPaymentsPage";
import { SuperAdminRenewalsPage } from "@/pages/super-admin/SuperAdminRenewalsPage";
import { SuperAdminSettingsPage } from "@/pages/super-admin/SuperAdminSettingsPage";
import { BusinessLayout } from "@/layouts/BusinessLayout";
import { BusinessDashboardPage } from "@/pages/business/BusinessDashboardPage";
import { BusinessMembersPage } from "@/pages/business/BusinessMembersPage";
import { BusinessMemberDetailPage } from "@/pages/business/BusinessMemberDetailPage";
import { BusinessLeadsPage } from "@/pages/business/BusinessLeadsPage";
import { BusinessRenewalsPaymentsPage } from "@/pages/business/BusinessRenewalsPaymentsPage";
import { BusinessSettingsPage } from "@/pages/business/BusinessSettingsPage";
import { PublicBusinessWebsitePage } from "@/pages/PublicBusinessWebsitePage";

export function AppRouter() {
  return (
    <Routes>
      <Route path="/" element={<FoundationStatusPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/admin/login" element={<AdminLoginPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/account-status" element={<AccountStatusPage />} />

      <Route element={<ProtectedRoute requiredRole="super_admin" />}>
        <Route path="/super-admin" element={<SuperAdminLayout />}>
          <Route index element={<SuperAdminDashboardPage />} />
          <Route path="businesses" element={<SuperAdminBusinessesPage />} />
          <Route path="businesses/:id" element={<SuperAdminBusinessDetailPage />} />
          <Route path="payments" element={<SuperAdminPaymentsPage />} />
          <Route path="renewals" element={<SuperAdminRenewalsPage />} />
          <Route path="settings" element={<SuperAdminSettingsPage />} />
        </Route>
      </Route>

      <Route element={<ProtectedRoute requiredRole="business_admin" />}>
        <Route path="/business" element={<BusinessLayout />}>
          <Route index element={<BusinessDashboardPage />} />
          <Route path="members" element={<BusinessMembersPage />} />
          <Route path="members/:id" element={<BusinessMemberDetailPage />} />
          <Route path="leads" element={<BusinessLeadsPage />} />
          <Route path="renewals-payments" element={<BusinessRenewalsPaymentsPage />} />
          <Route path="settings" element={<BusinessSettingsPage />} />
        </Route>
      </Route>

      <Route path="/:username" element={<PublicBusinessWebsitePage />} />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  );
}
