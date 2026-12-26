-- ============================================================================
-- MemSubs Production Security & Integrity Hardening Migration (Phase 4)
-- Non-destructive, additive, repeatable migration.
-- Never drops production tables or deletes existing user data.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Drop orphaned SECURITY DEFINER function lacking search_path (HIGH-08)
--    and pin search_path = public on remaining trigger functions.
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.get_current_business_id();

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'make_business_enquiry_slug'
  ) THEN
    ALTER FUNCTION public.make_business_enquiry_slug(TEXT) SET search_path = public;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'set_updated_at_timestamp'
  ) THEN
    ALTER FUNCTION public.set_updated_at_timestamp() SET search_path = public;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'ensure_business_attendance_qr_token'
  ) THEN
    ALTER FUNCTION public.ensure_business_attendance_qr_token() SET search_path = public;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. Immutable Audit & Financial RLS Hardening (HIGH-07)
--    Prevent business_admin from altering/deleting activity_logs or member_payments
--    directly through PostgREST. Super Admin retains administrative access.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS activity_logs_tenant_update ON public.activity_logs;
DROP POLICY IF EXISTS activity_logs_tenant_delete ON public.activity_logs;
CREATE POLICY activity_logs_super_admin_update ON public.activity_logs
  FOR UPDATE TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());
CREATE POLICY activity_logs_super_admin_delete ON public.activity_logs
  FOR DELETE TO authenticated
  USING (public.is_super_admin());

DROP POLICY IF EXISTS member_payments_tenant_update ON public.member_payments;
DROP POLICY IF EXISTS member_payments_tenant_delete ON public.member_payments;
CREATE POLICY member_payments_super_admin_update ON public.member_payments
  FOR UPDATE TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());
CREATE POLICY member_payments_super_admin_delete ON public.member_payments
  FOR DELETE TO authenticated
  USING (public.is_super_admin());

-- ----------------------------------------------------------------------------
-- 3. Cross-Tenant Foreign Key Ownership Guards in RLS (HIGH-06)
--    Prevent authenticated tenants from linking child rows to another tenant's
--    parent IDs via direct PostgREST inserts/updates.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS memberships_tenant_insert ON public.memberships;
CREATE POLICY memberships_tenant_insert ON public.memberships
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_super_admin()
    OR (
      business_id = public.current_business_id()
      AND public.business_access_is_active()
      AND EXISTS (
        SELECT 1 FROM public.members m
        WHERE m.id = member_id AND m.business_id = public.current_business_id()
      )
      AND (
        plan_id IS NULL OR EXISTS (
          SELECT 1 FROM public.membership_plans mp
          WHERE mp.id = plan_id AND mp.business_id = public.current_business_id()
        )
      )
    )
  );

DROP POLICY IF EXISTS memberships_tenant_update ON public.memberships;
CREATE POLICY memberships_tenant_update ON public.memberships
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
        WHERE m.id = member_id AND m.business_id = public.current_business_id()
      )
      AND (
        plan_id IS NULL OR EXISTS (
          SELECT 1 FROM public.membership_plans mp
          WHERE mp.id = plan_id AND mp.business_id = public.current_business_id()
        )
      )
    )
  );

DROP POLICY IF EXISTS member_payments_tenant_insert ON public.member_payments;
CREATE POLICY member_payments_tenant_insert ON public.member_payments
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_super_admin()
    OR (
      business_id = public.current_business_id()
      AND public.business_access_is_active()
      AND EXISTS (
        SELECT 1 FROM public.members m
        WHERE m.id = member_id AND m.business_id = public.current_business_id()
      )
      AND EXISTS (
        SELECT 1 FROM public.memberships ms
        WHERE ms.id = membership_id AND ms.business_id = public.current_business_id()
      )
    )
  );

DROP POLICY IF EXISTS leads_tenant_insert ON public.leads;
CREATE POLICY leads_tenant_insert ON public.leads
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_super_admin()
    OR (
      business_id = public.current_business_id()
      AND public.business_access_is_active()
      AND (
        interested_plan_id IS NULL OR EXISTS (
          SELECT 1 FROM public.membership_plans mp
          WHERE mp.id = interested_plan_id AND mp.business_id = public.current_business_id()
        )
      )
      AND (
        converted_member_id IS NULL OR EXISTS (
          SELECT 1 FROM public.members m
          WHERE m.id = converted_member_id AND m.business_id = public.current_business_id()
        )
      )
    )
  );

DROP POLICY IF EXISTS leads_tenant_update ON public.leads;
CREATE POLICY leads_tenant_update ON public.leads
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
      AND (
        interested_plan_id IS NULL OR EXISTS (
          SELECT 1 FROM public.membership_plans mp
          WHERE mp.id = interested_plan_id AND mp.business_id = public.current_business_id()
        )
      )
      AND (
        converted_member_id IS NULL OR EXISTS (
          SELECT 1 FROM public.members m
          WHERE m.id = converted_member_id AND m.business_id = public.current_business_id()
        )
      )
    )
  );

DROP POLICY IF EXISTS member_attendance_audit_tenant_insert ON public.member_attendance_audit_logs;
CREATE POLICY member_attendance_audit_tenant_insert ON public.member_attendance_audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_super_admin()
    OR (
      business_id = public.current_business_id()
      AND public.business_access_is_active()
      AND EXISTS (
        SELECT 1 FROM public.member_attendance ma
        WHERE ma.id = attendance_id AND ma.business_id = public.current_business_id()
      )
    )
  );

-- ----------------------------------------------------------------------------
-- 4. Tighten public_enquiry_submissions, import_jobs, and export_logs RLS (MED-10)
--    Server-owned job/audit tables are SELECT-only for authenticated tenants
--    (writes happen via service_role route handlers).
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS public_enquiry_submissions_business_select ON public.public_enquiry_submissions;
CREATE POLICY public_enquiry_submissions_business_select ON public.public_enquiry_submissions
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR (business_id = public.current_business_id() AND public.business_access_is_active())
  );

DROP POLICY IF EXISTS import_jobs_tenant_insert ON public.import_jobs;
DROP POLICY IF EXISTS import_jobs_tenant_update ON public.import_jobs;
CREATE POLICY import_jobs_super_admin_write ON public.import_jobs
  FOR ALL TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS export_logs_insert_policy ON public.export_logs;
CREATE POLICY export_logs_super_admin_insert ON public.export_logs
  FOR INSERT TO authenticated
  WITH CHECK (public.is_super_admin());

-- ----------------------------------------------------------------------------
-- 5. Shared PostgreSQL Rate Limiting for Auth Endpoints (HIGH-12)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.auth_rate_limits (
  id BIGSERIAL PRIMARY KEY,
  rate_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS auth_rate_limits_key_created_idx
  ON public.auth_rate_limits(rate_key, created_at DESC);

ALTER TABLE public.auth_rate_limits ENABLE ROW LEVEL SECURITY;
-- Intentionally zero anon/authenticated policies: service_role & SECURITY DEFINER RPC only.

CREATE OR REPLACE FUNCTION public.consume_auth_rate_limit(
  p_rate_key TEXT,
  p_max_attempts INT DEFAULT 15,
  p_window_minutes INT DEFAULT 1
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  recent_count INT;
BEGIN
  DELETE FROM public.auth_rate_limits
  WHERE created_at < NOW() - INTERVAL '1 day';

  SELECT count(*) INTO recent_count
  FROM public.auth_rate_limits
  WHERE rate_key = p_rate_key
    AND created_at >= NOW() - make_interval(mins => GREATEST(1, p_window_minutes));

  IF recent_count >= GREATEST(1, p_max_attempts) THEN
    RETURN FALSE;
  END IF;

  INSERT INTO public.auth_rate_limits(rate_key) VALUES (p_rate_key);
  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_auth_rate_limit(TEXT, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_auth_rate_limit(TEXT, INT, INT) TO service_role;

-- ----------------------------------------------------------------------------
-- 6. Composite Indexes for Rate-Limit Tables, Member Phone Lookups & Index Cleanup (MED-12 / LOW-06)
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS public_enquiry_rate_limits_key_created_idx
  ON public.public_enquiry_rate_limits(rate_key, created_at DESC);

CREATE INDEX IF NOT EXISTS qr_attendance_rate_limits_key_created_idx
  ON public.qr_attendance_rate_limits(rate_key, created_at DESC);

CREATE INDEX IF NOT EXISTS members_business_phone_idx
  ON public.members(business_id, phone);

-- Drop duplicate identical index if both exist (keeps profiles_username_unique_idx)
DROP INDEX IF EXISTS public.profiles_username_unique;

-- ----------------------------------------------------------------------------
-- 7. Data Integrity Constraints & Non-Destructive Future-DOB Trigger (MED-11)
--    Uses NOT VALID for existing rows so production migrations never fail on legacy records,
--    while enforcing strict validation on all new inserts and updates.
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'membership_plans_positive_check'
  ) THEN
    ALTER TABLE public.membership_plans
      ADD CONSTRAINT membership_plans_positive_check
      CHECK (duration_days > 0 AND price >= 0 AND grace_period_days >= 0) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'memberships_dates_and_amounts_check'
  ) THEN
    ALTER TABLE public.memberships
      ADD CONSTRAINT memberships_dates_and_amounts_check
      CHECK (
        end_date >= start_date
        AND grace_until_date >= end_date
        AND plan_fee >= 0
        AND discount >= 0
        AND final_amount >= 0
        AND paid_amount >= 0
        AND balance_amount >= 0
      ) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'saas_plans_price_non_negative_check'
  ) THEN
    ALTER TABLE public.saas_plans
      ADD CONSTRAINT saas_plans_price_non_negative_check
      CHECK (price >= 0) NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'saas_payments_amount_positive_check'
  ) THEN
    ALTER TABLE public.saas_payments
      ADD CONSTRAINT saas_payments_amount_positive_check
      CHECK (amount > 0) NOT VALID;
  END IF;
END $$;

-- Non-destructive DOB guard: rejects future DOB on INSERT or when date_of_birth is modified,
-- without breaking updates to unrelated columns on legacy records until staff corrects DOB.
CREATE OR REPLACE FUNCTION public.enforce_member_dob_not_future()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.date_of_birth IS NOT NULL THEN
    IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NEW.date_of_birth IS DISTINCT FROM OLD.date_of_birth) THEN
      IF NEW.date_of_birth > (CURRENT_DATE + INTERVAL '1 day')::DATE THEN
        RAISE EXCEPTION 'Date of birth cannot be in the future.' USING ERRCODE = '22007';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_members_dob_not_future ON public.members;
CREATE TRIGGER trg_members_dob_not_future
  BEFORE INSERT OR UPDATE ON public.members
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_member_dob_not_future();

-- ----------------------------------------------------------------------------
-- 8. Harden submit_public_enquiry (preserves existing RPC signature):
--    Advisory Lock, +91 Phone Normalization, Dynamic Business Timezone,
--    Bounded Notes & No Unauthenticated Overwrite of Staff interested_service (MED-09)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_public_enquiry(
  p_slug TEXT,
  p_full_name TEXT,
  p_phone TEXT,
  p_email TEXT DEFAULT NULL,
  p_interested_service TEXT DEFAULT NULL,
  p_message TEXT DEFAULT NULL,
  p_consent_at TIMESTAMPTZ DEFAULT NOW()
)
RETURNS TABLE(lead_id UUID, was_duplicate BOOLEAN)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  target_business businesses%ROWTYPE;
  target_lead leads%ROWTYPE;
  clean_name TEXT := left(btrim(coalesce(p_full_name, '')), 100);
  clean_phone TEXT := left(btrim(coalesce(p_phone, '')), 25);
  raw_digits TEXT := regexp_replace(clean_phone, '[^0-9]', '', 'g');
  normalized_phone TEXT := CASE
    WHEN length(raw_digits) >= 10 THEN right(raw_digits, 10)
    ELSE raw_digits
  END;
  recent_duplicate BOOLEAN := FALSE;
  repeat_entry TEXT;
  clean_service TEXT := nullif(left(btrim(coalesce(p_interested_service, '')), 120), '');
  clean_message TEXT := nullif(left(btrim(coalesce(p_message, '')), 1000), '');
  clean_email TEXT := nullif(left(btrim(coalesce(p_email, '')), 160), '');
  now_ts TIMESTAMPTZ := coalesce(p_consent_at, NOW());
  biz_tz TEXT;
  inserted_lead_id UUID;
BEGIN
  IF length(clean_name) < 2 OR length(raw_digits) < 7 OR length(raw_digits) > 15 THEN
    RAISE EXCEPTION 'invalid_enquiry_input';
  END IF;

  SELECT * INTO target_business FROM public.businesses
    WHERE public_enquiry_slug = lower(btrim(coalesce(p_slug, '')))
      AND public_enquiry_enabled = TRUE
      AND coalesce(account_status, status, 'active') = 'active'
      AND coalesce(subscription_status, 'active') <> 'expired'
      AND (subscription_end_date IS NULL OR subscription_end_date >= CURRENT_DATE)
    LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'form_unavailable';
  END IF;

  -- Serialize concurrent submissions for the same (business, normalized phone)
  PERFORM pg_advisory_xact_lock(hashtext(target_business.id::text || ':' || normalized_phone));

  biz_tz := coalesce(nullif(target_business.timezone, ''), 'Asia/Kolkata');

  SELECT * INTO target_lead FROM public.leads l
    WHERE l.business_id = target_business.id
      AND (
        CASE
          WHEN length(regexp_replace(l.phone, '[^0-9]', '', 'g')) >= 10
            THEN right(regexp_replace(l.phone, '[^0-9]', '', 'g'), 10)
          ELSE regexp_replace(l.phone, '[^0-9]', '', 'g')
        END
      ) = normalized_phone
    ORDER BY l.created_at ASC
    LIMIT 1;

  IF FOUND THEN
    SELECT EXISTS (
      SELECT 1 FROM public.public_enquiry_submissions s
      WHERE s.business_id = target_business.id
        AND s.lead_id = target_lead.id
        AND s.submitted_at > NOW() - INTERVAL '60 seconds'
    ) INTO recent_duplicate;

    IF NOT recent_duplicate THEN
      INSERT INTO public.public_enquiry_submissions(
        business_id, lead_id, full_name, phone, email, interested_service, message, consent_at
      ) VALUES (
        target_business.id, target_lead.id, clean_name, clean_phone, clean_email, clean_service, clean_message, now_ts
      );

      repeat_entry := '[Repeat Public Enquiry ' || to_char(now_ts AT TIME ZONE biz_tz, 'DD Mon YYYY HH12:MI AM') || ']';
      IF clean_service IS NOT NULL THEN
        repeat_entry := repeat_entry || ' Interested in: ' || clean_service || '.';
      END IF;
      IF clean_message IS NOT NULL THEN
        repeat_entry := repeat_entry || ' ' || clean_message;
      END IF;

      -- Preserve existing staff-curated interested_service; bound notes length
      UPDATE public.leads
      SET
        interested_service = coalesce(interested_service, clean_service),
        latest_enquiry_at = now_ts,
        notes = left(
          CASE
            WHEN notes IS NULL OR btrim(notes) = '' THEN repeat_entry
            ELSE notes || E'\n' || repeat_entry
          END,
          4000
        )
      WHERE id = target_lead.id AND business_id = target_business.id;
    END IF;

    RETURN QUERY SELECT target_lead.id, TRUE;
    RETURN;
  END IF;

  INSERT INTO public.leads(
    business_id, full_name, phone, email, source, status, interested_service, latest_enquiry_at, notes
  ) VALUES (
    target_business.id,
    clean_name,
    clean_phone,
    clean_email,
    'public_enquiry_form',
    'new',
    clean_service,
    now_ts,
    clean_message
  )
  RETURNING id INTO inserted_lead_id;

  INSERT INTO public.public_enquiry_submissions(
    business_id, lead_id, full_name, phone, email, interested_service, message, consent_at
  ) VALUES (
    target_business.id, inserted_lead_id, clean_name, clean_phone, clean_email, clean_service, clean_message, now_ts
  );

  RETURN QUERY SELECT inserted_lead_id, FALSE;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_public_enquiry(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_public_enquiry(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ) TO service_role;

-- ============================================================================
-- ROLLBACK NOTES (Manual Emergency Rollback Only):
--   DROP TRIGGER IF EXISTS trg_members_dob_not_future ON public.members;
--   DROP FUNCTION IF EXISTS public.enforce_member_dob_not_future();
--   DROP FUNCTION IF EXISTS public.consume_auth_rate_limit(TEXT, INT, INT);
--   DROP TABLE IF EXISTS public.auth_rate_limits;
--   Restore previous RLS policies from 20261118000000 / 20261119000000 / 20261130000000.
-- ============================================================================
