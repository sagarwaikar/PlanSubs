-- Additive GPS verification metadata for strict QR attendance.
ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS attendance_latitude NUMERIC(9, 6),
  ADD COLUMN IF NOT EXISTS attendance_longitude NUMERIC(9, 6),
  ADD COLUMN IF NOT EXISTS attendance_location_accuracy_m NUMERIC(8, 2),
  ADD COLUMN IF NOT EXISTS attendance_location_updated_at TIMESTAMPTZ;

ALTER TABLE public.businesses
  DROP CONSTRAINT IF EXISTS businesses_attendance_latitude_check,
  DROP CONSTRAINT IF EXISTS businesses_attendance_longitude_check,
  DROP CONSTRAINT IF EXISTS businesses_attendance_location_accuracy_check;

ALTER TABLE public.businesses
  ADD CONSTRAINT businesses_attendance_latitude_check
    CHECK (attendance_latitude IS NULL OR attendance_latitude BETWEEN -90 AND 90),
  ADD CONSTRAINT businesses_attendance_longitude_check
    CHECK (attendance_longitude IS NULL OR attendance_longitude BETWEEN -180 AND 180),
  ADD CONSTRAINT businesses_attendance_location_accuracy_check
    CHECK (attendance_location_accuracy_m IS NULL OR attendance_location_accuracy_m >= 0);

ALTER TABLE public.member_attendance
  ADD COLUMN IF NOT EXISTS gps_verification_status TEXT,
  ADD COLUMN IF NOT EXISTS gps_distance_m NUMERIC(10, 2),
  ADD COLUMN IF NOT EXISTS gps_accuracy_m NUMERIC(8, 2),
  ADD COLUMN IF NOT EXISTS gps_verified_at TIMESTAMPTZ;

ALTER TABLE public.member_attendance
  DROP CONSTRAINT IF EXISTS member_attendance_gps_status_check;

ALTER TABLE public.member_attendance
  ADD CONSTRAINT member_attendance_gps_status_check
    CHECK (gps_verification_status IS NULL OR gps_verification_status IN ('verified'));

CREATE TABLE IF NOT EXISTS public.business_location_audit (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_name TEXT NOT NULL,
  previous_latitude NUMERIC(9, 6),
  previous_longitude NUMERIC(9, 6),
  new_latitude NUMERIC(9, 6) NOT NULL,
  new_longitude NUMERIC(9, 6) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT business_location_audit_latitude_check CHECK (new_latitude BETWEEN -90 AND 90),
  CONSTRAINT business_location_audit_longitude_check CHECK (new_longitude BETWEEN -180 AND 180)
);

ALTER TABLE public.business_location_audit ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS business_location_audit_business_policy ON public.business_location_audit;
CREATE POLICY business_location_audit_business_policy ON public.business_location_audit
  FOR SELECT USING (business_id = public.get_current_business_id() OR public.is_super_admin());

CREATE INDEX IF NOT EXISTS idx_business_location_audit_business_created
  ON public.business_location_audit(business_id, created_at DESC);
