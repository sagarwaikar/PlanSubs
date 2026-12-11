ALTER TABLE businesses
  ADD COLUMN IF NOT EXISTS membership_pause_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS membership_pause_settings JSONB NOT NULL
    DEFAULT '{"enabled":false,"max_days_per_pause":30,"max_total_days_per_membership":60,"max_pauses_per_membership":2,"reason_required":true}'::jsonb;

ALTER TABLE members
  DROP CONSTRAINT IF EXISTS members_status_check;

ALTER TABLE members
  ADD CONSTRAINT members_status_check
  CHECK (status IN ('active', 'upcoming', 'expiring_soon', 'grace_period', 'expired', 'inactive', 'paused'));

ALTER TABLE memberships
  DROP CONSTRAINT IF EXISTS memberships_status_check;

ALTER TABLE memberships
  ADD CONSTRAINT memberships_status_check
  CHECK (status IN ('active', 'upcoming', 'expiring_soon', 'grace_period', 'expired', 'renewed', 'paused'));

CREATE TABLE IF NOT EXISTS membership_pauses (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  membership_id UUID NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'paused' CHECK (status IN ('paused', 'resumed')),
  pause_start_date DATE NOT NULL,
  expected_resume_date DATE,
  actual_resume_date DATE,
  paused_days INTEGER,
  original_end_date DATE NOT NULL,
  adjusted_end_date DATE,
  original_grace_until_date DATE NOT NULL,
  adjusted_grace_until_date DATE,
  reason TEXT,
  paused_by_user_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  paused_by_name TEXT NOT NULL,
  resumed_by_user_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  resumed_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resumed_at TIMESTAMPTZ,
  CONSTRAINT membership_pause_dates_valid CHECK (
    (expected_resume_date IS NULL OR expected_resume_date > pause_start_date)
    AND (actual_resume_date IS NULL OR actual_resume_date >= pause_start_date)
    AND (paused_days IS NULL OR paused_days >= 0)
  ),
  CONSTRAINT membership_pause_resume_fields_valid CHECK (
    (status = 'paused' AND actual_resume_date IS NULL AND paused_days IS NULL AND resumed_at IS NULL)
    OR
    (status = 'resumed' AND actual_resume_date IS NOT NULL AND paused_days IS NOT NULL AND resumed_at IS NOT NULL)
  )
);

ALTER TABLE membership_pauses
  ALTER COLUMN expected_resume_date DROP NOT NULL;

ALTER TABLE membership_pauses
  DROP CONSTRAINT IF EXISTS membership_pause_dates_valid;

ALTER TABLE membership_pauses
  ADD CONSTRAINT membership_pause_dates_valid CHECK (
    (expected_resume_date IS NULL OR expected_resume_date > pause_start_date)
    AND (actual_resume_date IS NULL OR actual_resume_date >= pause_start_date)
    AND (paused_days IS NULL OR paused_days >= 0)
  );

ALTER TABLE membership_pauses ENABLE ROW LEVEL SECURITY;

CREATE UNIQUE INDEX IF NOT EXISTS membership_pauses_one_active_per_membership
  ON membership_pauses (membership_id)
  WHERE status = 'paused';

CREATE INDEX IF NOT EXISTS membership_pauses_business_member_created
  ON membership_pauses (business_id, member_id, created_at DESC);

CREATE OR REPLACE FUNCTION start_membership_pause(
  p_business_id UUID,
  p_member_id UUID,
  p_membership_id UUID,
  p_pause_start_date DATE,
  p_expected_resume_date DATE,
  p_reason TEXT,
  p_actor_user_id UUID,
  p_actor_name TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  settings JSONB;
  member_row members%ROWTYPE;
  membership_row memberships%ROWTYPE;
  pause_record membership_pauses%ROWTYPE;
  max_days BIGINT;
  max_total_days BIGINT;
  max_pauses BIGINT;
  requested_days INTEGER;
  used_days BIGINT;
  used_pauses BIGINT;
BEGIN
  SELECT membership_pause_settings
    INTO settings
    FROM businesses
    WHERE id = p_business_id
      AND membership_pause_enabled = TRUE
    FOR SHARE;

  IF NOT FOUND OR COALESCE((settings->>'enabled')::BOOLEAN, FALSE) = FALSE THEN
    RAISE EXCEPTION 'Membership pause is not enabled for this business.';
  END IF;

  max_days := COALESCE((settings->>'max_days_per_pause')::BIGINT, 30);
  max_total_days := COALESCE((settings->>'max_total_days_per_membership')::BIGINT, 60);
  max_pauses := COALESCE((settings->>'max_pauses_per_membership')::BIGINT, 2);
  requested_days := CASE
    WHEN p_expected_resume_date IS NULL THEN 0
    ELSE p_expected_resume_date - p_pause_start_date
  END;

  IF p_expected_resume_date IS NOT NULL
     AND (requested_days < 1 OR requested_days > max_days) THEN
    RAISE EXCEPTION 'Requested pause duration is outside the configured limit.';
  END IF;

  SELECT *
    INTO member_row
    FROM members
    WHERE id = p_member_id
      AND business_id = p_business_id
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Member not found or access denied.';
  END IF;

  SELECT *
    INTO membership_row
    FROM memberships
    WHERE id = p_membership_id
      AND member_id = p_member_id
      AND business_id = p_business_id
    FOR UPDATE;
  IF NOT FOUND OR membership_row.status NOT IN ('active', 'expiring_soon') OR membership_row.renewed_into_id IS NOT NULL
     OR membership_row.start_date > p_pause_start_date OR membership_row.end_date < p_pause_start_date THEN
    RAISE EXCEPTION 'Only a current, unexpired membership can be paused.';
  END IF;

  SELECT COUNT(*), COALESCE(SUM(paused_days), 0)
    INTO used_pauses, used_days
    FROM membership_pauses
    WHERE business_id = p_business_id
      AND member_id = p_member_id
      AND membership_id = p_membership_id;

  IF used_pauses >= max_pauses OR used_days + requested_days > max_total_days THEN
    RAISE EXCEPTION 'This membership has reached its configured pause limit.';
  END IF;

  IF COALESCE((settings->>'reason_required')::BOOLEAN, TRUE)
     AND NULLIF(BTRIM(COALESCE(p_reason, '')), '') IS NULL THEN
    RAISE EXCEPTION 'A reason is required to pause this membership.';
  END IF;

  INSERT INTO membership_pauses (
    business_id, member_id, membership_id, pause_start_date, expected_resume_date,
    original_end_date, original_grace_until_date, reason, paused_by_user_id, paused_by_name
  )
  VALUES (
    p_business_id, p_member_id, p_membership_id, p_pause_start_date, p_expected_resume_date,
    membership_row.end_date, membership_row.grace_until_date, NULLIF(BTRIM(p_reason), ''),
    p_actor_user_id, LEFT(BTRIM(p_actor_name), 120)
  )
  RETURNING * INTO pause_record;

  UPDATE memberships
    SET status = 'paused'
    WHERE id = p_membership_id
      AND business_id = p_business_id;

  UPDATE members
    SET status = 'paused'
    WHERE id = p_member_id
      AND business_id = p_business_id;

  INSERT INTO activity_logs (
    business_id, user_name, entity_type, entity_id, action, description
  )
  VALUES (
    p_business_id, LEFT(BTRIM(p_actor_name), 120), 'membership', p_membership_id,
    'Membership Paused',
    FORMAT('%s paused from %s; expected to resume %s. %s',
      member_row.full_name, p_pause_start_date, p_expected_resume_date,
      COALESCE(NULLIF(BTRIM(p_reason), ''), ''))
  );

  RETURN TO_JSONB(pause_record);
END;
$$;

CREATE OR REPLACE FUNCTION resume_membership_pause(
  p_business_id UUID,
  p_member_id UUID,
  p_membership_id UUID,
  p_resume_date DATE,
  p_actor_user_id UUID,
  p_actor_name TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  pause_record membership_pauses%ROWTYPE;
  membership_row memberships%ROWTYPE;
  member_row members%ROWTYPE;
  settings JSONB;
  feature_enabled BOOLEAN;
  max_days BIGINT;
  max_total_days BIGINT;
  max_pauses BIGINT;
  used_days BIGINT;
  used_pauses BIGINT;
  actual_days INTEGER;
  revised_end DATE;
  revised_grace DATE;
  revised_status TEXT;
BEGIN
  SELECT membership_pause_settings, membership_pause_enabled
    INTO settings, feature_enabled
    FROM businesses
    WHERE id = p_business_id
    FOR SHARE;
  IF NOT FOUND OR feature_enabled IS NOT TRUE
     OR COALESCE((settings->>'enabled')::BOOLEAN, FALSE) = FALSE THEN
    RAISE EXCEPTION 'Membership pause is not enabled for this business.';
  END IF;

  SELECT *
    INTO pause_record
    FROM membership_pauses
    WHERE business_id = p_business_id
      AND member_id = p_member_id
      AND membership_id = p_membership_id
      AND status = 'paused'
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No active pause was found for this membership.';
  END IF;

  IF p_resume_date < pause_record.pause_start_date THEN
    RAISE EXCEPTION 'Resume date cannot be before the pause start date.';
  END IF;

  SELECT *
    INTO membership_row
    FROM memberships
    WHERE id = p_membership_id
      AND business_id = p_business_id
      AND member_id = p_member_id
    FOR UPDATE;
  IF NOT FOUND OR membership_row.status <> 'paused' THEN
    RAISE EXCEPTION 'Membership is not currently paused.';
  END IF;

  SELECT *
    INTO member_row
    FROM members
    WHERE id = p_member_id
      AND business_id = p_business_id
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Member not found or access denied.';
  END IF;

  actual_days := GREATEST(0, p_resume_date - pause_record.pause_start_date);
  max_days := COALESCE((settings->>'max_days_per_pause')::BIGINT, 30);
  max_total_days := COALESCE((settings->>'max_total_days_per_membership')::BIGINT, 60);
  max_pauses := COALESCE((settings->>'max_pauses_per_membership')::BIGINT, 2);

  IF actual_days > max_days THEN
    RAISE EXCEPTION 'Actual pause duration exceeds the configured limit.';
  END IF;

  SELECT COUNT(*), COALESCE(SUM(paused_days), 0)
    INTO used_pauses, used_days
    FROM membership_pauses
    WHERE business_id = p_business_id
      AND member_id = p_member_id
      AND membership_id = p_membership_id
      AND status = 'resumed';
  IF used_pauses >= max_pauses OR used_days + actual_days > max_total_days THEN
    RAISE EXCEPTION 'This membership has reached its configured pause limit.';
  END IF;

  revised_end := membership_row.end_date + actual_days;
  revised_grace := membership_row.grace_until_date + actual_days;
  revised_status := CASE
    WHEN p_resume_date <= revised_end THEN 'active'
    WHEN p_resume_date <= revised_grace THEN 'grace_period'
    ELSE 'expired'
  END;

  IF revised_end > DATE '9999-12-31' OR revised_grace > DATE '9999-12-31' THEN
    RAISE EXCEPTION 'Expiry adjustment exceeds the supported date range.';
  END IF;

  UPDATE memberships
    SET end_date = revised_end,
        grace_until_date = revised_grace,
        status = revised_status
    WHERE id = p_membership_id
      AND business_id = p_business_id;

  UPDATE members
    SET status = revised_status
    WHERE id = p_member_id
      AND business_id = p_business_id;

  UPDATE membership_pauses
    SET status = 'resumed',
        actual_resume_date = p_resume_date,
        paused_days = actual_days,
        adjusted_end_date = revised_end,
        adjusted_grace_until_date = revised_grace,
        resumed_by_user_id = p_actor_user_id,
        resumed_by_name = LEFT(BTRIM(p_actor_name), 120),
        resumed_at = NOW()
    WHERE id = pause_record.id
    RETURNING * INTO pause_record;

  INSERT INTO activity_logs (
    business_id, user_name, entity_type, entity_id, action, description
  )
  VALUES (
    p_business_id, LEFT(BTRIM(p_actor_name), 120), 'membership', p_membership_id,
    'Membership Resumed',
    FORMAT('%s resumed on %s after %s paused day(s). Expiry extended to %s.',
      member_row.full_name, p_resume_date, actual_days, revised_end)
  );

  RETURN TO_JSONB(pause_record);
END;
$$;

REVOKE ALL ON FUNCTION start_membership_pause(UUID, UUID, UUID, DATE, DATE, TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION resume_membership_pause(UUID, UUID, UUID, DATE, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION start_membership_pause(UUID, UUID, UUID, DATE, DATE, TEXT, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION resume_membership_pause(UUID, UUID, UUID, DATE, UUID, TEXT) TO service_role;
