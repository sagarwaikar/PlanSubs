-- ==============================================================================
-- WAIKORA — MEMBER & LEAD EXCEL/CSV IMPORT HISTORY & PROVENANCE
-- ==============================================================================
-- Non-destructive additive migration:
-- 1. Adds 'excel_import' as an allowed lead source (preserving all existing sources).
-- 2. Creates tenant-isolated public.import_jobs table with RLS & idempotency key.
-- 3. Adds nullable provenance columns on members, memberships, and leads so
--    imported historical membership/payment snapshots are always distinguishable
--    from live WAIKORA-collected payments.
-- 4. Adds normalized-phone indexes for fast per-business duplicate detection.

-- 1. ALLOW 'excel_import' ON LEADS.SOURCE
ALTER TABLE public.leads DROP CONSTRAINT IF EXISTS leads_source_check;
ALTER TABLE public.leads ADD CONSTRAINT leads_source_check CHECK (
  source IN (
    'walk_in',
    'instagram',
    'referral',
    'google',
    'flyer',
    'other',
    'public_enquiry_form',
    'excel_import'
  )
);

-- 2. IMPORT JOBS / HISTORY TABLE
CREATE TABLE IF NOT EXISTS public.import_jobs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  import_type TEXT NOT NULL CHECK (import_type IN ('members', 'leads')),
  file_name TEXT NOT NULL,
  file_size_bytes INT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'processing'
    CHECK (status IN ('processing', 'completed', 'completed_with_errors', 'failed')),
  duplicate_mode TEXT NOT NULL DEFAULT 'skip'
    CHECK (duplicate_mode IN ('skip', 'update_confirmed')),
  idempotency_key TEXT NOT NULL,
  total_rows INT NOT NULL DEFAULT 0,
  valid_rows INT NOT NULL DEFAULT 0,
  imported_rows INT NOT NULL DEFAULT 0,
  updated_rows INT NOT NULL DEFAULT 0,
  skipped_rows INT NOT NULL DEFAULT 0,
  failed_rows INT NOT NULL DEFAULT 0,
  column_mapping JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_report JSONB NOT NULL DEFAULT '[]'::jsonb,
  imported_by_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  imported_by_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  CONSTRAINT unique_business_import_idempotency UNIQUE (business_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_import_jobs_business_created
  ON public.import_jobs (business_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_import_jobs_business_type_created
  ON public.import_jobs (business_id, import_type, created_at DESC);

-- 3. PROVENANCE COLUMNS ON EXISTING TABLES (NON-DESTRUCTIVE)
ALTER TABLE public.members
  ADD COLUMN IF NOT EXISTS import_job_id UUID REFERENCES public.import_jobs(id) ON DELETE SET NULL;

ALTER TABLE public.memberships
  ADD COLUMN IF NOT EXISTS import_job_id UUID REFERENCES public.import_jobs(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS data_source TEXT NOT NULL DEFAULT 'manual'
    CHECK (data_source IN ('manual', 'import')),
  ADD COLUMN IF NOT EXISTS notes TEXT;

ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS import_job_id UUID REFERENCES public.import_jobs(id) ON DELETE SET NULL;

-- 4. NORMALIZED PHONE INDEXES FOR TENANT-SCOPED DUPLICATE DETECTION
CREATE INDEX IF NOT EXISTS idx_members_business_phone_norm
  ON public.members (business_id, regexp_replace(phone, '[^0-9]', '', 'g'));

CREATE INDEX IF NOT EXISTS idx_leads_business_phone_norm
  ON public.leads (business_id, regexp_replace(phone, '[^0-9]', '', 'g'));

-- 5. ROW LEVEL SECURITY ON IMPORT_JOBS
ALTER TABLE public.import_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS import_jobs_tenant_select ON public.import_jobs;
CREATE POLICY import_jobs_tenant_select ON public.import_jobs
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR (business_id = public.current_business_id() AND public.business_access_is_active())
  );

DROP POLICY IF EXISTS import_jobs_tenant_insert ON public.import_jobs;
CREATE POLICY import_jobs_tenant_insert ON public.import_jobs
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_super_admin()
    OR (business_id = public.current_business_id() AND public.business_access_is_active())
  );

DROP POLICY IF EXISTS import_jobs_tenant_update ON public.import_jobs;
CREATE POLICY import_jobs_tenant_update ON public.import_jobs
  FOR UPDATE TO authenticated
  USING (
    public.is_super_admin()
    OR (business_id = public.current_business_id() AND public.business_access_is_active())
  )
  WITH CHECK (
    public.is_super_admin()
    OR (business_id = public.current_business_id() AND public.business_access_is_active())
  );
