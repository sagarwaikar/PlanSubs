ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS leads_management_enabled BOOLEAN NOT NULL DEFAULT TRUE;

COMMENT ON COLUMN public.businesses.leads_management_enabled IS
  'Super Admin-controlled availability of Leads and Public Enquiry for this business.';

-- Public enquiries must obey the independent Leads feature and remain independent of SaaS payment status.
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
      AND coalesce(leads_management_enabled, TRUE) = TRUE
      AND public_enquiry_enabled = TRUE
      AND coalesce(account_status, status, 'active') = 'active'
    LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'form_unavailable';
  END IF;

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
