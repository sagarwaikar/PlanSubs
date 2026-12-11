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
  const encodedVpa = encodeURIComponent(vpa.trim());
  const encodedName = encodeURIComponent(name);
  const encodedNote = encodeURIComponent(note);
  let link = `upi://pay?pa=${encodedVpa}&pn=${encodedName}&am=${amount.toFixed(2)}&cu=INR&tn=${encodedNote}`;
  if (transactionRef) {
    link += `&tr=${encodeURIComponent(transactionRef.trim())}`;
  }
  return link;
}

export function buildWhatsAppLink(phone: string, message: string): string {
  // Clean phone number: remove spaces, dashes, parentheses
  let cleanPhone = phone.replace(/[^0-9+]/g, "");
  // If Indian 10-digit number without country code, add +91
  if (cleanPhone.length === 10) {
    cleanPhone = "91" + cleanPhone;
  } else if (cleanPhone.startsWith("+")) {
    cleanPhone = cleanPhone.substring(1);
  }
  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
}
