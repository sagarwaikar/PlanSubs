-- Additive Migration: Branded A5 Payment Receipts, Birthday Reminders, Business Closure Requests & Audit Index
-- Safe for existing MySQL 8 databases (zero destructive drops or data loss).

ALTER TABLE `businesses`
  ADD COLUMN `payment_receipt_enabled` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `receipt_branding` JSON NULL,
  ADD COLUMN `birthday_reminders_enabled` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `birthday_reminders_active` BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX `member_attendance_audit_logs_business_id_created_at_idx`
  ON `member_attendance_audit_logs`(`business_id`, `created_at`);

CREATE TABLE `payment_receipts` (
  `id` CHAR(36) NOT NULL,
  `business_id` CHAR(36) NOT NULL,
  `member_id` CHAR(36) NOT NULL,
  `member_payment_id` CHAR(36) NOT NULL,
  `receipt_number` VARCHAR(64) NOT NULL,
  `snapshot_json` JSON NOT NULL,
  `issued_by_user_id` CHAR(36) NULL,
  `issued_by_name` VARCHAR(160) NOT NULL DEFAULT 'Business Admin',
  `issued_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  UNIQUE INDEX `payment_receipts_member_payment_id_key`(`member_payment_id`),
  UNIQUE INDEX `payment_receipts_business_id_receipt_number_key`(`business_id`, `receipt_number`),
  INDEX `payment_receipts_business_id_issued_at_idx`(`business_id`, `issued_at`),
  INDEX `payment_receipts_member_id_issued_at_idx`(`member_id`, `issued_at`),
  PRIMARY KEY (`id`),
  CONSTRAINT `payment_receipts_business_id_fkey` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `payment_receipts_member_id_fkey` FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `payment_receipts_member_payment_id_fkey` FOREIGN KEY (`member_payment_id`) REFERENCES `member_payments`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `birthday_reminder_logs` (
  `id` CHAR(36) NOT NULL,
  `business_id` CHAR(36) NOT NULL,
  `member_id` CHAR(36) NOT NULL,
  `birthday_date` DATE NOT NULL,
  `status` VARCHAR(24) NOT NULL DEFAULT 'pending',
  `sent_at` DATETIME(3) NULL,
  `dismissed_at` DATETIME(3) NULL,
  `acted_by_user_id` CHAR(36) NULL,
  `acted_by_name` VARCHAR(160) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,

  UNIQUE INDEX `birthday_reminder_logs_business_id_member_id_birthday_date_key`(`business_id`, `member_id`, `birthday_date`),
  INDEX `birthday_reminder_logs_business_id_birthday_date_status_idx`(`business_id`, `birthday_date`, `status`),
  PRIMARY KEY (`id`),
  CONSTRAINT `birthday_reminder_logs_business_id_fkey` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `birthday_reminder_logs_member_id_fkey` FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `business_closure_requests` (
  `id` CHAR(36) NOT NULL,
  `business_id` CHAR(36) NOT NULL,
  `status` VARCHAR(32) NOT NULL DEFAULT 'requested',
  `reason` TEXT NOT NULL,
  `requested_by_user_id` CHAR(36) NULL,
  `requested_by_name` VARCHAR(160) NOT NULL DEFAULT 'Business Admin',
  `export_window_ends_at` DATETIME(3) NULL,
  `scheduled_deletion_at` DATETIME(3) NULL,
  `reviewed_by_user_id` CHAR(36) NULL,
  `reviewed_by_name` VARCHAR(160) NULL,
  `reviewed_at` DATETIME(3) NULL,
  `review_notes` TEXT NULL,
  `export_completed_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,

  INDEX `business_closure_requests_business_id_created_at_idx`(`business_id`, `created_at`),
  INDEX `business_closure_requests_status_created_at_idx`(`status`, `created_at`),
  PRIMARY KEY (`id`),
  CONSTRAINT `business_closure_requests_business_id_fkey` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
