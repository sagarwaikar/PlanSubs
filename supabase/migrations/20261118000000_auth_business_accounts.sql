-- WAIKORA MVP authentication and primary Business Admin relationship.
-- Existing business and operational rows remain in place.

ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS business_code TEXT,
  ADD COLUMN IF NOT EXISTS owner_name TEXT,
  ADD COLUMN IF NOT EXISTS account_status TEXT,
  ADD COLUMN IF NOT EXISTS subscription_plan TEXT,
  ADD COLUMN IF NOT EXISTS subscription_start_date DATE,
  ADD COLUMN IF NOT EXISTS subscription_end_date DATE,
  ADD COLUMN IF NOT EXISTS subscription_status TEXT;

UPDATE public.businesses
SET business_code = COALESCE(business_code, 'WAI-' || upper(substr(replace(id::text, '-', ''), 1, 12))),
    owner_name = COALESCE(owner_name, name),
    account_status = COALESCE(account_status, CASE WHEN status = 'suspended' THEN 'suspended' ELSE 'active' END),
    subscription_plan = COALESCE(subscription_plan, 'Starter'),
    subscription_start_date = COALESCE(subscription_start_date, created_at::date),
    subscription_end_date = COALESCE(subscription_end_date, (created_at + interval '30 days')::date),
    subscription_status = COALESCE(subscription_status, CASE WHEN status = 'past_due' THEN 'past_due' WHEN status = 'trial' THEN 'trialing' ELSE 'active' END);

ALTER TABLE public.businesses
  ALTER COLUMN business_code SET NOT NULL,
  ALTER COLUMN owner_name SET NOT NULL,
  ALTER COLUMN account_status SET DEFAULT 'active',
  ALTER COLUMN account_status SET NOT NULL,
  ALTER COLUMN subscription_plan SET DEFAULT 'Starter',
  ALTER COLUMN subscription_plan SET NOT NULL,
  ALTER COLUMN subscription_start_date SET DEFAULT CURRENT_DATE,
  ALTER COLUMN subscription_start_date SET NOT NULL,
  ALTER COLUMN subscription_status SET DEFAULT 'active',
  ALTER COLUMN subscription_status SET NOT NULL;

ALTER TABLE public.businesses DROP CONSTRAINT IF EXISTS businesses_account_status_check;
ALTER TABLE public.businesses ADD CONSTRAINT businesses_account_status_check
  CHECK (account_status IN ('active', 'suspended'));
ALTER TABLE public.businesses DROP CONSTRAINT IF EXISTS businesses_subscription_status_check;
ALTER TABLE public.businesses ADD CONSTRAINT businesses_subscription_status_check
  CHECK (subscription_status IN ('active', 'trialing', 'past_due', 'expired', 'cancelled'));
CREATE UNIQUE INDEX IF NOT EXISTS businesses_business_code_unique ON public.businesses(business_code);

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
-- Keep old profile rows but disable legacy staff accounts by unlinking them.
-- There is no staff role or staff access path in this MVP.
UPDATE public.profiles SET role = 'business_admin', business_id = NULL WHERE role = 'business_staff';
UPDATE public.profiles SET role = 'business_admin' WHERE role = 'business_owner';
WITH ranked AS (
  SELECT id, row_number() OVER (PARTITION BY business_id ORDER BY created_at, id) AS row_num
  FROM public.profiles
  WHERE role = 'business_admin' AND business_id IS NOT NULL
)
UPDATE public.profiles AS profile
SET business_id = NULL
FROM ranked
WHERE profile.id = ranked.id AND ranked.row_num > 1;
ALTER TABLE public.profiles ALTER COLUMN role SET DEFAULT 'business_admin';
ALTER TABLE public.profiles ADD CONSTRAINT profiles_role_check
  CHECK (role IN ('super_admin', 'business_admin'));

CREATE UNIQUE INDEX IF NOT EXISTS profiles_one_business_admin_per_business
  ON public.profiles(business_id)
  WHERE role = 'business_admin' AND business_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS profiles_business_id_idx ON public.profiles(business_id);

-- Auth-created users always receive the least privileged application role.
-- Super Admin privileges are assigned only by a trusted SQL administrator.
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, phone, role)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', ''),
    NULLIF(NEW.raw_user_meta_data ->> 'phone', ''),
    'business_admin'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

CREATE OR REPLACE FUNCTION public.current_business_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT business_id FROM public.profiles
  WHERE id = auth.uid() AND role = 'business_admin'
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((SELECT role = 'super_admin' FROM public.profiles WHERE id = auth.uid()), false)
$$;

CREATE OR REPLACE FUNCTION public.business_access_is_active()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.businesses b
    WHERE b.id = public.current_business_id()
      AND b.account_status = 'active'
      AND b.subscription_status IN ('active', 'trialing', 'past_due')
      AND b.subscription_start_date <= CURRENT_DATE
      AND (b.subscription_end_date IS NULL OR b.subscription_end_date >= CURRENT_DATE)
  )
$$;

REVOKE ALL ON FUNCTION public.current_business_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_super_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.business_access_is_active() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_business_id() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_super_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.business_access_is_active() TO authenticated, service_role;

-- Profile attributes are server-managed. Users can read only their own profile.
DROP POLICY IF EXISTS profiles_policy ON public.profiles;
DROP POLICY IF EXISTS profiles_select_self_or_super_admin ON public.profiles;
CREATE POLICY profiles_select_self_or_super_admin ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.is_super_admin());
DROP POLICY IF EXISTS profiles_insert_service_only ON public.profiles;
DROP POLICY IF EXISTS profiles_update_service_only ON public.profiles;
DROP POLICY IF EXISTS profiles_delete_service_only ON public.profiles;

-- A Business Admin can read the minimum business status/profile needed by the app,
-- including while suspended. Writes go through an authenticated server operation.
DROP POLICY IF EXISTS businesses_policy ON public.businesses;
DROP POLICY IF EXISTS businesses_select_tenant_or_super_admin ON public.businesses;
CREATE POLICY businesses_select_tenant_or_super_admin ON public.businesses
  FOR SELECT TO authenticated
  USING (public.is_super_admin() OR id = public.current_business_id());
DROP POLICY IF EXISTS businesses_insert_service_only ON public.businesses;
DROP POLICY IF EXISTS businesses_update_service_only ON public.businesses;
DROP POLICY IF EXISTS businesses_delete_service_only ON public.businesses;

DROP POLICY IF EXISTS saas_plans_read_policy ON public.saas_plans;
DROP POLICY IF EXISTS saas_plans_super_admin_manage ON public.saas_plans;
CREATE POLICY saas_plans_read_policy ON public.saas_plans
  FOR SELECT TO authenticated USING (true);
CREATE POLICY saas_plans_super_admin_manage ON public.saas_plans
  FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS saas_subscriptions_policy ON public.saas_subscriptions;
CREATE POLICY saas_subscriptions_select_policy ON public.saas_subscriptions
  FOR SELECT TO authenticated
  USING (public.is_super_admin() OR business_id = public.current_business_id());
CREATE POLICY saas_subscriptions_super_admin_manage ON public.saas_subscriptions
  FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS saas_payments_policy ON public.saas_payments;
CREATE POLICY saas_payments_select_policy ON public.saas_payments
  FOR SELECT TO authenticated
  USING (public.is_super_admin() OR business_id = public.current_business_id());
CREATE POLICY saas_payments_super_admin_manage ON public.saas_payments
  FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Operational records remain tenant-scoped. Every write must keep its original
-- business_id, and suspended or expired businesses cannot use these tables.
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'membership_plans', 'members', 'memberships', 'member_payments',
    'leads', 'message_templates', 'activity_logs'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', table_name || '_policy', table_name);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', table_name || '_tenant_select', table_name);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', table_name || '_tenant_insert', table_name);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', table_name || '_tenant_update', table_name);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', table_name || '_tenant_delete', table_name);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.is_super_admin() OR (business_id = public.current_business_id() AND public.business_access_is_active()))',
      table_name || '_tenant_select', table_name
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (public.is_super_admin() OR (business_id = public.current_business_id() AND public.business_access_is_active()))',
      table_name || '_tenant_insert', table_name
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (public.is_super_admin() OR (business_id = public.current_business_id() AND public.business_access_is_active())) WITH CHECK (public.is_super_admin() OR (business_id = public.current_business_id() AND public.business_access_is_active()))',
      table_name || '_tenant_update', table_name
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (public.is_super_admin() OR (business_id = public.current_business_id() AND public.business_access_is_active()))',
      table_name || '_tenant_delete', table_name
    );
  END LOOP;
END $$;

-- To provision the initial Super Admin, first create/confirm the user in the
-- Supabase Dashboard, then run as a trusted project owner:
-- UPDATE public.profiles SET role = 'super_admin', business_id = NULL
-- WHERE lower(email) = lower('admin@example.com');
