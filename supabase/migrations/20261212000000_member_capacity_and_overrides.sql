-- Additive migration for Business Member Capacity, Unlimited SaaS Plans,
-- Individual Business Capacity Overrides, Atomic Capacity Enforcement,
-- and Attendance Location Address persistence.

-- 1. Allow Unlimited SaaS plans (max_members IS NULL)
ALTER TABLE public.saas_plans
  ALTER COLUMN max_members DROP NOT NULL;

ALTER TABLE public.saas_plans
  DROP CONSTRAINT IF EXISTS saas_plans_max_members_check;

ALTER TABLE public.saas_plans
  ADD CONSTRAINT saas_plans_max_members_check
  CHECK (max_members IS NULL OR max_members >= 1);

-- 2. Allow optional Super Admin individual business capacity override
--    and dedicated attendance location address
ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS member_limit_override INT,
  ADD COLUMN IF NOT EXISTS attendance_location_address TEXT;

ALTER TABLE public.businesses
  DROP CONSTRAINT IF EXISTS businesses_member_limit_override_check;

ALTER TABLE public.businesses
  ADD CONSTRAINT businesses_member_limit_override_check
  CHECK (member_limit_override IS NULL OR member_limit_override >= 1);

-- 3. Central SQL member count helper (excludes archived members)
CREATE OR REPLACE FUNCTION public.get_business_member_counts(p_business_ids UUID[])
RETURNS TABLE (business_id UUID, member_count INT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    m.business_id,
    COUNT(*)::INT AS member_count
  FROM public.members m
  WHERE m.business_id = ANY(p_business_ids)
    AND COALESCE(m.lifecycle_status, 'active') <> 'archived'
  GROUP BY m.business_id;
$$;

REVOKE ALL ON FUNCTION public.get_business_member_counts(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_business_member_counts(UUID[]) TO authenticated, service_role;

-- 4. Atomic capacity enforcement trigger on new member creation
--    Prevents simultaneous member creations (manual add, lead conversion, or import)
--    from exceeding effective capacity: override -> subscribed plan -> Unlimited.
CREATE OR REPLACE FUNCTION public.enforce_business_member_capacity_on_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_override INT;
  v_sub_plan_name TEXT;
  v_plan_limit INT;
  v_has_plan BOOLEAN := FALSE;
  v_effective_limit INT;
  v_current_count INT;
BEGIN
  IF COALESCE(NEW.lifecycle_status, 'active') = 'archived' THEN
    RETURN NEW;
  END IF;

  -- Lock the business row for the duration of this transaction so concurrent
  -- member inserts serialize safely per business.
  SELECT b.member_limit_override, b.subscription_plan
    INTO v_override, v_sub_plan_name
  FROM public.businesses b
  WHERE b.id = NEW.business_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Business workspace not found.' USING ERRCODE = 'P0001';
  END IF;

  IF v_override IS NOT NULL THEN
    v_effective_limit := v_override;
  ELSE
    -- Prefer latest non-renewed SaaS subscription's plan, falling back to business.subscription_plan
    SELECT sp.max_members, TRUE
      INTO v_plan_limit, v_has_plan
    FROM public.saas_subscriptions ss
    JOIN public.saas_plans sp ON sp.id = ss.saas_plan_id
    WHERE ss.business_id = NEW.business_id
      AND COALESCE(ss.status, 'active') <> 'renewed'
    ORDER BY ss.created_at DESC
    LIMIT 1;

    IF NOT v_has_plan AND NULLIF(BTRIM(COALESCE(v_sub_plan_name, '')), '') IS NOT NULL THEN
      SELECT sp.max_members, TRUE
        INTO v_plan_limit, v_has_plan
      FROM public.saas_plans sp
      WHERE LOWER(sp.name) = LOWER(BTRIM(v_sub_plan_name))
      ORDER BY sp.is_active DESC, sp.created_at ASC
      LIMIT 1;
    END IF;

    v_effective_limit := CASE WHEN v_has_plan THEN v_plan_limit ELSE NULL END;
  END IF;

  IF v_effective_limit IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT COUNT(*)::INT
    INTO v_current_count
  FROM public.members m
  WHERE m.business_id = NEW.business_id
    AND COALESCE(m.lifecycle_status, 'active') <> 'archived';

  IF v_current_count >= v_effective_limit THEN
    RAISE EXCEPTION 'MEMBER_CAPACITY_REACHED:%:%', v_current_count, v_effective_limit
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS members_enforce_capacity_on_insert ON public.members;
CREATE TRIGGER members_enforce_capacity_on_insert
  BEFORE INSERT ON public.members
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_business_member_capacity_on_insert();
