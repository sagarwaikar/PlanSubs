-- Additive migration: Optional Public Website & Super Admin-Controlled Business Username
-- Preserves all existing business records, leads, and Enquiry Form Only defaults.
-- Rollback: DROP INDEX `businesses_public_username_key` ON `businesses`; ALTER TABLE `businesses` DROP COLUMN `public_website_enabled`, DROP COLUMN `public_username`, DROP COLUMN `public_website_published`, DROP COLUMN `public_page_mode`, DROP COLUMN `public_website_config`;

ALTER TABLE `businesses`
  ADD COLUMN `public_website_enabled` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `public_username` VARCHAR(64) NULL,
  ADD COLUMN `public_website_published` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `public_page_mode` VARCHAR(24) NOT NULL DEFAULT 'enquiry_only',
  ADD COLUMN `public_website_config` JSON NULL;

CREATE UNIQUE INDEX `businesses_public_username_key` ON `businesses`(`public_username`);
