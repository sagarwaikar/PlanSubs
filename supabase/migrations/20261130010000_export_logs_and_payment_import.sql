-- ==============================================================================
-- WAIKORA — UNIFIED EXPORT HISTORY & CONTROLLED HISTORICAL PAYMENT IMPORT
-- ==============================================================================
-- Non-destructive additive migration:
-- 1. Creates public.export_logs for Business Admin & Super Admin export auditing.
-- 2. Adds data_source & import_job_id provenance columns on member_payments so
--    imported historical payments are strictly isolated from live WAIKORA receipts.
-- 3. Expands import_jobs.import_type to support 'member_payments'.

-- 1. UNIFIED EXPORT LOGS (BUSINESS + PLATFORM)
CREATE TABLE IF NOT EXISTS public.export_logs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  scope TEXT NOT NULL CHECK (scope IN ('business', 'platform')),
  business_id UUID REFERENCES public.businesses(id) ON DELETE CASCADE,
  module TEXT NOT NULL,
  report_name TEXT NOT NULL,
  file_name TEXT NOT NULL,
  file_format TEXT NOT NULL CHECK (file_format IN ('xlsx', 'csv')),
  record_count INT NOT NULL DEFAULT 0,
  filters_applied JSONB NOT NULL DEFAULT '{}'::jsonb,
  exported_by_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  exported_by_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT export_logs_scope_business_check CHECK (
    (scope = 'business' AND business_id IS NOT NULL)
    OR (scope = 'platform' AND business_id IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_export_logs_business_created
  ON public.export_logs (business_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_export_logs_scope_created
  ON public.export_logs (scope, created_at DESC);

ALTER TABLE public.export_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS export_logs_select_policy ON public.export_logs;
CREATE POLICY export_logs_select_policy ON public.export_logs
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR (
      scope = 'business'
      AND business_id = public.current_business_id()
      AND public.business_access_is_active()
    )
  );

DROP POLICY IF EXISTS export_logs_insert_policy ON public.export_logs;
CREATE POLICY export_logs_insert_policy ON public.export_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_super_admin()
    OR (
      scope = 'business'
      AND business_id = public.current_business_id()
      AND public.business_access_is_active()
    )
  );

-- 2. PROVENANCE COLUMNS ON MEMBER_PAYMENTS (FOR CONTROLLED HISTORICAL IMPORT)
ALTER TABLE public.member_payments
  ADD COLUMN IF NOT EXISTS data_source TEXT NOT NULL DEFAULT 'manual'
    CHECK (data_source IN ('manual', 'import')),
  ADD COLUMN IF NOT EXISTS import_job_id UUID REFERENCES public.import_jobs(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_member_payments_business_source
  ON public.member_payments (business_id, data_source, paid_at DESC);

-- 3. EXPAND IMPORT_JOBS.IMPORT_TYPE FOR CONTROLLED HISTORICAL PAYMENT IMPORTS
ALTER TABLE public.import_jobs DROP CONSTRAINT IF EXISTS import_jobs_import_type_check;
ALTER TABLE public.import_jobs ADD CONSTRAINT import_jobs_import_type_check
  CHECK (import_type IN ('members', 'leads', 'member_payments'));
