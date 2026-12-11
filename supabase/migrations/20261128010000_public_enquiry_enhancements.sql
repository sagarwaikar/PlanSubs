-- ==============================================================================
-- WAIKORA — SIMPLE PUBLIC ENQUIRY FORM ENHANCEMENTS
-- ==============================================================================
-- Reuses existing businesses and leads tables without duplicating core schemas.

-- 1. Configurable "Interested In" dropdown options on businesses
ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS public_enquiry_options JSONB NOT NULL DEFAULT '[]'::jsonb;

-- 2. Direct interested_service & latest_enquiry_at columns on existing leads table
ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS interested_service TEXT,
  ADD COLUMN IF NOT EXISTS latest_enquiry_at TIMESTAMPTZ;

-- 3. Update public_enquiry_submissions consent_at to default to NOW()
ALTER TABLE public.public_enquiry_submissions
  ALTER COLUMN consent_at SET DEFAULT NOW();

-- 4. Update submit_public_enquiry RPC:
--    - Validates active business + enabled public enquiry form
--    - Inserts new lead with status = 'new' and source = 'public_enquiry_form'
--    - On duplicate mobile number for the same business:
--        * Never overwrites existing lead status, follow-up date, or existing notes
--        * Guards against rapid accidental double-clicks (< 60 seconds)
--        * Appends repeat enquiry details non-destructively to notes
CREATE OR REPLACE FUNCTION public.submit_public_enquiry(
  p_slug TEXT,
  p_full_name TEXT,
  p_phone TEXT,
  p_email TEXT DEFAULT '',
  p_interested_service TEXT DEFAULT '',
  p_message TEXT DEFAULT '',
  p_consent_at TIMESTAMPTZ DEFAULT NOW()
) RETURNS TABLE(lead_id UUID, was_duplicate BOOLEAN)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  target_business businesses%ROWTYPE;
  target_lead leads%ROWTYPE;
  normalized_phone TEXT;
  recent_duplicate BOOLEAN := FALSE;
  repeat_entry TEXT;
  clean_service TEXT := nullif(btrim(coalesce(p_interested_service, '')), '');
  clean_message TEXT := nullif(btrim(coalesce(p_message, '')), '');
  clean_email TEXT := nullif(btrim(coalesce(p_email, '')), '');
  now_ts TIMESTAMPTZ := coalesce(p_consent_at, NOW());
BEGIN
  SELECT * INTO target_business FROM businesses
    WHERE public_enquiry_slug = lower(btrim(p_slug))
      AND public_enquiry_enabled = TRUE
      AND coalesce(account_status, status, 'active') = 'active'
    LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'form_unavailable';
  END IF;

  normalized_phone := regexp_replace(p_phone, '[^0-9]', '', 'g');

  SELECT * INTO target_lead FROM leads l
    WHERE l.business_id = target_business.id
      AND regexp_replace(l.phone, '[^0-9]', '', 'g') = normalized_phone
    ORDER BY l.created_at ASC
    LIMIT 1;

  IF FOUND THEN
    -- Prevent accidental duplicate submissions caused by repeated button clicks (< 60s)
    SELECT EXISTS (
      SELECT 1 FROM public_enquiry_submissions s
      WHERE s.business_id = target_business.id
        AND s.lead_id = target_lead.id
        AND s.submitted_at > NOW() - INTERVAL '60 seconds'
    ) INTO recent_duplicate;

    IF NOT recent_duplicate THEN
      INSERT INTO public_enquiry_submissions(
        business_id, lead_id, full_name, phone, email, interested_service, message, consent_at
      ) VALUES (
        target_business.id, target_lead.id, p_full_name, p_phone, clean_email, clean_service, clean_message, now_ts
      );

      repeat_entry := '[Repeat Public Enquiry ' || to_char(now_ts AT TIME ZONE 'Asia/Kolkata', 'DD Mon YYYY HH12:MI AM') || ']';
      IF clean_service IS NOT NULL THEN
        repeat_entry := repeat_entry || ' Interested in: ' || clean_service || '.';
      END IF;
      IF clean_message IS NOT NULL THEN
        repeat_entry := repeat_entry || ' ' || clean_message;
      END IF;

      -- Preserve existing status, follow-up date, and notes; only append repeat enquiry log
      UPDATE leads
      SET
        interested_service = coalesce(clean_service, interested_service),
        latest_enquiry_at = now_ts,
        notes = CASE
          WHEN notes IS NULL OR btrim(notes) = '' THEN repeat_entry
          ELSE notes || E'\n' || repeat_entry
        END
      WHERE id = target_lead.id AND business_id = target_business.id;
    END IF;

    RETURN QUERY SELECT target_lead.id, TRUE;
    RETURN;
  END IF;

  INSERT INTO leads(
    business_id, full_name, phone, email, source, status, interested_service, latest_enquiry_at, notes
  ) VALUES (
    target_business.id,
    p_full_name,
    p_phone,
    clean_email,
    'public_enquiry_form',
    'new',
    clean_service,
    now_ts,
    clean_message
  )
  RETURNING * INTO target_lead;

  INSERT INTO public_enquiry_submissions(
    business_id, lead_id, full_name, phone, email, interested_service, message, consent_at
  ) VALUES (
    target_business.id, target_lead.id, p_full_name, p_phone, clean_email, clean_service, clean_message, now_ts
  );

  RETURN QUERY SELECT target_lead.id, FALSE;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_public_enquiry(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_public_enquiry(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ) TO service_role;
