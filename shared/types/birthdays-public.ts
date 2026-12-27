export interface BirthdayMemberItem {
  memberId: string;
  memberCode: string;
  fullName: string;
  phone: string;
  dateOfBirth: string;
  status: "pending" | "sent" | "dismissed";
  sentAt: string | null;
  dismissedAt: string | null;
  whatsappUrl: string;
}

export interface TodayBirthdaysResponse {
  enabled: boolean;
  active: boolean;
  todayDate: string;
  timezone: string;
  template: string;
  showPopup: boolean;
  members: BirthdayMemberItem[];
}

export interface NotificationItem {
  id: string;
  eventType: string;
  severity: "info" | "warning" | "critical";
  title: string;
  message: string;
  actionUrl: string;
  isRead: boolean;
  createdAt: string;
}

export interface PublicWebsiteData {
  businessName: string;
  publicUsername: string;
  category: string;
  tagline: string;
  about: string;
  phone: string;
  email: string | null;
  address: string | null;
  plans: Array<{
    id: string;
    name: string;
    durationDays: number;
    price: number;
    description: string | null;
  }>;
}
