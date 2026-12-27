export interface BusinessPlanRecord {
  id: string;
  businessId: string;
  name: string;
  durationDays: number;
  price: number;
  gracePeriodDays: number;
  description: string | null;
  isActive: boolean;
  activeMemberCount: number;
}

export interface BusinessMemberRecord {
  id: string;
  businessId: string;
  memberCode: string;
  fullName: string;
  phone: string;
  email: string | null;
  gender: string | null;
  dateOfBirth: string | null;
  joinDate: string;
  status: "active" | "expiring_soon" | "grace_period" | "expired" | "paused" | "inactive";
  lifecycleStatus: "active" | "archived";
  membershipId: string | null;
  planId: string | null;
  planName: string | null;
  startDate: string | null;
  endDate: string | null;
  finalAmount: number;
  paidAmount: number;
  balanceAmount: number;
  notes: string | null;
}

export interface BusinessLeadRecord {
  id: string;
  businessId: string;
  fullName: string;
  phone: string;
  email: string | null;
  source:
    | "walk_in"
    | "whatsapp"
    | "phone_call"
    | "referral"
    | "social_media"
    | "website"
    | "public_website"
    | "other";
  status:
    | "new"
    | "contacted"
    | "follow_up"
    | "interested"
    | "converted"
    | "not_interested"
    | "lost";
  interestedPlanId: string | null;
  nextFollowupDate: string | null;
  convertedMemberId: string | null;
  notes: string | null;
  createdAt: string;
}

export interface BusinessPaymentRecord {
  id: string;
  businessId: string;
  memberId: string;
  memberName: string;
  memberPhone: string;
  membershipId: string;
  planName: string;
  amount: number;
  paymentMode: "upi" | "cash" | "manual_qr";
  transactionRef: string | null;
  status: string;
  notes: string | null;
  paidAt: string;
  receiptId?: string | null;
  receiptNumber?: string | null;
}

export interface BusinessAnnouncementRecord {
  id: string;
  title: string;
  message: string;
  announcementType: "information" | "important" | "maintenance" | "service_disruption";
  startsAt: string | null;
  endsAt: string | null;
  updatedAt: string;
}

export interface BusinessDashboardResponse {
  kpis: {
    totalMembers: number;
    activeMembers: number;
    expiringSoon: number;
    expiredMembers: number;
    totalLeads: number;
    outstandingBalance: number;
    totalCollected: number;
  };
  charts: {
    memberHealth: Array<{ label: string; value: number; color: string }>;
    recentCollections: Array<{ label: string; value: number }>;
  };
  urgentRenewals: BusinessMemberRecord[];
  recentPayments: BusinessPaymentRecord[];
}
