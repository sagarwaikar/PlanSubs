-- Fix broken RLS policy from 20261211020000 that referenced dropped public.get_current_business_id()
-- and enforce active business subscription/lifecycle checks cleanly.

DROP POLICY IF EXISTS business_location_audit_business_policy ON public.business_location_audit;
CREATE POLICY business_location_audit_business_policy ON public.business_location_audit
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR (
      business_id = public.current_business_id()
      AND public.business_access_is_active()
    )
  );
