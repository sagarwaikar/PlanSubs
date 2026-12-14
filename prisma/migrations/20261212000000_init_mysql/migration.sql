-- CreateTable
CREATE TABLE `users` (
    `id` CHAR(36) NOT NULL,
    `username` VARCHAR(64) NOT NULL,
    `email` VARCHAR(191) NOT NULL,
    `password_hash` VARCHAR(255) NOT NULL,
    `full_name` VARCHAR(160) NOT NULL,
    `phone` VARCHAR(32) NULL,
    `role` ENUM('super_admin', 'business_admin') NOT NULL DEFAULT 'business_admin',
    `business_id` CHAR(36) NULL,
    `active_admin_business_id` CHAR(36) NULL,
    `last_login_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `users_username_key`(`username`),
    UNIQUE INDEX `users_email_key`(`email`),
    UNIQUE INDEX `users_active_admin_business_id_key`(`active_admin_business_id`),
    INDEX `users_business_id_idx`(`business_id`),
    INDEX `users_role_idx`(`role`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sessions` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `token_hash` CHAR(64) NOT NULL,
    `remember_me` BOOLEAN NOT NULL DEFAULT false,
    `expires_at` DATETIME(3) NOT NULL,
    `revoked_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `sessions_token_hash_key`(`token_hash`),
    INDEX `sessions_user_id_revoked_at_idx`(`user_id`, `revoked_at`),
    INDEX `sessions_expires_at_idx`(`expires_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `password_reset_tokens` (
    `id` CHAR(36) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `token_hash` CHAR(64) NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `used_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `password_reset_tokens_token_hash_key`(`token_hash`),
    INDEX `password_reset_tokens_user_id_used_at_idx`(`user_id`, `used_at`),
    INDEX `password_reset_tokens_expires_at_idx`(`expires_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `rate_limits` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `scope` VARCHAR(40) NOT NULL,
    `rate_key` VARCHAR(128) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `rate_limits_scope_rate_key_created_at_idx`(`scope`, `rate_key`, `created_at`),
    INDEX `rate_limits_created_at_idx`(`created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `businesses` (
    `id` CHAR(36) NOT NULL,
    `business_code` VARCHAR(64) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `owner_name` VARCHAR(160) NOT NULL,
    `category` VARCHAR(32) NOT NULL,
    `phone` VARCHAR(32) NOT NULL,
    `email` VARCHAR(191) NULL,
    `address` TEXT NULL,
    `upi_id` VARCHAR(128) NOT NULL DEFAULT '',
    `upi_name` VARCHAR(160) NOT NULL DEFAULT '',
    `upi_qr_url` LONGTEXT NULL,
    `status` VARCHAR(24) NOT NULL DEFAULT 'active',
    `account_status` VARCHAR(24) NOT NULL DEFAULT 'active',
    `account_lifecycle_status` VARCHAR(24) NOT NULL DEFAULT 'active',
    `currency` VARCHAR(10) NOT NULL DEFAULT 'INR',
    `timezone` VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
    `subscription_plan` VARCHAR(120) NOT NULL DEFAULT 'Starter',
    `subscription_start_date` DATE NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `subscription_end_date` DATE NULL,
    `subscription_status` VARCHAR(24) NOT NULL DEFAULT 'active',
    `member_limit_override` INTEGER NULL,
    `public_enquiry_slug` VARCHAR(128) NULL,
    `public_enquiry_enabled` BOOLEAN NOT NULL DEFAULT false,
    `business_description` TEXT NULL,
    `logo_url` LONGTEXT NULL,
    `public_phone_enabled` BOOLEAN NOT NULL DEFAULT false,
    `public_email_enabled` BOOLEAN NOT NULL DEFAULT false,
    `public_enquiry_options` JSON NULL,
    `brand_theme` JSON NULL,
    `instagram_url` VARCHAR(500) NULL,
    `facebook_url` VARCHAR(500) NULL,
    `google_business_url` VARCHAR(500) NULL,
    `attendance_enabled` BOOLEAN NOT NULL DEFAULT true,
    `qr_attendance_enabled` BOOLEAN NOT NULL DEFAULT false,
    `manual_attendance_enabled` BOOLEAN NOT NULL DEFAULT true,
    `attendance_qr_token` VARCHAR(128) NULL,
    `attendance_latitude` DECIMAL(9, 6) NULL,
    `attendance_longitude` DECIMAL(9, 6) NULL,
    `attendance_location_accuracy_m` DECIMAL(8, 2) NULL,
    `attendance_location_updated_at` DATETIME(3) NULL,
    `attendance_location_address` VARCHAR(500) NULL,
    `membership_pause_enabled` BOOLEAN NOT NULL DEFAULT false,
    `membership_pause_settings` JSON NULL,
    `grace_period_enabled` BOOLEAN NOT NULL DEFAULT false,
    `grace_period_enabled_at` DATETIME(3) NULL,
    `grace_period_days` INTEGER NOT NULL DEFAULT 3,
    `leads_management_enabled` BOOLEAN NOT NULL DEFAULT true,
    `deleted_at` DATETIME(3) NULL,
    `deleted_by` VARCHAR(160) NULL,
    `deletion_reason` TEXT NULL,
    `previous_account_status` VARCHAR(24) NULL,
    `previous_subscription_status` VARCHAR(24) NULL,
    `previous_feature_configuration` JSON NULL,
    `restored_at` DATETIME(3) NULL,
    `restored_by` VARCHAR(160) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `businesses_business_code_key`(`business_code`),
    UNIQUE INDEX `businesses_public_enquiry_slug_key`(`public_enquiry_slug`),
    UNIQUE INDEX `businesses_attendance_qr_token_key`(`attendance_qr_token`),
    INDEX `businesses_account_lifecycle_status_idx`(`account_lifecycle_status`),
    INDEX `businesses_account_status_subscription_status_idx`(`account_status`, `subscription_status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `platform_settings` (
    `key` VARCHAR(120) NOT NULL,
    `value` JSON NOT NULL,
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `platform_business_lifecycle_audit` (
    `id` CHAR(36) NOT NULL,
    `business_id` CHAR(36) NULL,
    `business_name` VARCHAR(191) NOT NULL,
    `action` VARCHAR(40) NOT NULL,
    `reason` TEXT NOT NULL,
    `actor_user_id` CHAR(36) NULL,
    `actor_name` VARCHAR(160) NOT NULL,
    `permission_used` VARCHAR(64) NULL,
    `validation_result` JSON NULL,
    `retained_record_summary` JSON NULL,
    `removed_record_summary` JSON NULL,
    `removed_file_summary` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `platform_business_lifecycle_audit_business_id_created_at_idx`(`business_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `saas_plans` (
    `id` CHAR(36) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `price` DECIMAL(10, 2) NOT NULL,
    `billing_cycle` VARCHAR(32) NOT NULL,
    `custom_cycle_label` VARCHAR(64) NULL,
    `duration_days` INTEGER NOT NULL DEFAULT 30,
    `max_members` INTEGER NULL,
    `max_staff` INTEGER NOT NULL DEFAULT 5,
    `is_popular` BOOLEAN NOT NULL DEFAULT false,
    `features` JSON NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `saas_plans_name_idx`(`name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `saas_subscriptions` (
    `id` CHAR(36) NOT NULL,
    `business_id` CHAR(36) NOT NULL,
    `saas_plan_id` CHAR(36) NOT NULL,
    `plan_name` VARCHAR(120) NULL,
    `start_date` DATE NOT NULL,
    `current_period_end` DATE NOT NULL,
    `billing_amount` DECIMAL(10, 2) NOT NULL,
    `status` VARCHAR(24) NOT NULL DEFAULT 'active',
    `action_type` VARCHAR(24) NOT NULL DEFAULT 'initial',
    `renewed_into_id` CHAR(36) NULL,
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `saas_subscriptions_business_id_current_period_end_status_idx`(`business_id`, `current_period_end`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `saas_payments` (
    `id` CHAR(36) NOT NULL,
    `subscription_id` CHAR(36) NOT NULL,
    `business_id` CHAR(36) NOT NULL,
    `plan_name` VARCHAR(120) NULL,
    `amount` DECIMAL(10, 2) NOT NULL,
    `payment_method` VARCHAR(32) NOT NULL,
    `reference_no` VARCHAR(128) NOT NULL DEFAULT '',
    `invoice_number` VARCHAR(64) NOT NULL,
    `status` VARCHAR(24) NOT NULL DEFAULT 'completed',
    `notes` TEXT NULL,
    `paid_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `saas_payments_invoice_number_key`(`invoice_number`),
    INDEX `saas_payments_business_id_paid_at_idx`(`business_id`, `paid_at`),
    INDEX `saas_payments_status_paid_at_idx`(`status`, `paid_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `membership_plans` (
    `id` CHAR(36) NOT NULL,
    `business_id` CHAR(36) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `duration_days` INTEGER NOT NULL,
    `price` DECIMAL(10, 2) NOT NULL,
    `grace_period_days` INTEGER NOT NULL DEFAULT 3,
    `description` TEXT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `membership_plans_business_id_is_active_idx`(`business_id`, `is_active`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `members` (
    `id` CHAR(36) NOT NULL,
    `business_id` CHAR(36) NOT NULL,
    `member_code` VARCHAR(64) NOT NULL,
    `full_name` VARCHAR(160) NOT NULL,
    `phone` VARCHAR(32) NOT NULL,
    `phone_digits` VARCHAR(24) NOT NULL DEFAULT '',
    `email` VARCHAR(191) NULL,
    `gender` VARCHAR(16) NULL,
    `date_of_birth` DATE NULL,
    `join_date` DATE NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `status` VARCHAR(24) NOT NULL DEFAULT 'active',
    `lifecycle_status` VARCHAR(24) NOT NULL DEFAULT 'active',
    `archived_at` DATETIME(3) NULL,
    `archived_by_name` VARCHAR(160) NULL,
    `photo_url` LONGTEXT NULL,
    `photo_storage_path` VARCHAR(255) NULL,
    `blood_group` VARCHAR(8) NULL,
    `address` TEXT NULL,
    `city` VARCHAR(120) NULL,
    `emergency_contact_name` VARCHAR(160) NULL,
    `emergency_contact_phone` VARCHAR(32) NULL,
    `notes` TEXT NULL,
    `import_job_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `members_business_id_status_idx`(`business_id`, `status`),
    INDEX `members_business_id_lifecycle_status_idx`(`business_id`, `lifecycle_status`),
    INDEX `members_business_id_phone_idx`(`business_id`, `phone`),
    INDEX `members_business_id_phone_digits_idx`(`business_id`, `phone_digits`),
    UNIQUE INDEX `members_business_id_member_code_key`(`business_id`, `member_code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `memberships` (
    `id` CHAR(36) NOT NULL,
    `business_id` CHAR(36) NOT NULL,
    `member_id` CHAR(36) NOT NULL,
    `plan_id` CHAR(36) NOT NULL,
    `start_date` DATE NOT NULL,
    `end_date` DATE NOT NULL,
    `grace_until_date` DATE NOT NULL,
    `plan_fee` DECIMAL(10, 2) NOT NULL,
    `discount` DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    `final_amount` DECIMAL(10, 2) NOT NULL,
    `paid_amount` DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    `balance_amount` DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    `status` VARCHAR(24) NOT NULL DEFAULT 'active',
    `action_type` VARCHAR(24) NULL DEFAULT 'initial',
    `renewed_into_id` CHAR(36) NULL,
    `data_source` VARCHAR(16) NOT NULL DEFAULT 'manual',
    `import_job_id` CHAR(36) NULL,
    `notes` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `memberships_business_id_end_date_status_idx`(`business_id`, `end_date`, `status`),
    INDEX `memberships_member_id_created_at_idx`(`member_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `member_payments` (
    `id` CHAR(36) NOT NULL,
    `business_id` CHAR(36) NOT NULL,
    `membership_id` CHAR(36) NOT NULL,
    `member_id` CHAR(36) NOT NULL,
    `amount` DECIMAL(10, 2) NOT NULL,
    `payment_mode` VARCHAR(24) NOT NULL,
    `transaction_ref` VARCHAR(128) NULL,
    `status` VARCHAR(24) NOT NULL DEFAULT 'paid',
    `data_source` VARCHAR(16) NOT NULL DEFAULT 'manual',
    `import_job_id` CHAR(36) NULL,
    `notes` TEXT NULL,
    `paid_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `member_payments_membership_id_idx`(`membership_id`),
    INDEX `member_payments_business_id_data_source_paid_at_idx`(`business_id`, `data_source`, `paid_at`),
    INDEX `member_payments_member_id_paid_at_idx`(`member_id`, `paid_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `membership_pauses` (
    `id` CHAR(36) NOT NULL,
    `business_id` CHAR(36) NOT NULL,
    `member_id` CHAR(36) NOT NULL,
    `membership_id` CHAR(36) NOT NULL,
    `active_pause_membership_id` CHAR(36) NULL,
    `status` VARCHAR(16) NOT NULL DEFAULT 'paused',
    `pause_start_date` DATE NOT NULL,
    `expected_resume_date` DATE NULL,
    `actual_resume_date` DATE NULL,
    `paused_days` INTEGER NULL,
    `original_end_date` DATE NOT NULL,
    `adjusted_end_date` DATE NULL,
    `original_grace_until_date` DATE NOT NULL,
    `adjusted_grace_until_date` DATE NULL,
    `reason` TEXT NULL,
    `paused_by_user_id` CHAR(36) NULL,
    `paused_by_name` VARCHAR(160) NOT NULL,
    `resumed_by_user_id` CHAR(36) NULL,
    `resumed_by_name` VARCHAR(160) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `resumed_at` DATETIME(3) NULL,

    UNIQUE INDEX `membership_pauses_active_pause_membership_id_key`(`active_pause_membership_id`),
    INDEX `membership_pauses_business_id_member_id_created_at_idx`(`business_id`, `member_id`, `created_at`),
    INDEX `membership_pauses_membership_id_status_idx`(`membership_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `member_followups` (
    `id` CHAR(36) NOT NULL,
    `business_id` CHAR(36) NOT NULL,
    `member_id` CHAR(36) NOT NULL,
    `note` TEXT NOT NULL,
    `followup_date` DATE NULL,
    `status` VARCHAR(16) NOT NULL DEFAULT 'pending',
    `recorded_by_user_id` CHAR(36) NULL,
    `recorded_by_name` VARCHAR(160) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `member_followups_business_id_member_id_idx`(`business_id`, `member_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `leads` (
    `id` CHAR(36) NOT NULL,
    `business_id` CHAR(36) NOT NULL,
    `full_name` VARCHAR(160) NOT NULL,
    `phone` VARCHAR(32) NOT NULL,
    `phone_digits` VARCHAR(24) NOT NULL DEFAULT '',
    `email` VARCHAR(191) NULL,
    `source` VARCHAR(32) NOT NULL DEFAULT 'walk_in',
    `status` VARCHAR(24) NOT NULL DEFAULT 'new',
    `interested_plan_id` CHAR(36) NULL,
    `interested_service` VARCHAR(160) NULL,
    `next_followup_date` DATETIME(3) NULL,
    `latest_enquiry_at` DATETIME(3) NULL,
    `converted_member_id` CHAR(36) NULL,
    `notes` TEXT NULL,
    `import_job_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `leads_business_id_status_idx`(`business_id`, `status`),
    INDEX `leads_business_id_phone_digits_idx`(`business_id`, `phone_digits`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `public_enquiry_submissions` (
    `id` CHAR(36) NOT NULL,
    `business_id` CHAR(36) NOT NULL,
    `lead_id` CHAR(36) NOT NULL,
    `full_name` VARCHAR(160) NOT NULL,
    `phone` VARCHAR(32) NOT NULL,
    `email` VARCHAR(191) NULL,
    `interested_service` VARCHAR(160) NULL,
    `message` TEXT NULL,
    `consent_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `submitted_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `public_enquiry_submissions_business_id_submitted_at_idx`(`business_id`, `submitted_at`),
    INDEX `public_enquiry_submissions_lead_id_submitted_at_idx`(`lead_id`, `submitted_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `message_templates` (
    `id` CHAR(36) NOT NULL,
    `business_id` CHAR(36) NOT NULL,
    `template_key` VARCHAR(64) NOT NULL,
    `title` VARCHAR(160) NOT NULL,
    `content` TEXT NOT NULL,
    `is_default` BOOLEAN NOT NULL DEFAULT false,

    UNIQUE INDEX `message_templates_business_id_template_key_key`(`business_id`, `template_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `member_attendance` (
    `id` CHAR(36) NOT NULL,
    `business_id` CHAR(36) NOT NULL,
    `member_id` CHAR(36) NOT NULL,
    `attendance_date` DATE NOT NULL,
    `check_in_time` DATETIME(3) NULL,
    `check_out_time` DATETIME(3) NULL,
    `status` VARCHAR(16) NOT NULL DEFAULT 'present',
    `source` VARCHAR(16) NOT NULL DEFAULT 'manual',
    `gps_verification_status` VARCHAR(24) NULL,
    `gps_distance_m` DECIMAL(10, 2) NULL,
    `gps_accuracy_m` DECIMAL(8, 2) NULL,
    `gps_verified_at` DATETIME(3) NULL,
    `notes` TEXT NULL,
    `recorded_by_user_id` CHAR(36) NULL,
    `recorded_by_name` VARCHAR(160) NOT NULL,
    `updated_by_user_id` CHAR(36) NULL,
    `updated_by_name` VARCHAR(160) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `member_attendance_business_id_attendance_date_idx`(`business_id`, `attendance_date`),
    INDEX `member_attendance_member_id_attendance_date_idx`(`member_id`, `attendance_date`),
    INDEX `member_attendance_business_id_status_attendance_date_idx`(`business_id`, `status`, `attendance_date`),
    UNIQUE INDEX `member_attendance_business_id_member_id_attendance_date_key`(`business_id`, `member_id`, `attendance_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `member_attendance_audit_logs` (
    `id` CHAR(36) NOT NULL,
    `business_id` CHAR(36) NOT NULL,
    `attendance_id` CHAR(36) NOT NULL,
    `member_id` CHAR(36) NOT NULL,
    `action` VARCHAR(24) NOT NULL,
    `previous_status` VARCHAR(16) NULL,
    `new_status` VARCHAR(16) NOT NULL,
    `previous_check_in_time` DATETIME(3) NULL,
    `new_check_in_time` DATETIME(3) NULL,
    `previous_check_out_time` DATETIME(3) NULL,
    `new_check_out_time` DATETIME(3) NULL,
    `reason` TEXT NULL,
    `performed_by_user_id` CHAR(36) NULL,
    `performed_by_name` VARCHAR(160) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `member_attendance_audit_logs_business_id_member_id_idx`(`business_id`, `member_id`),
    INDEX `member_attendance_audit_logs_attendance_id_idx`(`attendance_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `business_location_audit` (
    `id` CHAR(36) NOT NULL,
    `business_id` CHAR(36) NOT NULL,
    `actor_user_id` CHAR(36) NULL,
    `actor_name` VARCHAR(160) NOT NULL,
    `previous_latitude` DECIMAL(9, 6) NULL,
    `previous_longitude` DECIMAL(9, 6) NULL,
    `new_latitude` DECIMAL(9, 6) NOT NULL,
    `new_longitude` DECIMAL(9, 6) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `business_location_audit_business_id_created_at_idx`(`business_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `activity_logs` (
    `id` CHAR(36) NOT NULL,
    `business_id` CHAR(36) NULL,
    `user_name` VARCHAR(160) NOT NULL,
    `entity_type` VARCHAR(48) NOT NULL,
    `entity_id` CHAR(36) NOT NULL,
    `action` VARCHAR(120) NOT NULL,
    `description` TEXT NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `activity_logs_business_id_created_at_idx`(`business_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `import_jobs` (
    `id` CHAR(36) NOT NULL,
    `business_id` CHAR(36) NOT NULL,
    `import_type` VARCHAR(32) NOT NULL,
    `file_name` VARCHAR(255) NOT NULL,
    `file_size_bytes` INTEGER NOT NULL DEFAULT 0,
    `status` VARCHAR(32) NOT NULL DEFAULT 'processing',
    `duplicate_mode` VARCHAR(32) NOT NULL DEFAULT 'skip',
    `idempotency_key` VARCHAR(128) NOT NULL,
    `total_rows` INTEGER NOT NULL DEFAULT 0,
    `valid_rows` INTEGER NOT NULL DEFAULT 0,
    `imported_rows` INTEGER NOT NULL DEFAULT 0,
    `updated_rows` INTEGER NOT NULL DEFAULT 0,
    `skipped_rows` INTEGER NOT NULL DEFAULT 0,
    `failed_rows` INTEGER NOT NULL DEFAULT 0,
    `column_mapping` JSON NULL,
    `error_report` JSON NULL,
    `imported_by_user_id` CHAR(36) NULL,
    `imported_by_name` VARCHAR(160) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `completed_at` DATETIME(3) NULL,

    INDEX `import_jobs_business_id_created_at_idx`(`business_id`, `created_at`),
    INDEX `import_jobs_business_id_import_type_created_at_idx`(`business_id`, `import_type`, `created_at`),
    UNIQUE INDEX `import_jobs_business_id_idempotency_key_key`(`business_id`, `idempotency_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `export_logs` (
    `id` CHAR(36) NOT NULL,
    `scope` VARCHAR(24) NOT NULL,
    `business_id` CHAR(36) NULL,
    `module` VARCHAR(48) NOT NULL,
    `report_name` VARCHAR(191) NOT NULL,
    `file_name` VARCHAR(255) NOT NULL,
    `file_format` VARCHAR(16) NOT NULL,
    `record_count` INTEGER NOT NULL DEFAULT 0,
    `filters_applied` JSON NULL,
    `exported_by_user_id` CHAR(36) NULL,
    `exported_by_name` VARCHAR(160) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `export_logs_business_id_created_at_idx`(`business_id`, `created_at`),
    INDEX `export_logs_scope_created_at_idx`(`scope`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notifications` (
    `id` CHAR(36) NOT NULL,
    `recipient_role` VARCHAR(24) NOT NULL,
    `business_id` CHAR(36) NULL,
    `business_scope_key` VARCHAR(36) NOT NULL,
    `event_type` VARCHAR(48) NOT NULL,
    `severity` VARCHAR(16) NOT NULL DEFAULT 'info',
    `title` VARCHAR(160) NOT NULL,
    `message` TEXT NOT NULL,
    `action_url` VARCHAR(255) NOT NULL,
    `entity_type` VARCHAR(48) NULL,
    `entity_id` CHAR(36) NULL,
    `dedupe_key` VARCHAR(191) NULL,
    `metadata` JSON NULL,
    `is_read` BOOLEAN NOT NULL DEFAULT false,
    `read_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `notifications_recipient_role_business_id_created_at_idx`(`recipient_role`, `business_id`, `created_at`),
    INDEX `notifications_recipient_role_business_id_is_read_created_at_idx`(`recipient_role`, `business_id`, `is_read`, `created_at`),
    UNIQUE INDEX `notifications_recipient_role_business_scope_key_dedupe_key_key`(`recipient_role`, `business_scope_key`, `dedupe_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `users` ADD CONSTRAINT `users_business_id_fkey` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sessions` ADD CONSTRAINT `sessions_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `password_reset_tokens` ADD CONSTRAINT `password_reset_tokens_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `saas_subscriptions` ADD CONSTRAINT `saas_subscriptions_business_id_fkey` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `saas_subscriptions` ADD CONSTRAINT `saas_subscriptions_saas_plan_id_fkey` FOREIGN KEY (`saas_plan_id`) REFERENCES `saas_plans`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `saas_subscriptions` ADD CONSTRAINT `saas_subscriptions_renewed_into_id_fkey` FOREIGN KEY (`renewed_into_id`) REFERENCES `saas_subscriptions`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `saas_payments` ADD CONSTRAINT `saas_payments_subscription_id_fkey` FOREIGN KEY (`subscription_id`) REFERENCES `saas_subscriptions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `saas_payments` ADD CONSTRAINT `saas_payments_business_id_fkey` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `membership_plans` ADD CONSTRAINT `membership_plans_business_id_fkey` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `members` ADD CONSTRAINT `members_business_id_fkey` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `members` ADD CONSTRAINT `members_import_job_id_fkey` FOREIGN KEY (`import_job_id`) REFERENCES `import_jobs`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `memberships` ADD CONSTRAINT `memberships_business_id_fkey` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `memberships` ADD CONSTRAINT `memberships_member_id_fkey` FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `memberships` ADD CONSTRAINT `memberships_plan_id_fkey` FOREIGN KEY (`plan_id`) REFERENCES `membership_plans`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `memberships` ADD CONSTRAINT `memberships_renewed_into_id_fkey` FOREIGN KEY (`renewed_into_id`) REFERENCES `memberships`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `memberships` ADD CONSTRAINT `memberships_import_job_id_fkey` FOREIGN KEY (`import_job_id`) REFERENCES `import_jobs`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `member_payments` ADD CONSTRAINT `member_payments_business_id_fkey` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `member_payments` ADD CONSTRAINT `member_payments_membership_id_fkey` FOREIGN KEY (`membership_id`) REFERENCES `memberships`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `member_payments` ADD CONSTRAINT `member_payments_member_id_fkey` FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `member_payments` ADD CONSTRAINT `member_payments_import_job_id_fkey` FOREIGN KEY (`import_job_id`) REFERENCES `import_jobs`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `membership_pauses` ADD CONSTRAINT `membership_pauses_business_id_fkey` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `membership_pauses` ADD CONSTRAINT `membership_pauses_member_id_fkey` FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `membership_pauses` ADD CONSTRAINT `membership_pauses_membership_id_fkey` FOREIGN KEY (`membership_id`) REFERENCES `memberships`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `membership_pauses` ADD CONSTRAINT `membership_pauses_paused_by_user_id_fkey` FOREIGN KEY (`paused_by_user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `membership_pauses` ADD CONSTRAINT `membership_pauses_resumed_by_user_id_fkey` FOREIGN KEY (`resumed_by_user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `member_followups` ADD CONSTRAINT `member_followups_business_id_fkey` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `member_followups` ADD CONSTRAINT `member_followups_member_id_fkey` FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `member_followups` ADD CONSTRAINT `member_followups_recorded_by_user_id_fkey` FOREIGN KEY (`recorded_by_user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `leads` ADD CONSTRAINT `leads_business_id_fkey` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `leads` ADD CONSTRAINT `leads_interested_plan_id_fkey` FOREIGN KEY (`interested_plan_id`) REFERENCES `membership_plans`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `leads` ADD CONSTRAINT `leads_converted_member_id_fkey` FOREIGN KEY (`converted_member_id`) REFERENCES `members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `leads` ADD CONSTRAINT `leads_import_job_id_fkey` FOREIGN KEY (`import_job_id`) REFERENCES `import_jobs`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `public_enquiry_submissions` ADD CONSTRAINT `public_enquiry_submissions_business_id_fkey` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `public_enquiry_submissions` ADD CONSTRAINT `public_enquiry_submissions_lead_id_fkey` FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `message_templates` ADD CONSTRAINT `message_templates_business_id_fkey` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `member_attendance` ADD CONSTRAINT `member_attendance_business_id_fkey` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `member_attendance` ADD CONSTRAINT `member_attendance_member_id_fkey` FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `member_attendance` ADD CONSTRAINT `member_attendance_recorded_by_user_id_fkey` FOREIGN KEY (`recorded_by_user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `member_attendance` ADD CONSTRAINT `member_attendance_updated_by_user_id_fkey` FOREIGN KEY (`updated_by_user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `member_attendance_audit_logs` ADD CONSTRAINT `member_attendance_audit_logs_business_id_fkey` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `member_attendance_audit_logs` ADD CONSTRAINT `member_attendance_audit_logs_attendance_id_fkey` FOREIGN KEY (`attendance_id`) REFERENCES `member_attendance`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `member_attendance_audit_logs` ADD CONSTRAINT `member_attendance_audit_logs_member_id_fkey` FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `member_attendance_audit_logs` ADD CONSTRAINT `member_attendance_audit_logs_performed_by_user_id_fkey` FOREIGN KEY (`performed_by_user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `business_location_audit` ADD CONSTRAINT `business_location_audit_business_id_fkey` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `business_location_audit` ADD CONSTRAINT `business_location_audit_actor_user_id_fkey` FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `activity_logs` ADD CONSTRAINT `activity_logs_business_id_fkey` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `import_jobs` ADD CONSTRAINT `import_jobs_business_id_fkey` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `import_jobs` ADD CONSTRAINT `import_jobs_imported_by_user_id_fkey` FOREIGN KEY (`imported_by_user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `export_logs` ADD CONSTRAINT `export_logs_business_id_fkey` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `export_logs` ADD CONSTRAINT `export_logs_exported_by_user_id_fkey` FOREIGN KEY (`exported_by_user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_business_id_fkey` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

