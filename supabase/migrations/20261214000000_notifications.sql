-- Persistent multi-tenant notification system for MemSubs
-- Strictly isolates Super Admin and per-business Business Admin notifications.

CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_role TEXT NOT NULL CHECK (recipient_role IN ('super_admin', 'business_admin')),
  business_id UUID NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'success', 'danger')),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  action_url TEXT NOT NULL,
  entity_type TEXT NULL,
  entity_id TEXT NULL,
  dedupe_key TEXT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT notifications_role_business_consistency CHECK (
    (recipient_role = 'super_admin') OR
    (recipient_role = 'business_admin' AND business_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS notifications_dedupe_uidx
  ON public.notifications (
    recipient_role,
    COALESCE(business_id, '00000000-0000-0000-0000-000000000000'::uuid),
    dedupe_key
  )
  WHERE dedupe_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS notifications_list_idx
  ON public.notifications (recipient_role, business_id, created_at DESC);

CREATE INDEX IF NOT EXISTS notifications_unread_idx
  ON public.notifications (recipient_role, business_id, is_read, created_at DESC);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS notifications_super_admin_select ON public.notifications;
CREATE POLICY notifications_super_admin_select ON public.notifications
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    AND recipient_role = 'super_admin'
  );

DROP POLICY IF EXISTS notifications_super_admin_update ON public.notifications;
CREATE POLICY notifications_super_admin_update ON public.notifications
  FOR UPDATE TO authenticated
  USING (
    public.is_super_admin()
    AND recipient_role = 'super_admin'
  )
  WITH CHECK (
    public.is_super_admin()
    AND recipient_role = 'super_admin'
  );

DROP POLICY IF EXISTS notifications_business_select ON public.notifications;
CREATE POLICY notifications_business_select ON public.notifications
  FOR SELECT TO authenticated
  USING (
    recipient_role = 'business_admin'
    AND business_id = public.current_business_id()
    AND public.business_access_is_active()
  );

DROP POLICY IF EXISTS notifications_business_update ON public.notifications;
CREATE POLICY notifications_business_update ON public.notifications
  FOR UPDATE TO authenticated
  USING (
    recipient_role = 'business_admin'
    AND business_id = public.current_business_id()
    AND public.business_access_is_active()
  )
  WITH CHECK (
    recipient_role = 'business_admin'
    AND business_id = public.current_business_id()
    AND public.business_access_is_active()
  );
