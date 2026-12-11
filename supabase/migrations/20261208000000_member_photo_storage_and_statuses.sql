-- Keep the existing photo_url column for legacy HTTPS/data URL photos.
-- New uploads use a private bucket and a business-scoped object key.
ALTER TABLE public.members
  ADD COLUMN IF NOT EXISTS photo_storage_path TEXT;

ALTER TABLE public.members
  DROP CONSTRAINT IF EXISTS members_status_check;

ALTER TABLE public.members
  ADD CONSTRAINT members_status_check
  CHECK (status IN ('active', 'upcoming', 'expiring_soon', 'grace_period', 'expired', 'inactive'));

ALTER TABLE public.memberships
  DROP CONSTRAINT IF EXISTS memberships_action_type_check;

ALTER TABLE public.memberships
  ADD CONSTRAINT memberships_action_type_check
  CHECK (action_type IN ('initial', 'renewal', 'plan_change', 'extension'));

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'member-photos',
  'member-photos',
  FALSE,
  1048576,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET public = FALSE,
    file_size_limit = 1048576,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];
