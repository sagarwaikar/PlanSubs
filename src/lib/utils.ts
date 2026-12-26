import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatCurrency(amount: number, currency: string = "INR"): string {
  const code = (currency || "INR").trim().toUpperCase() || "INR";
  if (code === "INR") {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    }).format(amount);
  }
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${code} ${amount.toLocaleString("en-IN")}`;
  }
}

export function getCurrencySymbol(currency: string = "INR"): string {
  const code = (currency || "INR").trim().toUpperCase() || "INR";
  if (code === "INR") return "₹";
  try {
    const part = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
    })
      .formatToParts(0)
      .find((p) => p.type === "currency");
    return part?.value || code;
  } catch {
    return code;
  }
}

export type PlanDurationUnit = "days" | "weeks" | "months" | "years" | "custom";

export function durationToDays(value: number, unit: PlanDurationUnit): number {
  const safeVal = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  switch (unit) {
    case "weeks":
      return safeVal * 7;
    case "months":
      return safeVal * 30;
    case "years":
      return safeVal * 365;
    case "days":
    case "custom":
    default:
      return safeVal;
  }
}

export function inferDurationUnitAndValue(durationDays: number): {
  value: number;
  unit: PlanDurationUnit;
} {
  const days = Number.isFinite(durationDays) ? Math.max(1, Math.round(durationDays)) : 30;
  if (days >= 365 && days % 365 === 0) {
    return { value: days / 365, unit: "years" };
  }
  if (days >= 30 && days % 30 === 0) {
    return { value: days / 30, unit: "months" };
  }
  if (days >= 7 && days % 7 === 0) {
    return { value: days / 7, unit: "weeks" };
  }
  return { value: days, unit: "days" };
}

export function formatPlanDuration(durationDays: number): string {
  const days = Number.isFinite(durationDays) ? Math.max(1, Math.round(durationDays)) : 1;
  if (days >= 365 && days % 365 === 0) {
    const years = days / 365;
    return `${years} ${years === 1 ? "Year" : "Years"} (${days} days)`;
  }
  if (days >= 30 && days % 30 === 0) {
    const months = days / 30;
    return `${months} ${months === 1 ? "Month" : "Months"} (${days} days)`;
  }
  if (days >= 7 && days % 7 === 0) {
    const weeks = days / 7;
    return `${weeks} ${weeks === 1 ? "Week" : "Weeks"} (${days} days)`;
  }
  return `${days} ${days === 1 ? "Day" : "Days"}`;
}

const ACTIVE_PLAN_MEMBER_STATUSES = new Set([
  "active",
  "expiring_soon",
  "grace_period",
  "upcoming",
  "paused",
]);

export function getMembershipPlanUsage(
  plans: ReadonlyArray<{ id: string; is_active: boolean }>,
  members: ReadonlyArray<{
    lifecycle_status?: string | null;
    status?: string | null;
    current_membership?: { plan_id?: string | null; status?: string | null } | null;
  }>
): { countsByPlanId: Record<string, number>; mostPopularPlanId: string | null } {
  const countsByPlanId: Record<string, number> = {};
  for (const plan of plans) {
    countsByPlanId[plan.id] = 0;
  }

  for (const member of members) {
    if (member.lifecycle_status === "archived") continue;
    const planId = member.current_membership?.plan_id;
    if (!planId || !(planId in countsByPlanId)) continue;
    const effectiveStatus = member.status || member.current_membership?.status || "";
    if (!ACTIVE_PLAN_MEMBER_STATUSES.has(effectiveStatus)) continue;
    countsByPlanId[planId] += 1;
  }

  let mostPopularPlanId: string | null = null;
  let maxActiveCount = 0;
  for (const plan of plans) {
    if (!plan.is_active) continue;
    const count = countsByPlanId[plan.id] ?? 0;
    if (count > maxActiveCount) {
      maxActiveCount = count;
      mostPopularPlanId = plan.id;
    }
  }

  return { countsByPlanId, mostPopularPlanId };
}

export function formatDate(dateString: string | Date | null | undefined): string {
  if (!dateString) return "N/A";
  const date = typeof dateString === "string" ? new Date(dateString) : dateString;
  if (isNaN(date.getTime())) return "Invalid Date";
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

export function getDaysRemaining(targetDate: string | Date): number {
  const target = new Date(targetDate);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  target.setHours(0, 0, 0, 0);
  const diffTime = target.getTime() - today.getTime();
  return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
}

export function generateUPILink(params: {
  vpa: string;
  name: string;
  amount: number;
  note?: string;
  transactionRef?: string;
}): string {
  const { vpa, name, amount, note = "Membership Payment", transactionRef = "" } = params;
  const cleanVpa = vpa.trim();
  if (!cleanVpa || !cleanVpa.includes("@")) return "";
  if (!Number.isFinite(amount) || amount <= 0) return "";
  const safeAmount = Math.round(amount * 100) / 100;
  const encodedVpa = encodeURIComponent(cleanVpa);
  const encodedName = encodeURIComponent((name || "Merchant").trim());
  const encodedNote = encodeURIComponent(note.trim() || "Membership Payment");
  let link = `upi://pay?pa=${encodedVpa}&pn=${encodedName}&am=${safeAmount.toFixed(2)}&cu=INR&tn=${encodedNote}`;
  if (transactionRef.trim()) {
    link += `&tr=${encodeURIComponent(transactionRef.trim())}`;
  }
  return link;
}

export function buildWhatsAppLink(phone: string, message: string): string {
  // Strip all non-digit characters (handles spaces, dashes, parentheses, leading '+')
  let cleanPhone = phone.replace(/\D/g, "");
  // Strip Indian trunk prefix '0' on 11-digit mobile numbers (e.g., 09876543210 -> 919876543210)
  if (cleanPhone.length === 11 && cleanPhone.startsWith("0")) {
    cleanPhone = "91" + cleanPhone.slice(1);
  } else if (cleanPhone.length === 10) {
    cleanPhone = "91" + cleanPhone;
  }
  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
}
