export type UserRole = "super_admin" | "business_admin";
export type BusinessLifecycleStatus = "active" | "suspended" | "archived";

export type BusinessCategory =
  | "gym"
  | "coaching"
  | "library"
  | "yoga"
  | "dance"
  | "sports"
  | "other";

export interface BrandThemeConfig {
  preset: string;
  primary: string;
  primaryHover: string;
  secondary: string;
  accent: string;
  sidebar: string;
  mode: "default" | "preset" | "logo" | "custom";
}

export interface Business {
  id: string;
  name: string;
  category: BusinessCategory;
  phone: string;
  email: string;
  address: string;
  business_description?: string;
  logo_url?: string;
  instagram_url?: string;
  facebook_url?: string;
  google_business_url?: string;
  brand_theme?: BrandThemeConfig;
  upi_id: string; // e.g. elitefitness@oksbi
  upi_name: string;
  upi_qr_url?: string;
  payment_options?: {
    upi_enabled: boolean;
    cash_enabled: boolean;
    card_enabled: boolean;
    bank_transfer_enabled: boolean;
  };
  status: "active" | "trial" | "past_due" | "suspended";
  account_lifecycle_status?: BusinessLifecycleStatus;
  currency: string;
  timezone?: string; // IANA timezone, defaults to Asia/Kolkata
  attendance_enabled?: boolean; // Super Admin master toggle for Attendance
  qr_attendance_enabled?: boolean; // Super Admin toggle for QR Attendance
  manual_attendance_enabled?: boolean; // Super Admin toggle for Manual Attendance
  attendance_qr_token?: string; // Opaque per-business QR token
  attendance_latitude?: number | null;
  attendance_longitude?: number | null;
  attendance_location_accuracy_m?: number | null;
  attendance_location_updated_at?: string | null;
  attendance_location_address?: string | null;
  member_limit_override?: number | null;
  member_capacity?: MemberCapacitySummary;
  membership_pause_enabled?: boolean; // Super Admin availability switch
  membership_pause_settings?: MembershipPauseSettings;
  grace_period_enabled?: boolean; // Super Admin availability switch
  grace_period_enabled_at?: string | null; // Activation boundary for future membership cycles
  grace_period_days?: number; // Business Admin setting for future membership cycles
  leads_management_enabled?: boolean; // Super Admin availability switch
  public_enquiry_feature_enabled?: boolean; // Super Admin sub-feature switch under Leads Management
  public_website_enabled?: boolean; // Super Admin central Feature Access switch for Public Website
  public_username?: string | null; // Super Admin-exclusively controlled public URL username
  public_website_published?: boolean; // Business Admin publish toggle (default false)
  public_page_mode?: "enquiry_only" | "full_website"; // Business Admin page mode (default enquiry_only)
  created_at: string;
  // SaaS plan details for Super Admin view
  current_plan_name?: string;
  subscription_end_date?: string;
  total_members_count?: number;
}

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  phone: string;
  role: UserRole;
  business_id?: string;
  created_at: string;
}

export interface MembershipPlan {
  id: string;
  business_id: string;
  name: string;
  duration_days: number; // e.g. 30, 90, 180, 365
  price: number;
  grace_period_days: number; // Legacy plan value retained for imported history
  description?: string;
  is_active: boolean;
  created_at: string;
}

export type MembershipStatus = "active" | "upcoming" | "expiring_soon" | "grace_period" | "expired" | "renewed" | "paused";

export interface MembershipPauseSettings {
  enabled: boolean;
  max_days_per_pause: number;
  max_total_days_per_membership: number;
  max_pauses_per_membership: number;
  reason_required: boolean;
}

export interface MembershipPause {
  id: string;
  business_id: string;
  member_id: string;
  membership_id: string;
  status: "paused" | "resumed";
  pause_start_date: string;
  expected_resume_date?: string | null;
  actual_resume_date?: string | null;
  paused_days?: number | null;
  original_end_date: string;
  adjusted_end_date?: string | null;
  original_grace_until_date: string;
  adjusted_grace_until_date?: string | null;
  reason?: string | null;
  paused_by_name: string;
  resumed_by_name?: string | null;
  created_at: string;
  resumed_at?: string | null;
}

export type BloodGroup = "A+" | "A-" | "B+" | "B-" | "AB+" | "AB-" | "O+" | "O-";

export interface Member {
  id: string;
  business_id: string;
  member_code: string; // e.g. MEM-101
  full_name: string;
  phone: string;
  email?: string;
  photo_url?: string;
  photo_storage_path?: string;
  gender?: "male" | "female" | "other";
  date_of_birth?: string;
  blood_group?: BloodGroup;
  address?: string;
  city?: string;
  emergency_contact_name?: string;
  emergency_contact_phone?: string;
  join_date: string;
  status: "active" | "upcoming" | "expiring_soon" | "grace_period" | "expired" | "inactive" | "paused";
  lifecycle_status?: "active" | "archived";
  archived_at?: string | null;
  archived_by_name?: string | null;
  notes?: string;
  import_job_id?: string;
  created_at: string;
  updated_at?: string;
  // Current active/latest membership details for quick display
  current_membership?: Membership;
}

export interface Membership {
  id: string;
  business_id: string;
  member_id: string;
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
  action_type?: "initial" | "renewal" | "plan_change" | "extension";
  data_source?: "manual" | "import";
  import_job_id?: string;
  renewal_date?: string;
  notes?: string;
  created_at: string;
  renewed_into_id?: string;
}

export type PaymentMode = "cash" | "upi" | "manual" | "other" | "razorpay";

export interface MemberPayment {
  id: string;
  business_id: string;
  membership_id: string;
  member_id: string;
  member_name?: string;
  plan_name?: string;
  amount: number;
  payment_mode: PaymentMode;
  transaction_ref?: string;
  status: "paid" | "partial" | "refunded";
  data_source?: "manual" | "import";
  import_job_id?: string;
  notes?: string;
  paid_at: string;
}

export type LeadStatus = "new" | "follow_up" | "trial" | "converted" | "dropped";

export type LeadSource =
  | "walk_in"
  | "instagram"
  | "referral"
  | "google"
  | "flyer"
  | "other"
  | "public_website"
  | "public_enquiry_form"
  | "excel_import";

export interface Lead {
  id: string;
  business_id: string;
  full_name: string;
  phone: string;
  email?: string;
  source: LeadSource;
  status: LeadStatus;
  interested_plan_id?: string;
  interested_service?: string;
  latest_enquiry_at?: string;
  next_followup_date?: string;
  converted_member_id?: string;
  notes?: string;
  import_job_id?: string;
  created_at: string;
}

export interface MessageTemplate {
  id: string;
  business_id: string;
  template_key: "renewal_reminder" | "payment_receipt" | "lead_welcome" | "grace_alert" | "custom";
  title: string;
  content: string; // supports tokens: {member_name}, {plan_name}, {expiry_date}, {pending_amount}, {business_name}, {upi_id}
  is_default: boolean;
}

export interface ActivityLog {
  id: string;
  business_id?: string;
  user_name: string;
  entity_type: "member" | "membership" | "payment" | "renewal" | "lead" | "plan" | "business" | "business_lifecycle" | "saas" | "attendance" | "followup" | "import";
  entity_id: string;
  member_id?: string;
  action: string;
  description: string;
  created_at: string;
}

export type AttendanceStatus = "present" | "late" | "absent" | "leave";

export interface MemberAttendance {
  id: string;
  business_id: string;
  member_id: string;
  member_name?: string;
  member_code?: string;
  attendance_date: string; // YYYY-MM-DD in business timezone
  check_in_time: string | null; // ISO timestamp
  check_out_time: string | null; // ISO timestamp
  status: AttendanceStatus;
  source: "manual" | "qr";
  gps_verification_status?: "verified" | null;
  gps_distance_m?: number | null;
  gps_accuracy_m?: number | null;
  gps_verified_at?: string | null;
  notes?: string | null;
  recorded_by_user_id?: string | null;
  recorded_by_name: string;
  updated_by_user_id?: string | null;
  updated_by_name?: string | null;
  created_at: string;
  updated_at: string;
}

export interface AttendanceAuditLog {
  id: string;
  business_id: string;
  attendance_id: string;
  member_id: string;
  action: "check_in" | "check_out" | "manual_entry" | "correction";
  previous_status?: AttendanceStatus | null;
  new_status: AttendanceStatus;
  previous_check_in_time?: string | null;
  new_check_in_time?: string | null;
  previous_check_out_time?: string | null;
  new_check_out_time?: string | null;
  reason?: string | null;
  performed_by_user_id?: string | null;
  performed_by_name: string;
  created_at: string;
}

export interface MemberFollowup {
  id: string;
  business_id: string;
  member_id: string;
  note: string;
  followup_date?: string; // YYYY-MM-DD
  status: "pending" | "completed";
  recorded_by_name: string;
  created_at: string;
  updated_at?: string;
}

export interface BusinessMemberSnapshot {
  members: Member[];
  memberships: Membership[];
  membershipPauses: MembershipPause[];
  payments: MemberPayment[];
  plans: MembershipPlan[];
  memberFollowups: MemberFollowup[];
  logs: ActivityLog[];
  templates?: MessageTemplate[];
  capacity?: MemberCapacitySummary;
}

export type MemberCapacityStatus =
  | "ok"
  | "warning_80"
  | "upgrade_90"
  | "limit_reached"
  | "exceeded"
  | "unlimited"
  | "unavailable";

export interface MemberCapacitySummary {
  member_count: number | null;
  member_limit: number | null;
  is_unlimited: boolean;
  limit_source: "override" | "plan" | "unlimited" | "unavailable";
  plan_limit: number | null;
  override_limit: number | null;
  usage_percent: number | null;
  remaining: number | null;
  status: MemberCapacityStatus;
  can_add_members: boolean;
}

// -------------------------------------------------------------
// SUPER ADMIN SPECIFIC TYPES (Strict Separation from Member data)
// -------------------------------------------------------------

export type SaaSBillingCycle = "monthly" | "quarterly" | "half_yearly" | "annual" | "custom";

export interface SaaSPlan {
  id: string;
  name: string; // Starter, Growth, Pro
  price: number;
  billing_cycle: SaaSBillingCycle;
  custom_cycle_label?: string;
  duration_days?: number;
  max_members: number | null; // null = Unlimited
  max_staff?: number;
  is_popular?: boolean;
  is_active?: boolean;
  features: string[];
}

export interface SaaSSubscription {
  id: string;
  business_id: string;
  business_name: string;
  plan_id: string;
  plan_name: string;
  start_date: string;
  current_period_end: string;
  billing_amount: number;
  status: "active" | "trialing" | "past_due" | "expired" | "renewed" | "cancelled";
  action_type?: "initial" | "renewal" | "plan_change";
  renewed_into_id?: string | null;
  notes?: string;
  created_at: string;
}

export interface SaaSPayment {
  id: string;
  subscription_id: string;
  business_id: string;
  business_name: string;
  plan_name?: string;
  amount: number;
  payment_method: "upi" | "bank_transfer" | "razorpay" | "cash";
  reference_no: string;
  status: "completed" | "pending" | "failed";
  notes?: string;
  paid_at: string;
  invoice_number: string;
}

export interface PlatformGlobalFeatures {
  attendance_enabled: boolean;
  qr_attendance_enabled: boolean;
  manual_attendance_enabled: boolean;
  membership_pause_enabled: boolean;
  grace_period_enabled: boolean;
  leads_management_enabled: boolean;
}

export interface PlatformSettings {
  platform_name: string;
  support_email: string;
  support_phone: string;
  default_currency: string;
  default_timezone: string;
  default_trial_days: number;
  renewal_reminder_days: number;
  renewal_alert_template: string;
  super_admin_name: string;
  super_admin_email: string;
  enforce_strong_passwords: boolean;
  session_timeout_days: number;
  global_features?: PlatformGlobalFeatures;
}

// -------------------------------------------------------------
// EXCEL / CSV IMPORT TYPES
// -------------------------------------------------------------

export type ImportType = "members" | "leads" | "member_payments";
export type ImportDuplicateMode = "skip" | "update_confirmed";

export interface ImportErrorEntry {
  rowNumber: number;
  status: "error" | "duplicate_in_file" | "duplicate_existing" | "skipped";
  reason: string;
  rawValues: Record<string, string>;
}

export interface ImportJobRecord {
  id: string;
  business_id: string;
  import_type: ImportType;
  file_name: string;
  file_size_bytes: number;
  status: "processing" | "completed" | "completed_with_errors" | "failed";
  duplicate_mode: ImportDuplicateMode;
  idempotency_key: string;
  total_rows: number;
  valid_rows: number;
  imported_rows: number;
  updated_rows: number;
  skipped_rows: number;
  failed_rows: number;
  column_mapping: Record<string, string>;
  error_report: ImportErrorEntry[];
  imported_by_user_id?: string | null;
  imported_by_name: string;
  created_at: string;
  completed_at?: string | null;
}

// -------------------------------------------------------------
// COMMON EXPORT ENGINE & EXPORT HISTORY TYPES
// -------------------------------------------------------------

export type ExportFormat = "xlsx" | "csv";
export type ExportScope = "business" | "platform";

export type BusinessExportModule =
  | "members"
  | "leads"
  | "memberships"
  | "renewals"
  | "member_payments"
  | "pending_balances"
  | "attendance"
  | "business_reports";

export type PlatformExportModule =
  | "businesses"
  | "saas_payments"
  | "saas_subscriptions"
  | "platform_reports";

export type ExportModule = BusinessExportModule | PlatformExportModule;

export interface ExportLogRecord {
  id: string;
  scope: ExportScope;
  business_id?: string | null;
  module: ExportModule;
  report_name: string;
  file_name: string;
  file_format: ExportFormat;
  record_count: number;
  filters_applied: Record<string, string | number | boolean | null>;
  exported_by_user_id?: string | null;
  exported_by_name: string;
  created_at: string;
}

// -------------------------------------------------------------
// PLATFORM & BUSINESS NOTIFICATIONS
// -------------------------------------------------------------

export type NotificationRecipientRole = "super_admin" | "business_admin";

export type BusinessNotificationType =
  | "membership_expiring_soon"
  | "membership_expired"
  | "pending_payment"
  | "new_lead"
  | "payment_recorded";

export type SuperAdminNotificationType =
  | "new_business_registered"
  | "subscription_expiring_soon"
  | "subscription_expired"
  | "subscription_payment_received"
  | "business_suspended"
  | "platform_alert";

export type NotificationEventType =
  | BusinessNotificationType
  | SuperAdminNotificationType;

export type NotificationSeverity = "info" | "warning" | "success" | "danger";

export interface AppNotification {
  id: string;
  recipient_role: NotificationRecipientRole;
  business_id: string | null;
  event_type: NotificationEventType;
  severity: NotificationSeverity;
  title: string;
  message: string;
  action_url: string;
  entity_type?: string | null;
  entity_id?: string | null;
  dedupe_key?: string | null;
  metadata?: Record<string, string | number | boolean | null>;
  is_read: boolean;
  read_at?: string | null;
  created_at: string;
}
