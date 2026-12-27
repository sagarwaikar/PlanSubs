import type { BusinessFeatureFlags } from "./index";

export interface AdminBusinessRecord {
  id: string;
  businessCode: string;
  name: string;
  ownerName: string;
  category: string;
  phone: string;
  email: string | null;
  address: string | null;
  subscriptionPlan: string;
  subscriptionStatus: string;
  subscriptionStartDate: string;
  subscriptionEndDate: string | null;
  accountStatus: "active" | "suspended" | string;
  accountLifecycleStatus: string;
  memberCount: number;
  memberLimit: number | null;
  publicUsername: string | null;
  features: BusinessFeatureFlags;
  createdAt: string;
}

export interface AdminSaasPlanRecord {
  id: string;
  name: string;
  price: number;
  billingCycle: string;
  durationDays: number;
  maxMembers: number | null;
  maxStaff: number;
  isPopular: boolean;
  isActive: boolean;
  activeBusinessCount: number;
}

export interface AdminSaasPaymentRecord {
  id: string;
  subscriptionId: string;
  businessId: string;
  businessName: string;
  planName: string;
  amount: number;
  paymentMethod: string;
  referenceNo: string;
  invoiceNumber: string;
  status: string;
  notes: string | null;
  paidAt: string;
}

export interface AdminSaasRenewalRecord {
  id: string;
  businessId: string;
  businessName: string;
  businessCode: string;
  saasPlanId: string;
  planName: string;
  startDate: string;
  currentPeriodEnd: string;
  billingAmount: number;
  status: string;
  actionType: string;
  daysRemaining: number;
}

export interface AdminAnnouncementRecord {
  id: string;
  title: string;
  message: string;
  announcementType: "information" | "important" | "maintenance" | "service_disruption";
  audienceType: "all" | "selected";
  targetBusinessIds: string[];
  startsAt: string | null;
  endsAt: string | null;
  status: "draft" | "scheduled" | "active" | "completed" | "cancelled";
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminAuditLogRecord {
  id: string;
  businessId: string | null;
  businessName: string | null;
  userName: string;
  entityType: string;
  action: string;
  description: string;
  createdAt: string;
}

export interface AdminDashboardResponse {
  kpis: {
    totalBusinesses: number;
    activeBusinesses: number;
    suspendedBusinesses: number;
    totalMembers: number;
    mrr: number;
    arr: number;
    pendingSaasPayments: number;
    upcomingSaasRenewals: number;
    pendingClosureRequests: number;
  };
  charts: {
    monthlySaasRevenue: Array<{ label: string; value: number }>;
    subscriptionDistribution: Array<{ label: string; value: number }>;
    businessStatus: Array<{ label: string; value: number }>;
  };
  recentBusinesses: AdminBusinessRecord[];
  recentPayments: AdminSaasPaymentRecord[];
  upcomingRenewals: AdminSaasRenewalRecord[];
}
