export interface BusinessPaymentOptions {
  upi_enabled: boolean;
  cash_enabled: boolean;
  card_enabled: boolean;
  bank_transfer_enabled: boolean;
}

export type BusinessPaymentMethodKey = "upi" | "cash" | "card" | "bank_transfer";

export const DEFAULT_BUSINESS_PAYMENT_OPTIONS: BusinessPaymentOptions = {
  upi_enabled: true,
  cash_enabled: true,
  card_enabled: true,
  bank_transfer_enabled: true,
};

export function normalizeBusinessPaymentOptions(
  raw?: Partial<BusinessPaymentOptions> | null
): BusinessPaymentOptions {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_BUSINESS_PAYMENT_OPTIONS };
  }
  const normalized: BusinessPaymentOptions = {
    upi_enabled: raw.upi_enabled !== false,
    cash_enabled: raw.cash_enabled !== false,
    card_enabled: raw.card_enabled !== false,
    bank_transfer_enabled: raw.bank_transfer_enabled !== false,
  };
  // Always keep at least Cash enabled if every option was turned off
  if (
    !normalized.upi_enabled &&
    !normalized.cash_enabled &&
    !normalized.card_enabled &&
    !normalized.bank_transfer_enabled
  ) {
    normalized.cash_enabled = true;
  }
  return normalized;
}

export function isDirectUpiEnabled(raw?: Partial<BusinessPaymentOptions> | null): boolean {
  return normalizeBusinessPaymentOptions(raw).upi_enabled;
}

export function getEnabledPaymentMethods(
  raw?: Partial<BusinessPaymentOptions> | null
): Array<{ value: BusinessPaymentMethodKey; label: string }> {
  const opts = normalizeBusinessPaymentOptions(raw);
  const items: Array<{ value: BusinessPaymentMethodKey; label: string }> = [];
  if (opts.upi_enabled) items.push({ value: "upi", label: "UPI / QR Code" });
  if (opts.cash_enabled) items.push({ value: "cash", label: "Cash" });
  if (opts.card_enabled) items.push({ value: "card", label: "Card" });
  if (opts.bank_transfer_enabled) items.push({ value: "bank_transfer", label: "Bank Transfer" });
  return items.length > 0 ? items : [{ value: "cash", label: "Cash" }];
}

export function getEnabledMemberPaymentModes(
  raw?: Partial<BusinessPaymentOptions> | null
): Array<{ value: "upi" | "cash" | "manual"; label: string }> {
  const opts = normalizeBusinessPaymentOptions(raw);
  const items: Array<{ value: "upi" | "cash" | "manual"; label: string }> = [];
  if (opts.upi_enabled) items.push({ value: "upi", label: "UPI / QR Code" });
  if (opts.cash_enabled) items.push({ value: "cash", label: "Cash" });
  if (opts.card_enabled || opts.bank_transfer_enabled) {
    const label =
      opts.card_enabled && opts.bank_transfer_enabled
        ? "Bank Transfer / Card"
        : opts.card_enabled
          ? "Card"
          : "Bank Transfer";
    items.push({ value: "manual", label });
  }
  return items.length > 0 ? items : [{ value: "cash", label: "Cash" }];
}
