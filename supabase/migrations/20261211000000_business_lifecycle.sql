-- WAIKORA Business Lifecycle Management
-- Additive migration: preserves existing account and subscription semantics.

ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS account_lifecycle_status TEXT NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_by TEXT,
  ADD COLUMN IF NOT EXISTS deletion_reason TEXT,
  ADD COLUMN IF NOT EXISTS previous_account_status TEXT,
  ADD COLUMN IF NOT EXISTS previous_subscription_status TEXT,
  ADD COLUMN IF NOT EXISTS previous_feature_configuration JSONB,
  ADD COLUMN IF NOT EXISTS restored_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS restored_by TEXT;

ALTER TABLE public.businesses DROP CONSTRAINT IF EXISTS businesses_lifecycle_status_check;
ALTER TABLE public.businesses ADD CONSTRAINT businesses_lifecycle_status_check
  CHECK (account_lifecycle_status IN ('active', 'suspended', 'archived'));

CREATE INDEX IF NOT EXISTS businesses_lifecycle_status_idx
  ON public.businesses(account_lifecycle_status, deleted_at DESC);

CREATE TABLE IF NOT EXISTS public.platform_business_lifecycle_audit (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  business_id UUID,
  business_name TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('soft_delete', 'restore', 'hard_delete_requested', 'hard_delete_completed', 'hard_delete_failed')),
  reason TEXT NOT NULL,
  actor_user_id UUID,
  actor_name TEXT NOT NULL,
  permission_used TEXT,
  validation_result JSONB NOT NULL DEFAULT '{}'::jsonb,
  retained_record_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  removed_record_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  removed_file_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.platform_business_lifecycle_audit ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_business_lifecycle_audit_super_admin ON public.platform_business_lifecycle_audit;
CREATE POLICY platform_business_lifecycle_audit_super_admin
  ON public.platform_business_lifecycle_audit
  FOR ALL TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

CREATE OR REPLACE FUNCTION public.business_access_is_active()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.businesses b
    WHERE b.id = public.current_business_id()
      AND b.account_lifecycle_status = 'active'
      AND b.account_status = 'active'
      AND b.subscription_status IN ('active', 'trialing', 'past_due')
      AND b.subscription_start_date <= CURRENT_DATE
      AND (b.subscription_end_date IS NULL OR b.subscription_end_date >= CURRENT_DATE)
  )
$$;
