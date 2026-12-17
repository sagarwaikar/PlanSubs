-- ==============================================================================
-- MemSubs — MEMBER PROFILE ENHANCEMENTS & INDIVIDUAL MANUAL ATTENDANCE
-- ==============================================================================
-- Preserves all existing businesses, members, memberships, and payment records.
-- Adds minimal member profile fields, business timezone/attendance preference,
-- tenant-isolated manual attendance table (ready for future QR source),
-- immutable attendance audit logs, and member follow-ups.

-- 1. BUSINESS TIMEZONE & ATTENDANCE CONFIGURATION
ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  ADD COLUMN IF NOT EXISTS attendance_enabled BOOLEAN NOT NULL DEFAULT TRUE;

-- 2. MEMBER PROFILE FIELDS (OPTIONAL, NON-DESTRUCTIVE)
ALTER TABLE public.members
  ADD COLUMN IF NOT EXISTS photo_url TEXT,
  ADD COLUMN IF NOT EXISTS blood_group TEXT CHECK (blood_group IN ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-')),
  ADD COLUMN IF NOT EXISTS address TEXT,
  ADD COLUMN IF NOT EXISTS city TEXT,
  ADD COLUMN IF NOT EXISTS emergency_contact_name TEXT,
  ADD COLUMN IF NOT EXISTS emergency_contact_phone TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- Ensure composite uniqueness on (business_id, id) so child tables can enforce
-- cross-tenant foreign key integrity at the database constraint level.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'members_business_id_id_unique'
      AND conrelid = 'public.members'::regclass
  ) THEN
    ALTER TABLE public.members
      ADD CONSTRAINT members_business_id_id_unique UNIQUE (business_id, id);
  END IF;
END $$;

-- 3. SHARED UPDATED_AT TRIGGER FUNCTION
CREATE OR REPLACE FUNCTION public.set_updated_at_timestamp()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS members_set_updated_at ON public.members;
CREATE TRIGGER members_set_updated_at
  BEFORE UPDATE ON public.members
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at_timestamp();

-- 4. MEMBER ATTENDANCE TABLE
CREATE TABLE IF NOT EXISTS public.member_attendance (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  member_id UUID NOT NULL,
  attendance_date DATE NOT NULL,
  check_in_time TIMESTAMPTZ,
  check_out_time TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'present'
    CHECK (status IN ('present', 'late', 'absent', 'leave')),
  -- Ready for future QR attendance integration without enabling QR now
  source TEXT NOT NULL DEFAULT 'manual'
    CHECK (source IN ('manual', 'qr')),
  notes TEXT,
  recorded_by_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  recorded_by_name TEXT NOT NULL,
  updated_by_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Prevent duplicate attendance records for the same member on the same business-local date
  CONSTRAINT unique_member_attendance_per_day UNIQUE (business_id, member_id, attendance_date),
  -- Prevent cross-business member attendance at the database level
  CONSTRAINT fk_attendance_member_same_business
    FOREIGN KEY (business_id, member_id)
    REFERENCES public.members(business_id, id)
    ON DELETE RESTRICT,
  -- Ensure check-out cannot precede check-in
  CONSTRAINT check_out_after_check_in
    CHECK (check_out_time IS NULL OR check_in_time IS NULL OR check_out_time >= check_in_time)
);

CREATE INDEX IF NOT EXISTS idx_member_attendance_business_date
  ON public.member_attendance(business_id, attendance_date DESC);

CREATE INDEX IF NOT EXISTS idx_member_attendance_member_date
  ON public.member_attendance(business_id, member_id, attendance_date DESC);

CREATE INDEX IF NOT EXISTS idx_member_attendance_business_status_date
  ON public.member_attendance(business_id, status, attendance_date DESC);

DROP TRIGGER IF EXISTS member_attendance_set_updated_at ON public.member_attendance;
CREATE TRIGGER member_attendance_set_updated_at
  BEFORE UPDATE ON public.member_attendance
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at_timestamp();

-- 5. IMMUTABLE ATTENDANCE AUDIT / CORRECTION LOGS
CREATE TABLE IF NOT EXISTS public.member_attendance_audit_logs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  attendance_id UUID NOT NULL REFERENCES public.member_attendance(id) ON DELETE RESTRICT,
  member_id UUID NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('check_in', 'check_out', 'manual_entry', 'correction')),
  previous_status TEXT,
  new_status TEXT NOT NULL,
  previous_check_in_time TIMESTAMPTZ,
  new_check_in_time TIMESTAMPTZ,
  previous_check_out_time TIMESTAMPTZ,
  new_check_out_time TIMESTAMPTZ,
  reason TEXT,
  performed_by_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  performed_by_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_attendance_audit_member_same_business
    FOREIGN KEY (business_id, member_id)
    REFERENCES public.members(business_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_attendance_audit_business_member
  ON public.member_attendance_audit_logs(business_id, member_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_attendance_audit_attendance_id
  ON public.member_attendance_audit_logs(attendance_id, created_at DESC);

-- 6. MEMBER FOLLOW-UPS (CONNECTED TO MEMBER ACTIVITY & FOLLOW-UPS TAB)
CREATE TABLE IF NOT EXISTS public.member_followups (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  member_id UUID NOT NULL,
  note TEXT NOT NULL,
  followup_date DATE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed')),
  recorded_by_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  recorded_by_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_followups_member_same_business
    FOREIGN KEY (business_id, member_id)
    REFERENCES public.members(business_id, id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_member_followups_business_member
  ON public.member_followups(business_id, member_id, created_at DESC);

DROP TRIGGER IF EXISTS member_followups_set_updated_at ON public.member_followups;
CREATE TRIGGER member_followups_set_updated_at
  BEFORE UPDATE ON public.member_followups
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at_timestamp();

-- 7. ROW LEVEL SECURITY (RLS) POLICIES
ALTER TABLE public.member_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_attendance_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_followups ENABLE ROW LEVEL SECURITY;

-- Attendance: Tenant SELECT, INSERT (verifying member ownership), and UPDATE only.
-- No DELETE policy for authenticated users to prevent silent deletion of attendance records.
DROP POLICY IF EXISTS member_attendance_tenant_select ON public.member_attendance;
CREATE POLICY member_attendance_tenant_select ON public.member_attendance
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR (business_id = public.current_business_id() AND public.business_access_is_active())
  );

DROP POLICY IF EXISTS member_attendance_tenant_insert ON public.member_attendance;
CREATE POLICY member_attendance_tenant_insert ON public.member_attendance
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_super_admin()
    OR (
      business_id = public.current_business_id()
      AND public.business_access_is_active()
      AND EXISTS (
        SELECT 1 FROM public.members m
        WHERE m.id = member_id
          AND m.business_id = public.current_business_id()
      )
    )
  );

DROP POLICY IF EXISTS member_attendance_tenant_update ON public.member_attendance;
CREATE POLICY member_attendance_tenant_update ON public.member_attendance
  FOR UPDATE TO authenticated
  USING (
    public.is_super_admin()
    OR (business_id = public.current_business_id() AND public.business_access_is_active())
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      business_id = public.current_business_id()
      AND public.business_access_is_active()
      AND EXISTS (
        SELECT 1 FROM public.members m
        WHERE m.id = member_id
          AND m.business_id = public.current_business_id()
      )
    )
  );

-- Attendance Audit Logs: Immutable append-only for tenants (SELECT & INSERT only; no UPDATE/DELETE)
DROP POLICY IF EXISTS member_attendance_audit_tenant_select ON public.member_attendance_audit_logs;
CREATE POLICY member_attendance_audit_tenant_select ON public.member_attendance_audit_logs
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR (business_id = public.current_business_id() AND public.business_access_is_active())
  );

DROP POLICY IF EXISTS member_attendance_audit_tenant_insert ON public.member_attendance_audit_logs;
CREATE POLICY member_attendance_audit_tenant_insert ON public.member_attendance_audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_super_admin()
    OR (business_id = public.current_business_id() AND public.business_access_is_active())
  );

-- Member Follow-ups: Tenant SELECT, INSERT, UPDATE
DROP POLICY IF EXISTS member_followups_tenant_select ON public.member_followups;
CREATE POLICY member_followups_tenant_select ON public.member_followups
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR (business_id = public.current_business_id() AND public.business_access_is_active())
  );

DROP POLICY IF EXISTS member_followups_tenant_insert ON public.member_followups;
CREATE POLICY member_followups_tenant_insert ON public.member_followups
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_super_admin()
    OR (
      business_id = public.current_business_id()
      AND public.business_access_is_active()
      AND EXISTS (
        SELECT 1 FROM public.members m
        WHERE m.id = member_id
          AND m.business_id = public.current_business_id()
      )
    )
  );

DROP POLICY IF EXISTS member_followups_tenant_update ON public.member_followups;
CREATE POLICY member_followups_tenant_update ON public.member_followups
  FOR UPDATE TO authenticated
  USING (
    public.is_super_admin()
    OR (business_id = public.current_business_id() AND public.business_access_is_active())
  )
  WITH CHECK (
    public.is_super_admin()
    OR (business_id = public.current_business_id() AND public.business_access_is_active())
  );
