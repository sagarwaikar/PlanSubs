-- Username/password MVP auth. Usernames are application identities; Supabase Auth
-- keeps the corresponding internal email and securely hashes passwords.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS username TEXT;

UPDATE public.profiles
SET username = CASE
  WHEN role = 'super_admin' THEN 'admin'
  ELSE 'user_' || lower(substr(replace(id::text, '-', ''), 1, 12))
END
WHERE username IS NULL OR btrim(username) = '';

ALTER TABLE public.profiles
  ALTER COLUMN username SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS profiles_username_unique
  ON public.profiles (lower(username));

CREATE INDEX IF NOT EXISTS profiles_username_lookup_idx
  ON public.profiles (lower(username));

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  requested_username TEXT;
BEGIN
  requested_username := lower(regexp_replace(COALESCE(NEW.raw_user_meta_data ->> 'username', split_part(COALESCE(NEW.email, ''), '@', 1)), '[^a-z0-9._-]', '', 'g'));
  IF requested_username = '' THEN
    requested_username := 'user_' || lower(substr(replace(NEW.id::text, '-', ''), 1, 12));
  END IF;

  INSERT INTO public.profiles (id, email, username, full_name, phone, role)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    requested_username,
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', ''),
    NULLIF(NEW.raw_user_meta_data ->> 'phone', ''),
    'business_admin'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

-- Only the service role may mutate profile identity, role, and business linkage.
DROP POLICY IF EXISTS profiles_update_service_only ON public.profiles;
CREATE POLICY profiles_update_service_only ON public.profiles
  FOR UPDATE TO service_role USING (true) WITH CHECK (true);

COMMENT ON COLUMN public.profiles.username IS 'Unique WAIKORA login username; passwords are stored only by Supabase Auth.';
