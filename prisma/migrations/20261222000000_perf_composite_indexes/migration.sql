-- Additive performance indexes for large (5,000+ member) tenant workloads
CREATE INDEX `members_business_id_lifecycle_status_created_at_idx`
  ON `members`(`business_id`, `lifecycle_status`, `created_at`);

CREATE INDEX `members_business_id_full_name_idx`
  ON `members`(`business_id`, `full_name`);

CREATE INDEX `member_payments_business_id_paid_at_idx`
  ON `member_payments`(`business_id`, `paid_at`);
