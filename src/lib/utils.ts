import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatCurrency(amount: number, currency: string = "INR"): string {
  if (currency === "INR") {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    }).format(amount);
  }
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency,
    maximumFractionDigits: 2,
  }).format(amount);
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
