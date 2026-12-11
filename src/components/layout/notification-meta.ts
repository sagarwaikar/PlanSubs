import {
  AlertCircle,
  AlertTriangle,
  Building2,
  CalendarClock,
  CheckCircle2,
  ShieldAlert,
  UserPlus,
  Wallet,
} from "lucide-react";
import { formatDate } from "@/lib/utils";
import type { NotificationEventType } from "@/types";

export function formatRelativeTime(isoString: string): string {
  const ts = Date.parse(isoString);
  if (!Number.isFinite(ts)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays}d ago`;
  return formatDate(isoString);
}

export function getNotificationIconMeta(eventType: NotificationEventType) {
  switch (eventType) {
    case "membership_expiring_soon":
    case "subscription_expiring_soon":
      return {
        Icon: CalendarClock,
        badgeBg: "bg-amber-50 text-amber-600 border-amber-200/80",
      };
    case "membership_expired":
    case "subscription_expired":
      return {
        Icon: AlertTriangle,
        badgeBg: "bg-red-50 text-red-600 border-red-200/80",
      };
    case "pending_payment":
      return {
        Icon: Wallet,
        badgeBg: "bg-amber-50 text-amber-600 border-amber-200/80",
      };
    case "new_lead":
      return {
        Icon: UserPlus,
        badgeBg: "bg-blue-50 text-blue-600 border-blue-200/80",
      };
    case "payment_recorded":
    case "subscription_payment_received":
      return {
        Icon: CheckCircle2,
        badgeBg: "bg-emerald-50 text-emerald-600 border-emerald-200/80",
      };
    case "new_business_registered":
      return {
        Icon: Building2,
        badgeBg: "bg-[#F3EFF7] text-[#581C87] border-[#E5DAF1]",
      };
    case "business_suspended":
      return {
        Icon: ShieldAlert,
        badgeBg: "bg-orange-50 text-orange-600 border-orange-200/80",
      };
    case "platform_alert":
    default:
      return {
        Icon: AlertCircle,
        badgeBg: "bg-red-50 text-red-600 border-red-200/80",
      };
  }
}
