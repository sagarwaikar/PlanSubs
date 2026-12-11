-- ==============================================================================
-- WAIKORA — SUPER ADMIN PLATFORM ENHANCEMENTS & GRANULAR / QR ATTENDANCE
-- ==============================================================================
-- 100% additive migration. Preserves all existing businesses, subscriptions,
-- payments, members, memberships, and attendance history.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. GRANULAR ATTENDANCE CONTROLS & UNIQUE QR TOKEN ON BUSINESSES
ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS qr_attendance_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS manual_attendance_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS attendance_qr_token TEXT;

UPDATE public.businesses
SET attendance_qr_token = encode(gen_random_bytes(18), 'hex')
WHERE attendance_qr_token IS NULL OR btrim(attendance_qr_token) = '';

CREATE UNIQUE INDEX IF NOT EXISTS businesses_attendance_qr_token_unique
  ON public.businesses(attendance_qr_token);

-- Trigger to auto-generate opaque QR token for newly created businesses
CREATE OR REPLACE FUNCTION public.ensure_business_attendance_qr_token()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.attendance_qr_token IS NULL OR btrim(NEW.attendance_qr_token) = '' THEN
    NEW.attendance_qr_token := encode(gen_random_bytes(18), 'hex');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS businesses_ensure_qr_token ON public.businesses;
CREATE TRIGGER businesses_ensure_qr_token
  BEFORE INSERT OR UPDATE OF attendance_qr_token ON public.businesses
  FOR EACH ROW EXECUTE FUNCTION public.ensure_business_attendance_qr_token();

-- 2. SAAS PLANS ENHANCEMENTS (SUPPORT ALL BILLING CYCLES & FEATURE LISTS)
ALTER TABLE public.saas_plans
  DROP CONSTRAINT IF EXISTS saas_plans_billing_cycle_check;

ALTER TABLE public.saas_plans
  ADD CONSTRAINT saas_plans_billing_cycle_check
  CHECK (billing_cycle IN ('monthly', 'quarterly', 'half_yearly', 'annual', 'custom'));

ALTER TABLE public.saas_plans
  ADD COLUMN IF NOT EXISTS custom_cycle_label TEXT,
  ADD COLUMN IF NOT EXISTS duration_days INT NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS is_popular BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS features JSONB NOT NULL DEFAULT '[]'::jsonb;

-- 3. SAAS SUBSCRIPTIONS NON-DESTRUCTIVE HISTORY ENHANCEMENTS
ALTER TABLE public.saas_subscriptions
  ADD COLUMN IF NOT EXISTS plan_name TEXT,
  ADD COLUMN IF NOT EXISTS action_type TEXT NOT NULL DEFAULT 'initial'
    CHECK (action_type IN ('initial', 'renewal', 'plan_change')),
  ADD COLUMN IF NOT EXISTS renewed_into_id UUID REFERENCES public.saas_subscriptions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS notes TEXT;

ALTER TABLE public.saas_subscriptions
  DROP CONSTRAINT IF EXISTS saas_subscriptions_status_check;

ALTER TABLE public.saas_subscriptions
  ADD CONSTRAINT saas_subscriptions_status_check
  CHECK (status IN ('active', 'trialing', 'past_due', 'expired', 'renewed', 'cancelled'));

CREATE INDEX IF NOT EXISTS idx_saas_subscriptions_business_period
  ON public.saas_subscriptions(business_id, current_period_end DESC, status);

-- 4. SAAS PAYMENTS ENHANCEMENTS
ALTER TABLE public.saas_payments
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS plan_name TEXT;

CREATE INDEX IF NOT EXISTS idx_saas_payments_business_paid_at
  ON public.saas_payments(business_id, paid_at DESC);

CREATE INDEX IF NOT EXISTS idx_saas_payments_status_paid_at
  ON public.saas_payments(status, paid_at DESC);

-- 5. PLATFORM SETTINGS (SUPER ADMIN ONLY)
CREATE TABLE IF NOT EXISTS public.platform_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS platform_settings_super_admin_only ON public.platform_settings;
CREATE POLICY platform_settings_super_admin_only ON public.platform_settings
  FOR ALL TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- 6. QR ATTENDANCE RATE LIMITING (SERVER-ONLY VIA SERVICE ROLE)
CREATE TABLE IF NOT EXISTS public.qr_attendance_rate_limits (
  rate_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS qr_attendance_rate_limits_created_idx
  ON public.qr_attendance_rate_limits(created_at);

ALTER TABLE public.qr_attendance_rate_limits ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.consume_qr_attendance_rate_limit(
  p_rate_key TEXT,
  p_max_attempts INT DEFAULT 10,
  p_window_minutes INT DEFAULT 10
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  recent_count INTEGER;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_rate_key));
  DELETE FROM public.qr_attendance_rate_limits WHERE created_at < NOW() - INTERVAL '1 day';
  SELECT count(*) INTO recent_count
  FROM public.qr_attendance_rate_limits
  WHERE rate_key = p_rate_key
    AND created_at > NOW() - make_interval(mins => p_window_minutes);
  IF recent_count >= p_max_attempts THEN
    RETURN FALSE;
  END IF;
  INSERT INTO public.qr_attendance_rate_limits(rate_key) VALUES (p_rate_key);
  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_qr_attendance_rate_limit(TEXT, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_qr_attendance_rate_limit(TEXT, INT, INT) TO service_role;
