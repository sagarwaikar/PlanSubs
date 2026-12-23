-- Additive migration: Central System Announcement Banner (Super Admin -> Business Admin)
-- Safe for existing production data: creates two new tables only.

CREATE TABLE IF NOT EXISTS `system_announcements` (
  `id` CHAR(36) NOT NULL,
  `title` VARCHAR(160) NOT NULL,
  `message` TEXT NOT NULL,
  `announcement_type` VARCHAR(32) NOT NULL DEFAULT 'information',
  `audience_type` VARCHAR(24) NOT NULL DEFAULT 'all',
  `target_business_ids` JSON NULL,
  `starts_at` DATETIME(3) NULL,
  `ends_at` DATETIME(3) NULL,
  `status` VARCHAR(24) NOT NULL DEFAULT 'draft',
  `created_by_user_id` VARCHAR(64) NULL,
  `created_by_name` VARCHAR(160) NOT NULL DEFAULT 'Super Admin',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `system_announcements_status_starts_at_ends_at_idx` (`status`, `starts_at`, `ends_at`),
  INDEX `system_announcements_created_at_idx` (`created_at`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `system_announcement_dismissals` (
  `id` CHAR(36) NOT NULL,
  `announcement_id` CHAR(36) NOT NULL,
  `user_id` VARCHAR(64) NOT NULL,
  `announcement_updated_at` DATETIME(3) NOT NULL,
  `dismissed_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `system_announcement_dismissals_announcement_id_user_id_key` (`announcement_id`, `user_id`),
  INDEX `system_announcement_dismissals_user_id_idx` (`user_id`),
  CONSTRAINT `system_announcement_dismissals_announcement_id_fkey`
    FOREIGN KEY (`announcement_id`) REFERENCES `system_announcements`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
