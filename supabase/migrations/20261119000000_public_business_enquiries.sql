-- Public enquiry pages and submissions. Existing lead/member history is retained.
ALTER TABLE businesses
  ADD COLUMN IF NOT EXISTS public_enquiry_slug TEXT,
  ADD COLUMN IF NOT EXISTS public_enquiry_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS business_description TEXT,
  ADD COLUMN IF NOT EXISTS logo_url TEXT,
  ADD COLUMN IF NOT EXISTS public_phone_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS public_email_enabled BOOLEAN NOT NULL DEFAULT FALSE;

CREATE OR REPLACE FUNCTION make_business_enquiry_slug()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  base_slug TEXT;
  candidate TEXT;
  suffix TEXT;
  counter INTEGER := 0;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.public_enquiry_slug IS NOT NULL AND NEW.public_enquiry_slug <> '' THEN
    RETURN NEW;
  END IF;
  IF NEW.public_enquiry_slug IS NOT NULL AND NEW.public_enquiry_slug <> '' THEN
    RETURN NEW;
  END IF;

  base_slug := trim(both '-' from regexp_replace(lower(coalesce(NEW.name, 'business')), '[^a-z0-9]+', '-', 'g'));
  IF base_slug = '' THEN base_slug := 'business'; END IF;
  suffix := lower(substr(replace(uuid_generate_v4()::text, '-', ''), 1, 10));
  candidate := base_slug;
  WHILE EXISTS (SELECT 1 FROM businesses b WHERE b.public_enquiry_slug = candidate AND b.id <> NEW.id) LOOP
    counter := counter + 1;
    candidate := base_slug || '-' || suffix || CASE WHEN counter > 1 THEN '-' || counter::text ELSE '' END;
  END LOOP;
  NEW.public_enquiry_slug := candidate;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS businesses_make_enquiry_slug ON businesses;
CREATE TRIGGER businesses_make_enquiry_slug
  BEFORE INSERT OR UPDATE OF name, public_enquiry_slug ON businesses
  FOR EACH ROW EXECUTE FUNCTION make_business_enquiry_slug();
UPDATE businesses SET public_enquiry_slug = NULL WHERE public_enquiry_slug IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS businesses_public_enquiry_slug_key ON businesses(public_enquiry_slug);

ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_source_check;
ALTER TABLE leads ADD CONSTRAINT leads_source_check CHECK (
  source IN ('walk_in', 'instagram', 'referral', 'google', 'flyer', 'other', 'public_enquiry_form')
);

CREATE TABLE IF NOT EXISTS public_enquiry_submissions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  interested_service TEXT,
  message TEXT,
  consent_at TIMESTAMPTZ NOT NULL,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS public_enquiry_submissions_business_date_idx
  ON public_enquiry_submissions(business_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS public_enquiry_submissions_lead_idx
  ON public_enquiry_submissions(lead_id, submitted_at DESC);
ALTER TABLE public_enquiry_submissions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS public_enquiry_submissions_business_select ON public_enquiry_submissions;
CREATE POLICY public_enquiry_submissions_business_select ON public_enquiry_submissions
  FOR SELECT USING (business_id = public.current_business_id() OR public.is_super_admin());

CREATE TABLE IF NOT EXISTS public_enquiry_rate_limits (
  rate_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS public_enquiry_rate_limits_created_idx ON public_enquiry_rate_limits(created_at);
ALTER TABLE public_enquiry_rate_limits ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION consume_public_enquiry_rate_limit(p_rate_key TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  recent_count INTEGER;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_rate_key));
  DELETE FROM public_enquiry_rate_limits WHERE created_at < NOW() - INTERVAL '1 day';
  SELECT count(*) INTO recent_count FROM public_enquiry_rate_limits
    WHERE rate_key = p_rate_key AND created_at > NOW() - INTERVAL '10 minutes';
  IF recent_count >= 8 THEN RETURN FALSE; END IF;
  INSERT INTO public_enquiry_rate_limits(rate_key) VALUES (p_rate_key);
  RETURN TRUE;
END;
$$;
REVOKE ALL ON FUNCTION consume_public_enquiry_rate_limit(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION consume_public_enquiry_rate_limit(TEXT) TO service_role;

CREATE OR REPLACE FUNCTION submit_public_enquiry(
  p_slug TEXT,
  p_full_name TEXT,
  p_phone TEXT,
  p_email TEXT,
  p_interested_service TEXT,
  p_message TEXT,
  p_consent_at TIMESTAMPTZ
) RETURNS TABLE(lead_id UUID, was_duplicate BOOLEAN)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  target_business businesses%ROWTYPE;
  target_lead leads%ROWTYPE;
  normalized_phone TEXT;
BEGIN
  SELECT * INTO target_business FROM businesses
    WHERE public_enquiry_slug = p_slug AND public_enquiry_enabled = TRUE
      AND coalesce(account_status, status, 'active') = 'active'
    LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'form_unavailable'; END IF;

  normalized_phone := regexp_replace(p_phone, '[^0-9]', '', 'g');
  SELECT * INTO target_lead FROM leads l
    WHERE l.business_id = target_business.id
      AND regexp_replace(l.phone, '[^0-9]', '', 'g') = normalized_phone
    ORDER BY l.created_at ASC LIMIT 1;

  IF FOUND THEN
    INSERT INTO public_enquiry_submissions(business_id, lead_id, full_name, phone, email, interested_service, message, consent_at)
    VALUES (target_business.id, target_lead.id, p_full_name, p_phone, nullif(p_email, ''), nullif(p_interested_service, ''), nullif(p_message, ''), p_consent_at);
    RETURN QUERY SELECT target_lead.id, TRUE;
    RETURN;
  END IF;

  INSERT INTO leads(business_id, full_name, phone, email, source, status, notes)
    VALUES (target_business.id, p_full_name, p_phone, nullif(p_email, ''), 'public_enquiry_form', 'new', nullif(p_message, ''))
    RETURNING * INTO target_lead;
  INSERT INTO public_enquiry_submissions(business_id, lead_id, full_name, phone, email, interested_service, message, consent_at)
    VALUES (target_business.id, target_lead.id, p_full_name, p_phone, nullif(p_email, ''), nullif(p_interested_service, ''), nullif(p_message, ''), p_consent_at);
  RETURN QUERY SELECT target_lead.id, FALSE;
END;
$$;
REVOKE ALL ON FUNCTION submit_public_enquiry(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION submit_public_enquiry(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ) TO service_role;
