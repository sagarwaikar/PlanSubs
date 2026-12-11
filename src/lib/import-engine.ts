import type {
  BloodGroup,
  ImportType,
  LeadSource,
  LeadStatus,
  MembershipPlan,
  MembershipStatus,
} from "@/types";
import { DOB_FUTURE_ERROR } from "@/lib/member-validation";

export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_IMPORT_ROWS = 5000;
export const IMPORT_BATCH_CHUNK_SIZE = 100;

export interface ImportFieldDef {
  key: string;
  label: string;
  required?: boolean;
  group: "identity" | "profile" | "membership" | "financial" | "lead";
  description: string;
  synonyms: string[];
}

export const MEMBER_IMPORT_FIELDS: ImportFieldDef[] = [
  {
    key: "full_name",
    label: "Full Name",
    required: true,
    group: "identity",
    description: "Member's full name (required)",
    synonyms: [
      "full name",
      "fullname",
      "name",
      "member name",
      "customer name",
      "client name",
      "student name",
      "candidate name",
    ],
  },
  {
    key: "phone",
    label: "Mobile Number",
    required: true,
    group: "identity",
    description: "10-digit mobile number (required, used for duplicate detection)",
    synonyms: [
      "mobile",
      "mobile number",
      "mobile no",
      "phone",
      "phone number",
      "phone no",
      "contact",
      "contact number",
      "contact no",
      "whatsapp",
      "whatsapp number",
      "mob",
      "cell",
    ],
  },
  {
    key: "email",
    label: "Email",
    group: "profile",
    description: "Optional email address",
    synonyms: ["email", "email address", "e-mail", "mail", "email id"],
  },
  {
    key: "date_of_birth",
    label: "Date of Birth",
    group: "profile",
    description: "DD/MM/YYYY or YYYY-MM-DD",
    synonyms: ["date of birth", "dob", "birth date", "birthdate", "birthday"],
  },
  {
    key: "gender",
    label: "Gender",
    group: "profile",
    description: "Male, Female, or Other",
    synonyms: ["gender", "sex"],
  },
  {
    key: "blood_group",
    label: "Blood Group",
    group: "profile",
    description: "A+, A-, B+, B-, AB+, AB-, O+, O-",
    synonyms: ["blood group", "bloodgroup", "blood type"],
  },
  {
    key: "address",
    label: "Address",
    group: "profile",
    description: "Residential address",
    synonyms: ["address", "street address", "residential address", "location", "area"],
  },
  {
    key: "city",
    label: "City",
    group: "profile",
    description: "City or town",
    synonyms: ["city", "town"],
  },
  {
    key: "emergency_contact_name",
    label: "Emergency Contact Name",
    group: "profile",
    description: "Emergency contact person",
    synonyms: ["emergency contact", "emergency contact name", "emergency name", "guardian"],
  },
  {
    key: "emergency_contact_phone",
    label: "Emergency Contact Phone",
    group: "profile",
    description: "Emergency contact phone number",
    synonyms: ["emergency phone", "emergency contact phone", "emergency mobile", "guardian phone"],
  },
  {
    key: "member_code",
    label: "Member ID / Code",
    group: "identity",
    description: "Existing ID code (auto-generated if blank)",
    synonyms: ["member id", "member code", "member_code", "id", "code", "reg no", "roll no"],
  },
  {
    key: "join_date",
    label: "Joining Date",
    group: "membership",
    description: "Original joining date",
    synonyms: ["joining date", "join date", "joined on", "date of joining", "doj", "registration date"],
  },
  {
    key: "plan_name",
    label: "Membership Plan",
    group: "membership",
    description: "Plan name matching your WAIKORA plans",
    synonyms: [
      "membership plan",
      "plan",
      "plan name",
      "current plan",
      "package",
      "package name",
      "subscription",
      "batch",
      "course",
    ],
  },
  {
    key: "start_date",
    label: "Membership Start Date",
    group: "membership",
    description: "Current term start date",
    synonyms: [
      "membership start date",
      "start date",
      "plan start",
      "plan start date",
      "valid from",
      "from date",
    ],
  },
  {
    key: "end_date",
    label: "Membership Expiry Date",
    group: "membership",
    description: "Current term expiry date",
    synonyms: [
      "membership expiry date",
      "expiry date",
      "expiry",
      "end date",
      "plan end",
      "plan end date",
      "valid till",
      "valid until",
      "due date",
      "renewal date",
    ],
  },
  {
    key: "plan_fee",
    label: "Membership Amount",
    group: "financial",
    description: "Original membership amount (₹)",
    synonyms: [
      "membership amount",
      "plan fee",
      "plan amount",
      "amount",
      "total amount",
      "fee",
      "fees",
      "package price",
      "total fee",
    ],
  },
  {
    key: "discount",
    label: "Discount",
    group: "financial",
    description: "Discount applied (₹)",
    synonyms: ["discount", "discount amount", "concession", "offer discount"],
  },
  {
    key: "paid_amount",
    label: "Amount Paid (Historical)",
    group: "financial",
    description: "Historical amount paid — stored on membership only, does NOT create live receipts",
    synonyms: [
      "amount paid",
      "paid amount",
      "paid",
      "received",
      "amount received",
      "collected",
      "total paid",
    ],
  },
  {
    key: "balance_amount",
    label: "Pending Balance",
    group: "financial",
    description: "Pending balance due (₹)",
    synonyms: [
      "pending balance",
      "balance",
      "balance due",
      "pending",
      "pending amount",
      "due amount",
      "due",
      "outstanding",
    ],
  },
  {
    key: "membership_status",
    label: "Membership Status",
    group: "membership",
    description: "Status from file (cross-checked against dates)",
    synonyms: ["membership status", "status", "member status", "plan status"],
  },
  {
    key: "notes",
    label: "Notes",
    group: "profile",
    description: "Additional notes or remarks",
    synonyms: ["notes", "note", "remarks", "remark", "comments", "comment"],
  },
];

export const LEAD_IMPORT_FIELDS: ImportFieldDef[] = [
  {
    key: "full_name",
    label: "Lead Name",
    required: true,
    group: "identity",
    description: "Prospect's full name (required)",
    synonyms: [
      "lead name",
      "full name",
      "fullname",
      "name",
      "prospect",
      "prospect name",
      "customer name",
      "enquiry name",
      "student name",
    ],
  },
  {
    key: "phone",
    label: "Mobile Number",
    required: true,
    group: "identity",
    description: "10-digit mobile number (required, used for duplicate detection)",
    synonyms: [
      "mobile",
      "mobile number",
      "mobile no",
      "phone",
      "phone number",
      "phone no",
      "contact",
      "contact number",
      "whatsapp",
      "mob",
    ],
  },
  {
    key: "email",
    label: "Email",
    group: "lead",
    description: "Optional email address",
    synonyms: ["email", "email address", "e-mail", "mail", "email id"],
  },
  {
    key: "interested_service",
    label: "Interested Service",
    group: "lead",
    description: "Plan, course, or service of interest",
    synonyms: [
      "interested service",
      "interested in",
      "interested plan",
      "interest",
      "service",
      "course",
      "plan",
      "enquiry for",
      "program",
    ],
  },
  {
    key: "enquiry_date",
    label: "Enquiry Date",
    group: "lead",
    description: "Date the enquiry was received",
    synonyms: [
      "enquiry date",
      "inquiry date",
      "date",
      "created at",
      "created date",
      "lead date",
      "visited date",
    ],
  },
  {
    key: "status",
    label: "Lead Status",
    group: "lead",
    description: "New, Follow-up, Trial, Converted, or Dropped",
    synonyms: ["lead status", "status", "stage", "lead stage", "pipeline stage"],
  },
  {
    key: "next_followup_date",
    label: "Follow-up Date",
    group: "lead",
    description: "Scheduled next follow-up date",
    synonyms: [
      "follow-up date",
      "followup date",
      "follow up date",
      "next follow-up",
      "next followup",
      "next follow up",
      "callback date",
      "reminder date",
    ],
  },
  {
    key: "source",
    label: "Lead Source",
    group: "lead",
    description: "Walk-in, Instagram, Referral, Google, Flyer, Other, or Excel Import",
    synonyms: ["lead source", "source", "channel", "origin", "how heard", "campaign"],
  },
  {
    key: "notes",
    label: "Notes",
    group: "lead",
    description: "Follow-up notes or enquiry message",
    synonyms: ["notes", "note", "remarks", "remark", "message", "comments", "comment"],
  },
];

export const PAYMENT_IMPORT_FIELDS: ImportFieldDef[] = [
  {
    key: "phone",
    label: "Member Mobile Number",
    required: true,
    group: "identity",
    description: "10-digit mobile matching an existing member in your business",
    synonyms: [
      "mobile",
      "mobile number",
      "phone",
      "phone number",
      "member mobile",
      "member phone",
      "contact",
    ],
  },
  {
    key: "member_code",
    label: "Member ID / Code",
    group: "identity",
    description: "Optional Member ID fallback (e.g. EF-101)",
    synonyms: ["member id", "member code", "code", "id"],
  },
  {
    key: "payment_date",
    label: "Payment Date",
    required: true,
    group: "financial",
    description: "Historical date when payment was received (DD/MM/YYYY or YYYY-MM-DD)",
    synonyms: ["payment date", "paid date", "paid at", "date", "receipt date", "txn date"],
  },
  {
    key: "amount",
    label: "Amount Paid",
    required: true,
    group: "financial",
    description: "Historical payment amount in ₹ (must be > 0)",
    synonyms: ["amount", "amount paid", "paid amount", "paid", "collection", "received", "fee paid"],
  },
  {
    key: "payment_method",
    label: "Payment Method",
    group: "financial",
    description: "Cash, UPI, or Bank/Card (imported online receipts stored as historical manual)",
    synonyms: ["payment method", "payment mode", "mode", "method", "paid via", "channel"],
  },
  {
    key: "transaction_ref",
    label: "Transaction Reference",
    group: "financial",
    description: "Receipt number, UTR, or reference ID",
    synonyms: ["transaction ref", "reference", "ref", "ref no", "receipt no", "utr", "invoice"],
  },
  {
    key: "status",
    label: "Payment Status",
    group: "financial",
    description: "Paid, Partial, or Refunded",
    synonyms: ["payment status", "status"],
  },
  {
    key: "notes",
    label: "Notes",
    group: "financial",
    description: "Optional payment remarks",
    synonyms: ["notes", "note", "remarks", "description", "comments"],
  },
];

export function getImportFieldsForType(type: ImportType): ImportFieldDef[] {
  if (type === "leads") return LEAD_IMPORT_FIELDS;
  if (type === "member_payments") return PAYMENT_IMPORT_FIELDS;
  return MEMBER_IMPORT_FIELDS;
}

const BLOOD_GROUP_SET = new Set<BloodGroup>([
  "A+",
  "A-",
  "B+",
  "B-",
  "AB+",
  "AB-",
  "O+",
  "O-",
]);

function normalizeHeaderKey(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/[^a-z0-9 ]+/g, "")
    .replace(/\s+/g, " ");
}

/**
 * Automatically maps uploaded Excel/CSV column headers to WAIKORA fields using
 * optional saved presets first, followed by exact/fuzzy synonym matching.
 */
export function autoDetectColumnMapping(
  headers: string[],
  type: ImportType,
  savedPreset?: Record<string, string> | null
): Record<string, string> {
  const fields = getImportFieldsForType(type);
  const validFieldKeys = new Set(fields.map((f) => f.key));
  const mapping: Record<string, string> = {};
  const assignedTargets = new Set<string>();

  // 1. Apply saved mapping preset first if headers match
  if (savedPreset) {
    const presetByNorm = new Map<string, string>();
    for (const [hdr, target] of Object.entries(savedPreset)) {
      if (target && validFieldKeys.has(target)) {
        presetByNorm.set(normalizeHeaderKey(hdr), target);
      }
    }
    for (const header of headers) {
      const norm = normalizeHeaderKey(header);
      const savedTarget = presetByNorm.get(norm);
      if (savedTarget && !assignedTargets.has(savedTarget)) {
        mapping[header] = savedTarget;
        assignedTargets.add(savedTarget);
      }
    }
  }

  // 2. Exact synonym match
  for (const header of headers) {
    if (mapping[header]) continue;
    const norm = normalizeHeaderKey(header);
    for (const field of fields) {
      if (assignedTargets.has(field.key)) continue;
      if (field.synonyms.includes(norm) || normalizeHeaderKey(field.label) === norm) {
        mapping[header] = field.key;
        assignedTargets.add(field.key);
        break;
      }
    }
  }

  // 3. Partial contains fallback for common variants (e.g. "Member Mobile No.")
  for (const header of headers) {
    if (mapping[header]) continue;
    const norm = normalizeHeaderKey(header);
    if (!norm) continue;
    for (const field of fields) {
      if (assignedTargets.has(field.key)) continue;
      const matched = field.synonyms.some(
        (syn) => syn.length >= 4 && (norm.includes(syn) || syn.includes(norm))
      );
      if (matched) {
        mapping[header] = field.key;
        assignedTargets.add(field.key);
        break;
      }
    }
  }

  return mapping;
}

export type ImportMobileResult =
  | { ok: true; digits: string }
  | { ok: false; error: string };

/**
 * Normalizes mobile numbers for import: strips spaces, hyphens, parentheses,
 * optional `+91` / `91` (12-digit) / leading `0` (11-digit), detects Excel
 * scientific-notation corruption, and enforces exact 10-digit Indian mobile numbers.
 */
export function normalizeImportMobile(raw: string): ImportMobileResult {
  const trimmed = (raw || "").trim();
  if (!trimmed) {
    return { ok: false, error: "Mobile number is required." };
  }
  if (/^\d+(?:\.\d+)?e\+\d+$/i.test(trimmed)) {
    return {
      ok: false,
      error:
        "Mobile number appears corrupted by Excel scientific notation (e.g. 9.87E+09). Format the column as Text and re-export.",
    };
  }
  // Remove common formatting characters
  let cleaned = trimmed.replace(/[\s().-]+/g, "");
  if (cleaned.startsWith("+91")) {
    cleaned = cleaned.slice(3);
  } else if (cleaned.startsWith("91") && cleaned.length === 12) {
    cleaned = cleaned.slice(2);
  } else if (cleaned.startsWith("0") && cleaned.length === 11) {
    cleaned = cleaned.slice(1);
  }

  if (!/^\d{10}$/.test(cleaned)) {
    const digitCount = cleaned.replace(/\D/g, "").length;
    return {
      ok: false,
      error: `Invalid mobile number "${trimmed}" (found ${digitCount} digits; expected 10-digit Indian mobile number).`,
    };
  }
  return { ok: true, digits: cleaned };
}

/**
 * Extracts normalized 10-digit mobile for comparison against existing records
 * (handles existing seed records stored as "+91 98765 00001").
 */
export function normalizeExistingPhoneKey(raw?: string | null): string {
  if (!raw) return "";
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  return digits;
}

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function buildValidIsoDate(year: number, month: number, day: number): string | null {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  const mm = String(month).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  return `${year}-${mm}-${dd}`;
}

/**
 * Parses common Indian and spreadsheet date formats into canonical `YYYY-MM-DD`.
 * Supports: `YYYY-MM-DD`, `DD/MM/YYYY`, `DD-MM-YYYY`, `DD.MM.YYYY`, `DD MMM YYYY`,
 * `MMM DD, YYYY`, ISO timestamps, and Excel serial numbers.
 */
export function parseImportDate(raw: string): { ok: true; iso: string | null } | { ok: false; error: string } {
  const trimmed = (raw || "").trim();
  if (!trimmed) return { ok: true, iso: null };

  // 1. ISO YYYY-MM-DD or YYYY-MM-DDTHH:mm...
  const isoMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const iso = buildValidIsoDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
    return iso
      ? { ok: true, iso }
      : { ok: false, error: `Invalid calendar date "${trimmed}".` };
  }

  // 2. Excel serial date number (e.g., 46341 -> 2026-11-15)
  if (/^\d{5}(?:\.\d+)?$/.test(trimmed)) {
    const serial = Math.floor(Number(trimmed));
    if (serial >= 25569 && serial <= 73050) {
      const utcMs = Date.UTC(1899, 11, 30) + serial * 86400 * 1000;
      const d = new Date(utcMs);
      const iso = buildValidIsoDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
      if (iso) return { ok: true, iso };
    }
  }

  // 3. DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY (Indian convention: day first)
  const dmyMatch = trimmed.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})$/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    let year = Number(dmyMatch[3]);
    if (year < 100) year += year >= 50 ? 1900 : 2000;
    const iso = buildValidIsoDate(year, month, day);
    return iso
      ? { ok: true, iso }
      : { ok: false, error: `Invalid date "${trimmed}" (use DD/MM/YYYY or YYYY-MM-DD).` };
  }

  // 4. DD MMM YYYY or DD-MMM-YYYY (e.g. "15 Nov 2026")
  const dMonY = trimmed.match(/^(\d{1,2})[\s-]+([A-Za-z]+)[\s,-]+(\d{2,4})$/);
  if (dMonY) {
    const day = Number(dMonY[1]);
    const month = MONTH_MAP[dMonY[2].toLowerCase()];
    let year = Number(dMonY[3]);
    if (year < 100) year += year >= 50 ? 1900 : 2000;
    if (month) {
      const iso = buildValidIsoDate(year, month, day);
      if (iso) return { ok: true, iso };
    }
  }

  // 5. MMM DD, YYYY (e.g. "Nov 15, 2026")
  const monDY = trimmed.match(/^([A-Za-z]+)[\s-]+(\d{1,2}),?[\s-]+(\d{2,4})$/);
  if (monDY) {
    const month = MONTH_MAP[monDY[1].toLowerCase()];
    const day = Number(monDY[2]);
    let year = Number(monDY[3]);
    if (year < 100) year += year >= 50 ? 1900 : 2000;
    if (month) {
      const iso = buildValidIsoDate(year, month, day);
      if (iso) return { ok: true, iso };
    }
  }

  return {
    ok: false,
    error: `Unrecognized date "${trimmed}" (use DD/MM/YYYY or YYYY-MM-DD).`,
  };
}

export function addDaysToIso(isoDate: string, days: number): string {
  const base = new Date(`${isoDate}T00:00:00Z`);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

export function parseImportNumber(
  raw: string
): { ok: true; value: number | null } | { ok: false; error: string } {
  const trimmed = (raw || "").trim();
  if (!trimmed) return { ok: true, value: null };
  // Strip currency symbol, commas, "Rs.", spaces
  const cleaned = trimmed.replace(/[₹,\s]/g, "").replace(/^rs\.?/i, "");
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(cleaned)) {
    return { ok: false, error: `Invalid amount "${trimmed}".` };
  }
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) {
    return { ok: false, error: `Amount "${trimmed}" cannot be negative.` };
  }
  return { ok: true, value: num };
}

export function normalizeGender(raw: string): "male" | "female" | "other" | undefined {
  const v = (raw || "").trim().toLowerCase();
  if (!v) return undefined;
  if (v === "m" || v === "male" || v === "man" || v === "boy") return "male";
  if (v === "f" || v === "female" || v === "woman" || v === "girl") return "female";
  if (v === "other" || v === "non-binary" || v === "prefer not to say") return "other";
  return undefined;
}

export function normalizeBloodGroup(raw: string): BloodGroup | undefined {
  const v = (raw || "").trim().toUpperCase().replace(/\s+/g, "");
  return BLOOD_GROUP_SET.has(v as BloodGroup) ? (v as BloodGroup) : undefined;
}

export function normalizeLeadStatus(raw: string): { status: LeadStatus; warning?: string } {
  const v = (raw || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (!v || v === "new" || v === "open" || v === "inquiry" || v === "enquiry" || v === "fresh") {
    return { status: "new" };
  }
  if (
    v === "follow_up" ||
    v === "followup" ||
    v === "interested" ||
    v === "contacted" ||
    v === "callback" ||
    v === "warm" ||
    v === "hot"
  ) {
    return { status: "follow_up" };
  }
  if (v === "trial" || v === "demo" || v === "visited" || v === "trial_booked") {
    return { status: "trial" };
  }
  if (v === "converted" || v === "joined" || v === "won" || v === "member") {
    return { status: "converted" };
  }
  if (v === "dropped" || v === "lost" || v === "closed" || v === "not_interested" || v === "cold") {
    return { status: "dropped" };
  }
  return {
    status: "new",
    warning: `Unrecognized status "${raw.trim()}" mapped to "New".`,
  };
}

export function normalizeLeadSource(raw: string): { source: LeadSource; noteSuffix?: string } {
  const v = (raw || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (!v) return { source: "excel_import" };
  if (v === "walk_in" || v === "walkin" || v === "direct" || v === "front_desk") {
    return { source: "walk_in" };
  }
  if (v === "instagram" || v === "ig" || v === "insta" || v === "facebook" || v === "social_media") {
    return { source: "instagram" };
  }
  if (v === "referral" || v === "referred" || v === "friend" || v === "member_referral") {
    return { source: "referral" };
  }
  if (v === "google" || v === "google_maps" || v === "google_search" || v === "website") {
    return { source: "google" };
  }
  if (v === "flyer" || v === "banner" || v === "pamphlet" || v === "poster" || v === "hoarding") {
    return { source: "flyer" };
  }
  if (v === "public_enquiry_form" || v === "public_form" || v === "enquiry_form") {
    return { source: "public_enquiry_form" };
  }
  if (v === "excel_import" || v === "csv_import" || v === "import" || v === "excel") {
    return { source: "excel_import" };
  }
  if (v === "other") return { source: "other" };
  return {
    source: "other",
    noteSuffix: `[Imported Source: ${raw.trim()}]`,
  };
}

export function computeMembershipStatusFromDates(
  startDate: string,
  endDate: string,
  gracePeriodDays: number,
  todayIso: string
): { status: MembershipStatus; graceUntilDate: string } {
  const graceUntilDate = addDaysToIso(endDate, Math.max(0, gracePeriodDays));
  if (startDate > todayIso) {
    return { status: "upcoming", graceUntilDate };
  }
  if (endDate < todayIso) {
    if (todayIso <= graceUntilDate) {
      return { status: "grace_period", graceUntilDate };
    }
    return { status: "expired", graceUntilDate };
  }
  const endMs = new Date(`${endDate}T00:00:00Z`).getTime();
  const todayMs = new Date(`${todayIso}T00:00:00Z`).getTime();
  const daysLeft = Math.ceil((endMs - todayMs) / 86400000);
  if (daysLeft <= 7) {
    return { status: "expiring_soon", graceUntilDate };
  }
  return { status: "active", graceUntilDate };
}

/**
 * Prevents Excel / LibreOffice CSV & XLSX formula injection (OWASP recommendation)
 * across leading triggers (=, +, -, @, |, tab, CR, LF) including leading whitespace bypasses.
 */
export function sanitizeSpreadsheetCell(value: unknown): string {
  const str = value === null || value === undefined ? "" : String(value);
  if (/^[\s]*[=+\-@|\t\r\n]/.test(str) && str.trim().length > 0) {
    return `'${str}`;
  }
  return str;
}

export interface ValidatedMemberRow {
  rowNumber: number;
  rawValues: Record<string, string>;
  outcome: "ready" | "error" | "duplicate_in_file" | "duplicate_existing";
  errors: string[];
  warnings: string[];
  duplicateInfo?: {
    kind: "in_file" | "existing_member";
    firstRowNumber?: number;
    existingMemberId?: string;
    existingMemberCode?: string;
    existingMemberName?: string;
    existingMembershipCount?: number;
  };
  parsed?: {
    full_name: string;
    phone: string;
    email?: string;
    date_of_birth?: string;
    gender?: "male" | "female" | "other";
    blood_group?: BloodGroup;
    address?: string;
    city?: string;
    emergency_contact_name?: string;
    emergency_contact_phone?: string;
    member_code?: string;
    join_date: string;
    notes?: string;
    membershipMode: "with_membership" | "profile_only";
    derivedMemberStatus:
      | "active"
      | "upcoming"
      | "expiring_soon"
      | "grace_period"
      | "expired"
      | "inactive";
    membership?: {
      plan_id: string;
      plan_name: string;
      start_date: string;
      end_date: string;
      grace_until_date: string;
      plan_fee: number;
      discount: number;
      final_amount: number;
      paid_amount: number;
      balance_amount: number;
      status: MembershipStatus;
    };
  };
}

export interface ValidatedLeadRow {
  rowNumber: number;
  rawValues: Record<string, string>;
  outcome: "ready" | "error" | "duplicate_in_file" | "duplicate_existing";
  errors: string[];
  warnings: string[];
  duplicateInfo?: {
    kind: "in_file" | "existing_lead";
    firstRowNumber?: number;
    existingLeadId?: string;
    existingLeadName?: string;
    existingLeadStatus?: LeadStatus;
  };
  parsed?: {
    full_name: string;
    phone: string;
    email?: string;
    interested_service?: string;
    interested_plan_id?: string;
    enquiry_date?: string;
    status: LeadStatus;
    next_followup_date?: string;
    source: LeadSource;
    notes?: string;
  };
}

export interface ExistingMemberSummary {
  id: string;
  member_code: string;
  full_name: string;
  phone: string;
  membership_count: number;
  current_membership_id?: string;
  current_plan_name?: string;
}

export interface ExistingLeadSummary {
  id: string;
  full_name: string;
  phone: string;
  status: LeadStatus;
}

export interface ExistingPaymentSummary {
  id: string;
  member_id: string;
  amount: number;
  paid_date: string;
  transaction_ref?: string;
}

export interface ValidatedPaymentRow {
  rowNumber: number;
  rawValues: Record<string, string>;
  outcome: "ready" | "error" | "duplicate_in_file" | "duplicate_existing";
  errors: string[];
  warnings: string[];
  duplicateInfo?: {
    kind: "in_file" | "existing_payment";
    firstRowNumber?: number;
    existingPaymentId?: string;
  };
  parsed?: {
    member_id: string;
    membership_id: string;
    member_name: string;
    plan_name: string;
    phone: string;
    payment_date: string;
    amount: number;
    payment_mode: "cash" | "upi" | "manual";
    transaction_ref?: string;
    status: "paid" | "partial" | "refunded";
    notes?: string;
  };
}

function getMappedFieldValues(
  row: Record<string, string>,
  columnMapping: Record<string, string>,
  appendUnmappedToNotes: boolean
): { fields: Record<string, string>; unmappedSummary: string } {
  const fields: Record<string, string> = {};
  const unmappedParts: string[] = [];

  for (const [header, rawVal] of Object.entries(row)) {
    const val = (rawVal ?? "").trim();
    const target = columnMapping[header];
    if (target && target !== "__ignore__") {
      if (!fields[target] && val) {
        fields[target] = val;
      }
    } else if (appendUnmappedToNotes && val) {
      unmappedParts.push(`${header}: ${val}`);
    }
  }

  return {
    fields,
    unmappedSummary: unmappedParts.join(" | "),
  };
}

export function validateMemberRows(params: {
  rows: Record<string, string>[];
  columnMapping: Record<string, string>;
  plans: MembershipPlan[];
  planResolution?: Record<string, string>; // rawPlanNameLower -> planId | "__profile_only__"
  existingMembers: ExistingMemberSummary[];
  todayIso: string;
  appendUnmappedToNotes?: boolean;
}): {
  results: ValidatedMemberRow[];
  unmatchedPlanLabels: string[];
} {
  const {
    rows,
    columnMapping,
    plans,
    planResolution = {},
    existingMembers,
    todayIso,
    appendUnmappedToNotes = false,
  } = params;

  const planById = new Map(plans.map((p) => [p.id, p]));
  const planByLowerName = new Map(plans.map((p) => [p.name.trim().toLowerCase(), p]));
  const existingByPhone = new Map<string, ExistingMemberSummary>();
  const existingCodes = new Set<string>();
  for (const m of existingMembers) {
    const phoneKey = normalizeExistingPhoneKey(m.phone);
    if (phoneKey) existingByPhone.set(phoneKey, m);
    if (m.member_code) existingCodes.add(m.member_code.trim().toLowerCase());
  }

  const seenPhoneRow = new Map<string, number>();
  const seenCodes = new Set<string>();
  const unmatchedLabelsSet = new Set<string>();
  const results: ValidatedMemberRow[] = [];

  rows.forEach((rawRow, idx) => {
    const rowNumber = idx + 2; // Row 1 = header
    const { fields, unmappedSummary } = getMappedFieldValues(
      rawRow,
      columnMapping,
      appendUnmappedToNotes
    );
    const errors: string[] = [];
    const warnings: string[] = [];

    const fullName = (fields.full_name || "").trim();
    if (!fullName) {
      errors.push("Full Name is required.");
    } else if (fullName.length > 120) {
      errors.push("Full Name exceeds 120 characters.");
    }

    const mobileCheck = normalizeImportMobile(fields.phone || "");
    const normalizedPhone = mobileCheck.ok ? mobileCheck.digits : "";
    if (!mobileCheck.ok) {
      errors.push(mobileCheck.error);
    }

    const email = (fields.email || "").trim().toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.push(`Invalid email address "${fields.email}".`);
    }

    const dobParsed = parseImportDate(fields.date_of_birth || "");
    if (!dobParsed.ok) {
      errors.push(`Date of Birth: ${dobParsed.error}`);
    } else if (dobParsed.iso && dobParsed.iso > todayIso) {
      errors.push(`Date of Birth: ${DOB_FUTURE_ERROR}`);
    }

    const joinParsed = parseImportDate(fields.join_date || "");
    if (!joinParsed.ok) errors.push(`Joining Date: ${joinParsed.error}`);

    const genderRaw = (fields.gender || "").trim();
    const gender = normalizeGender(genderRaw);
    if (genderRaw && !gender) {
      warnings.push(`Unrecognized gender "${genderRaw}" ignored.`);
    }

    const bloodRaw = (fields.blood_group || "").trim();
    const bloodGroup = normalizeBloodGroup(bloodRaw);
    if (bloodRaw && !bloodGroup) {
      warnings.push(`Unrecognized blood group "${bloodRaw}" ignored.`);
    }

    const memberCode = (fields.member_code || "").trim();
    if (memberCode) {
      const codeKey = memberCode.toLowerCase();
      if (existingCodes.has(codeKey) || seenCodes.has(codeKey)) {
        warnings.push(
          `Member ID "${memberCode}" already exists — a fresh unique Member ID will be assigned.`
        );
      } else {
        seenCodes.add(codeKey);
      }
    }

    // Membership fields
    const rawPlanName = (fields.plan_name || "").trim();
    const startParsed = parseImportDate(fields.start_date || "");
    const endParsed = parseImportDate(fields.end_date || "");
    const feeParsed = parseImportNumber(fields.plan_fee || "");
    const discountParsed = parseImportNumber(fields.discount || "");
    const paidParsed = parseImportNumber(fields.paid_amount || "");
    const balanceParsed = parseImportNumber(fields.balance_amount || "");

    if (!startParsed.ok) errors.push(`Membership Start Date: ${startParsed.error}`);
    if (!endParsed.ok) errors.push(`Membership Expiry Date: ${endParsed.error}`);
    if (!feeParsed.ok) errors.push(`Membership Amount: ${feeParsed.error}`);
    if (!discountParsed.ok) errors.push(`Discount: ${discountParsed.error}`);
    if (!paidParsed.ok) errors.push(`Amount Paid: ${paidParsed.error}`);
    if (!balanceParsed.ok) errors.push(`Pending Balance: ${balanceParsed.error}`);

    const hasAnyMembershipData = Boolean(
      rawPlanName ||
        (startParsed.ok && startParsed.iso) ||
        (endParsed.ok && endParsed.iso) ||
        (feeParsed.ok && feeParsed.value !== null) ||
        (paidParsed.ok && paidParsed.value !== null) ||
        (balanceParsed.ok && balanceParsed.value !== null)
    );

    let membershipMode: "with_membership" | "profile_only" = "profile_only";
    let membershipRecord: NonNullable<ValidatedMemberRow["parsed"]>["membership"];
    let derivedMemberStatus: NonNullable<ValidatedMemberRow["parsed"]>["derivedMemberStatus"] =
      "inactive";

    if (hasAnyMembershipData) {
      const planKey = rawPlanName.toLowerCase();
      const resolvedId = planResolution[planKey] ?? planResolution[rawPlanName];

      if (resolvedId === "__profile_only__") {
        membershipMode = "profile_only";
        warnings.push("Imported as Profile-Only per your plan mapping selection.");
      } else {
        const matchedPlan =
          (resolvedId ? planById.get(resolvedId) : undefined) ||
          (planKey ? planByLowerName.get(planKey) : undefined);

        if (!matchedPlan) {
          if (rawPlanName) {
            unmatchedLabelsSet.add(rawPlanName);
            errors.push(
              `Membership plan "${rawPlanName}" does not match an existing plan. Map it in Step 2 or choose Profile-Only.`
            );
          } else {
            unmatchedLabelsSet.add("(Blank Plan)");
            errors.push(
              "Membership dates/amounts were provided without a Membership Plan. Map a plan in Step 2 or leave membership columns empty."
            );
          }
        } else {
          // Validate start/expiry dates — NEVER silently fabricate active memberships for missing dates!
          let startDate = startParsed.ok ? startParsed.iso : null;
          let endDate = endParsed.ok ? endParsed.iso : null;

          if (!startDate && !endDate) {
            errors.push(
              "Membership Start Date or Expiry Date is required when importing a membership (active memberships are never invented automatically)."
            );
          } else {
            if (!endDate && startDate) {
              endDate = addDaysToIso(startDate, matchedPlan.duration_days);
              warnings.push(
                `Expiry Date calculated from Start Date + ${matchedPlan.duration_days} days (${endDate}).`
              );
            } else if (!startDate && endDate) {
              startDate = addDaysToIso(endDate, -matchedPlan.duration_days);
              warnings.push(
                `Start Date estimated as ${startDate} from Expiry Date - ${matchedPlan.duration_days} days.`
              );
            }

            if (startDate && endDate && endDate < startDate) {
              errors.push(
                `Membership Expiry Date (${endDate}) cannot be earlier than Start Date (${startDate}).`
              );
            } else if (startDate && endDate) {
              // Financial integrity calculation
              const planFee =
                feeParsed.ok && feeParsed.value !== null ? feeParsed.value : matchedPlan.price;
              if (feeParsed.ok && feeParsed.value === null) {
                warnings.push(`Membership Amount defaulted to plan price (₹${matchedPlan.price}).`);
              }

              const discount = discountParsed.ok && discountParsed.value !== null ? discountParsed.value : 0;
              if (discount > planFee) {
                errors.push(`Discount (₹${discount}) cannot exceed Membership Amount (₹${planFee}).`);
              }

              const finalAmount = Math.max(0, planFee - discount);
              const rawPaid = paidParsed.ok ? paidParsed.value : null;
              const rawBal = balanceParsed.ok ? balanceParsed.value : null;

              let paidAmount = 0;
              let balanceAmount = finalAmount;

              if (rawPaid !== null && rawBal !== null) {
                if (Math.abs(rawPaid + rawBal - finalAmount) > 1) {
                  errors.push(
                    `Financial mismatch: Amount (₹${planFee}) - Discount (₹${discount}) = ₹${finalAmount}, but Paid (₹${rawPaid}) + Pending Balance (₹${rawBal}) = ₹${rawPaid + rawBal}.`
                  );
                } else {
                  paidAmount = rawPaid;
                  balanceAmount = rawBal;
                }
              } else if (rawPaid !== null) {
                if (rawPaid > finalAmount + 1) {
                  errors.push(
                    `Amount Paid (₹${rawPaid}) exceeds net membership fee (₹${finalAmount}).`
                  );
                } else {
                  paidAmount = rawPaid;
                  balanceAmount = Math.max(0, finalAmount - paidAmount);
                }
              } else if (rawBal !== null) {
                if (rawBal > finalAmount + 1) {
                  errors.push(
                    `Pending Balance (₹${rawBal}) exceeds net membership fee (₹${finalAmount}).`
                  );
                } else {
                  balanceAmount = rawBal;
                  paidAmount = Math.max(0, finalAmount - balanceAmount);
                }
              } else {
                paidAmount = 0;
                balanceAmount = finalAmount;
                warnings.push(
                  `No Amount Paid or Pending Balance supplied — recording ₹0 historical paid and ₹${finalAmount} pending.`
                );
              }

              const { status: computedStatus, graceUntilDate } = computeMembershipStatusFromDates(
                startDate,
                endDate,
                0,
                todayIso
              );

              const fileStatusRaw = (fields.membership_status || "").trim();
              if (fileStatusRaw) {
                const normFileStatus = fileStatusRaw.toLowerCase().replace(/[\s-]+/g, "_");
                if (normFileStatus !== computedStatus) {
                  warnings.push(
                    `File status "${fileStatusRaw}" differs from dates (${computedStatus.replace(/_/g, " ")}); date-based status applied.`
                  );
                }
              }

              membershipMode = "with_membership";
              derivedMemberStatus =
                computedStatus === "renewed" || computedStatus === "paused"
                  ? "expired"
                  : computedStatus;
              membershipRecord = {
                plan_id: matchedPlan.id,
                plan_name: matchedPlan.name,
                start_date: startDate,
                end_date: endDate,
                grace_until_date: graceUntilDate,
                plan_fee: planFee,
                discount,
                final_amount: finalAmount,
                paid_amount: paidAmount,
                balance_amount: balanceAmount,
                status: computedStatus,
              };
            }
          }
        }
      }
    } else {
      warnings.push("Profile-only row (no plan or membership dates — will NOT create an active membership).");
    }

    // Build combined notes safely without discarding unmapped data if requested
    const baseNote = (fields.notes || "").trim();
    const combinedNotes = [baseNote, unmappedSummary].filter(Boolean).join(" | ") || undefined;

    // Duplicate detection (only if phone itself is valid)
    let outcome: ValidatedMemberRow["outcome"] = errors.length > 0 ? "error" : "ready";
    let duplicateInfo: ValidatedMemberRow["duplicateInfo"];

    if (errors.length === 0 && normalizedPhone) {
      const firstRow = seenPhoneRow.get(normalizedPhone);
      if (firstRow !== undefined) {
        outcome = "duplicate_in_file";
        duplicateInfo = {
          kind: "in_file",
          firstRowNumber: firstRow,
        };
      } else {
        seenPhoneRow.set(normalizedPhone, rowNumber);
        const existing = existingByPhone.get(normalizedPhone);
        if (existing) {
          outcome = "duplicate_existing";
          duplicateInfo = {
            kind: "existing_member",
            existingMemberId: existing.id,
            existingMemberCode: existing.member_code,
            existingMemberName: existing.full_name,
            existingMembershipCount: existing.membership_count,
          };
        }
      }
    }

    const resolvedJoinDate =
      (joinParsed.ok && joinParsed.iso) || membershipRecord?.start_date || todayIso;

    results.push({
      rowNumber,
      rawValues: rawRow,
      outcome,
      errors,
      warnings,
      duplicateInfo,
      parsed:
        errors.length === 0
          ? {
              full_name: fullName,
              phone: normalizedPhone,
              email: email || undefined,
              date_of_birth: dobParsed.ok ? dobParsed.iso || undefined : undefined,
              gender,
              blood_group: bloodGroup,
              address: (fields.address || "").trim() || undefined,
              city: (fields.city || "").trim() || undefined,
              emergency_contact_name: (fields.emergency_contact_name || "").trim() || undefined,
              emergency_contact_phone: (fields.emergency_contact_phone || "").trim() || undefined,
              member_code:
                memberCode && !existingCodes.has(memberCode.toLowerCase())
                  ? memberCode
                  : undefined,
              join_date: resolvedJoinDate,
              notes: combinedNotes,
              membershipMode,
              derivedMemberStatus,
              membership: membershipRecord,
            }
          : undefined,
    });
  });

  return {
    results,
    unmatchedPlanLabels: Array.from(unmatchedLabelsSet),
  };
}

export function validateLeadRows(params: {
  rows: Record<string, string>[];
  columnMapping: Record<string, string>;
  plans: MembershipPlan[];
  existingLeads: ExistingLeadSummary[];
  appendUnmappedToNotes?: boolean;
}): {
  results: ValidatedLeadRow[];
} {
  const {
    rows,
    columnMapping,
    plans,
    existingLeads,
    appendUnmappedToNotes = false,
  } = params;

  const planByLowerName = new Map(plans.map((p) => [p.name.trim().toLowerCase(), p]));
  const existingByPhone = new Map<string, ExistingLeadSummary>();
  for (const l of existingLeads) {
    const phoneKey = normalizeExistingPhoneKey(l.phone);
    if (phoneKey) existingByPhone.set(phoneKey, l);
  }

  const seenPhoneRow = new Map<string, number>();
  const results: ValidatedLeadRow[] = [];

  rows.forEach((rawRow, idx) => {
    const rowNumber = idx + 2;
    const { fields, unmappedSummary } = getMappedFieldValues(
      rawRow,
      columnMapping,
      appendUnmappedToNotes
    );
    const errors: string[] = [];
    const warnings: string[] = [];

    const fullName = (fields.full_name || "").trim();
    if (!fullName) {
      errors.push("Lead Name is required.");
    } else if (fullName.length > 120) {
      errors.push("Lead Name exceeds 120 characters.");
    }

    const mobileCheck = normalizeImportMobile(fields.phone || "");
    const normalizedPhone = mobileCheck.ok ? mobileCheck.digits : "";
    if (!mobileCheck.ok) {
      errors.push(mobileCheck.error);
    }

    const email = (fields.email || "").trim().toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.push(`Invalid email address "${fields.email}".`);
    }

    const enquiryParsed = parseImportDate(fields.enquiry_date || "");
    if (!enquiryParsed.ok) errors.push(`Enquiry Date: ${enquiryParsed.error}`);

    const followupParsed = parseImportDate(fields.next_followup_date || "");
    if (!followupParsed.ok) errors.push(`Follow-up Date: ${followupParsed.error}`);

    const { status, warning: statusWarn } = normalizeLeadStatus(fields.status || "");
    if (statusWarn) warnings.push(statusWarn);

    const { source, noteSuffix } = normalizeLeadSource(fields.source || "");
    if (noteSuffix) {
      warnings.push(`Lead source "${fields.source}" stored under "Other" with original label preserved in notes.`);
    }

    const interestedService = (fields.interested_service || "").trim();
    const matchedPlan = interestedService
      ? planByLowerName.get(interestedService.toLowerCase())
      : undefined;

    const baseNote = (fields.notes || "").trim();
    const combinedNotes = [baseNote, noteSuffix, unmappedSummary].filter(Boolean).join(" | ") || undefined;

    let outcome: ValidatedLeadRow["outcome"] = errors.length > 0 ? "error" : "ready";
    let duplicateInfo: ValidatedLeadRow["duplicateInfo"];

    if (errors.length === 0 && normalizedPhone) {
      const firstRow = seenPhoneRow.get(normalizedPhone);
      if (firstRow !== undefined) {
        outcome = "duplicate_in_file";
        duplicateInfo = {
          kind: "in_file",
          firstRowNumber: firstRow,
        };
      } else {
        seenPhoneRow.set(normalizedPhone, rowNumber);
        const existing = existingByPhone.get(normalizedPhone);
        if (existing) {
          outcome = "duplicate_existing";
          duplicateInfo = {
            kind: "existing_lead",
            existingLeadId: existing.id,
            existingLeadName: existing.full_name,
            existingLeadStatus: existing.status,
          };
        }
      }
    }

    results.push({
      rowNumber,
      rawValues: rawRow,
      outcome,
      errors,
      warnings,
      duplicateInfo,
      parsed:
        errors.length === 0
          ? {
              full_name: fullName,
              phone: normalizedPhone,
              email: email || undefined,
              interested_service: interestedService || undefined,
              interested_plan_id: matchedPlan?.id,
              enquiry_date: enquiryParsed.ok ? enquiryParsed.iso || undefined : undefined,
              status,
              next_followup_date: followupParsed.ok
                ? followupParsed.iso
                  ? `${followupParsed.iso}T10:00:00Z`
                  : undefined
                : undefined,
              source,
              notes: combinedNotes,
            }
          : undefined,
    });
  });

  return { results };
}

export function validatePaymentRows(params: {
  rows: Record<string, string>[];
  columnMapping: Record<string, string>;
  existingMembers: ExistingMemberSummary[];
  existingPayments: ExistingPaymentSummary[];
  appendUnmappedToNotes?: boolean;
}): {
  results: ValidatedPaymentRow[];
} {
  const {
    rows,
    columnMapping,
    existingMembers,
    existingPayments,
    appendUnmappedToNotes = false,
  } = params;

  const memberByPhone = new Map<string, ExistingMemberSummary>();
  const memberByCode = new Map<string, ExistingMemberSummary>();
  for (const m of existingMembers) {
    const pk = normalizeExistingPhoneKey(m.phone);
    if (pk) memberByPhone.set(pk, m);
    if (m.member_code) memberByCode.set(m.member_code.trim().toLowerCase(), m);
  }

  const existingPaySig = new Map<string, string>();
  for (const p of existingPayments) {
    const sig = `${p.member_id}|${(p.paid_date || "").slice(0, 10)}|${Math.round(p.amount * 100)}|${(p.transaction_ref || "").trim().toLowerCase()}`;
    existingPaySig.set(sig, p.id);
  }

  const seenFileSig = new Map<string, number>();
  const results: ValidatedPaymentRow[] = [];

  rows.forEach((rawRow, idx) => {
    const rowNumber = idx + 2;
    const { fields, unmappedSummary } = getMappedFieldValues(
      rawRow,
      columnMapping,
      appendUnmappedToNotes
    );
    const errors: string[] = [];
    const warnings: string[] = [];

    // Match member by normalized mobile or Member Code
    let matchedMember: ExistingMemberSummary | undefined;
    const rawPhone = (fields.phone || "").trim();
    const rawCode = (fields.member_code || "").trim();
    let normalizedPhone = "";

    if (rawPhone) {
      const mc = normalizeImportMobile(rawPhone);
      if (mc.ok) {
        normalizedPhone = mc.digits;
        matchedMember = memberByPhone.get(mc.digits);
      } else if (!rawCode) {
        errors.push(mc.error);
      }
    }
    if (!matchedMember && rawCode) {
      matchedMember = memberByCode.get(rawCode.toLowerCase());
      if (matchedMember) normalizedPhone = normalizeExistingPhoneKey(matchedMember.phone);
    }
    if (!matchedMember && errors.length === 0) {
      errors.push(
        `No existing member found for "${rawPhone || rawCode}". Import Members first before importing historical payments.`
      );
    }

    const dateParsed = parseImportDate(fields.payment_date || "");
    if (!dateParsed.ok) {
      errors.push(`Payment Date: ${dateParsed.error}`);
    } else if (!dateParsed.iso) {
      errors.push("Payment Date is required.");
    }

    const amtParsed = parseImportNumber(fields.amount || "");
    if (!amtParsed.ok) {
      errors.push(`Amount: ${amtParsed.error}`);
    } else if (amtParsed.value === null || amtParsed.value <= 0) {
      errors.push("Amount Paid must be greater than 0.");
    }

    // Never represent imported records as newly verified Razorpay gateway transactions
    const modeRaw = (fields.payment_method || "").trim().toLowerCase();
    let paymentMode: "cash" | "upi" | "manual" = "manual";
    let modeNoteSuffix = "";
    if (!modeRaw || modeRaw.includes("bank") || modeRaw.includes("card") || modeRaw.includes("neft") || modeRaw === "manual") {
      paymentMode = "manual";
    } else if (modeRaw.includes("cash")) {
      paymentMode = "cash";
    } else if (modeRaw.includes("upi") || modeRaw.includes("gpay") || modeRaw.includes("phonepe") || modeRaw.includes("paytm")) {
      paymentMode = "upi";
    } else if (modeRaw.includes("razorpay") || modeRaw.includes("online") || modeRaw.includes("gateway")) {
      paymentMode = "manual";
      modeNoteSuffix = `[Imported Historical Online: ${fields.payment_method}]`;
      warnings.push(
        `Imported "${fields.payment_method}" stored as historical manual entry (never represented as a live WAIKORA gateway settlement).`
      );
    } else {
      paymentMode = "manual";
      modeNoteSuffix = `[Imported Method: ${fields.payment_method}]`;
    }

    const statusRaw = (fields.status || "").trim().toLowerCase();
    let payStatus: "paid" | "partial" | "refunded" = "paid";
    if (statusRaw === "partial") payStatus = "partial";
    else if (statusRaw === "refunded" || statusRaw === "refund") payStatus = "refunded";
    else if (statusRaw && statusRaw !== "paid" && statusRaw !== "completed" && statusRaw !== "success") {
      warnings.push(`Unrecognized status "${fields.status}" mapped to "Paid".`);
    }

    const txRef = (fields.transaction_ref || "").trim();
    const baseNotes = (fields.notes || "").trim();
    const combinedNotes =
      [baseNotes, modeNoteSuffix, unmappedSummary].filter(Boolean).join(" | ") ||
      "Imported historical payment record";

    let outcome: ValidatedPaymentRow["outcome"] = errors.length > 0 ? "error" : "ready";
    let duplicateInfo: ValidatedPaymentRow["duplicateInfo"];

    if (errors.length === 0 && matchedMember && dateParsed.ok && dateParsed.iso && amtParsed.ok && amtParsed.value) {
      const sig = `${matchedMember.id}|${dateParsed.iso}|${Math.round(amtParsed.value * 100)}|${txRef.toLowerCase()}`;
      const firstRow = seenFileSig.get(sig);
      if (firstRow !== undefined) {
        outcome = "duplicate_in_file";
        duplicateInfo = { kind: "in_file", firstRowNumber: firstRow };
      } else {
        seenFileSig.set(sig, rowNumber);
        const existingId = existingPaySig.get(sig);
        if (existingId) {
          outcome = "duplicate_existing";
          duplicateInfo = { kind: "existing_payment", existingPaymentId: existingId };
        }
      }
    }

    results.push({
      rowNumber,
      rawValues: rawRow,
      outcome,
      errors,
      warnings,
      duplicateInfo,
      parsed:
        errors.length === 0 && matchedMember && dateParsed.ok && dateParsed.iso && amtParsed.ok && amtParsed.value
          ? {
              member_id: matchedMember.id,
              membership_id: matchedMember.current_membership_id || `hist-ms-${matchedMember.id}`,
              member_name: matchedMember.full_name,
              plan_name: matchedMember.current_plan_name || "Imported Historical",
              phone: normalizedPhone,
              payment_date: dateParsed.iso,
              amount: amtParsed.value,
              payment_mode: paymentMode,
              transaction_ref: txRef || undefined,
              status: payStatus,
              notes: combinedNotes,
            }
          : undefined,
    });
  });

  return { results };
}
