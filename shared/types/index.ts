/**
 * Shared contract types between MemSubs React + Vite frontend and Express backend.
 */

export type UserRole = "super_admin" | "business_admin";

export interface ApiHealthResponse {
  ok: boolean;
  service: string;
  version: string;
  storageMode: "mysql" | "local-fallback";
  timezone: string;
  timestamp: string;
}

export interface ApiErrorResponse {
  error: string;
  errorId?: string;
  code?: string;
}

export interface BusinessFeatureFlags {
  attendanceEnabled: boolean;
  qrAttendanceEnabled: boolean;
  manualAttendanceEnabled: boolean;
  membershipPauseEnabled: boolean;
  gracePeriodEnabled: boolean;
  leadsManagementEnabled: boolean;
  publicEnquiryFeatureEnabled: boolean;
  publicWebsiteEnabled: boolean;
  publicWebsitePublished: boolean;
  paymentReceiptEnabled: boolean;
  birthdayRemindersEnabled: boolean;
  birthdayRemindersActive: boolean;
}

export interface AuthBusinessContext {
  id: string;
  businessCode: string;
  name: string;
  category: string;
  timezone: string;
  currency: string;
  accountStatus: string;
  subscriptionStatus: string;
  subscriptionPlan: string;
  publicUsername: string | null;
  features: BusinessFeatureFlags;
}

export interface AuthSessionUser {
  id: string;
  username: string;
  email: string;
  fullName: string;
  role: UserRole;
  businessId: string | null;
  accountStatus: "active" | "suspended";
}

export interface AuthMeResponse {
  authenticated: boolean;
  user: AuthSessionUser;
  business: AuthBusinessContext | null;
}

export interface LoginPayload {
  identifier: string;
  password: string;
  rememberMe?: boolean;
  portal?: "business" | "admin";
}

export interface LoginResponse {
  ok: true;
  user: AuthSessionUser;
  business: AuthBusinessContext | null;
  redirectTo: string;
}
