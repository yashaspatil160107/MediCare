BEGIN;

-- Consent-based, read-only caregiver access for the Phase 7 MVP.
-- Invitations are in-app only; this migration does not send email.

CREATE TABLE public.caregiver_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  caregiver_id uuid REFERENCES auth.users (id) ON DELETE CASCADE,
  invited_email text NOT NULL,
  share_medications boolean NOT NULL DEFAULT false,
  share_schedules boolean NOT NULL DEFAULT false,
  share_dose_status boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'declined', 'revoked')),
  consented_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  revoked_at timestamptz,
  CONSTRAINT caregiver_connections_email_normalized
    CHECK (invited_email = lower(btrim(invited_email)) AND invited_email <> ''),
  CONSTRAINT caregiver_connections_scope_required
    CHECK (share_medications OR share_schedules OR share_dose_status),
  CONSTRAINT caregiver_connections_not_self
    CHECK (caregiver_id IS NULL OR caregiver_id <> patient_id),
  CONSTRAINT caregiver_connections_pending_unbound
    CHECK (status <> 'pending' OR caregiver_id IS NULL),
  CONSTRAINT caregiver_connections_accepted_bound
    CHECK (status <> 'accepted' OR caregiver_id IS NOT NULL),
  CONSTRAINT caregiver_connections_declined_unbound
    CHECK (status <> 'declined' OR caregiver_id IS NULL),
  CONSTRAINT caregiver_connections_consent_state
    CHECK (
      (status IN ('pending', 'declined') AND consented_at IS NULL)
      OR (status = 'accepted' AND consented_at IS NOT NULL)
      OR status = 'revoked'
    )
);

CREATE UNIQUE INDEX caregiver_connections_one_active_invite_idx
  ON public.caregiver_connections (patient_id, invited_email)
  WHERE status IN ('pending', 'accepted');
CREATE INDEX caregiver_connections_patient_created_idx
  ON public.caregiver_connections (patient_id, created_at DESC);
CREATE INDEX caregiver_connections_caregiver_status_idx
  ON public.caregiver_connections (caregiver_id, status)
  WHERE caregiver_id IS NOT NULL;
CREATE INDEX caregiver_connections_pending_email_idx
  ON public.caregiver_connections (invited_email, created_at DESC)
  WHERE status = 'pending';

ALTER TABLE public.caregiver_connections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.caregiver_connections FROM PUBLIC, anon, authenticated, service_role;

-- Read policies are defense in depth. Application roles receive no direct
-- table privileges; access is exposed only through the owner-checked RPCs.
CREATE POLICY caregiver_connections_visible_to_participants
  ON public.caregiver_connections FOR SELECT TO authenticated
  USING (
    patient_id = (SELECT auth.uid())
    OR caregiver_id = (SELECT auth.uid())
  );

CREATE OR REPLACE FUNCTION private.enforce_caregiver_consent_state()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'pending' OR NEW.consented_at IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = '23514',
        CONSTRAINT = 'caregiver_connections_consent_state',
        MESSAGE = 'A caregiver invitation must be pending and have no consent timestamp.';
    END IF;
    RETURN NEW;
  END IF;

  IF (OLD.status IN ('declined', 'revoked') AND NEW.status IS DISTINCT FROM OLD.status)
     OR (OLD.status = 'accepted' AND NEW.status NOT IN ('accepted', 'revoked'))
     OR (OLD.status = 'pending' AND NEW.status NOT IN ('pending', 'accepted', 'declined', 'revoked')) THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      CONSTRAINT = 'caregiver_connections_status_transition',
      MESSAGE = 'A declined or revoked caregiver invitation cannot be reused.';
  END IF;

  IF OLD.consented_at IS NOT NULL AND NEW.consented_at IS DISTINCT FROM OLD.consented_at THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      CONSTRAINT = 'caregiver_connections_consent_state',
      MESSAGE = 'A recorded caregiver consent timestamp is immutable.';
  END IF;

  IF OLD.consented_at IS NULL AND NEW.consented_at IS NOT NULL THEN
    IF OLD.status <> 'pending' OR NEW.status <> 'accepted'
       OR NEW.consented_at IS DISTINCT FROM pg_catalog.now() THEN
      RAISE EXCEPTION USING ERRCODE = '23514',
        CONSTRAINT = 'caregiver_connections_consent_state',
        MESSAGE = 'Consent is recorded only when a pending invitation is accepted.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.enforce_caregiver_consent_state() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER enforce_caregiver_consent_state
  BEFORE INSERT OR UPDATE ON public.caregiver_connections
  FOR EACH ROW EXECUTE FUNCTION private.enforce_caregiver_consent_state();

CREATE OR REPLACE FUNCTION public.create_caregiver_invitation(
  p_invited_email text,
  p_share_medications boolean,
  p_share_schedules boolean,
  p_share_dose_status boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_email text := lower(btrim(COALESCE(p_invited_email, '')));
  v_own_email text;
  v_connection public.caregiver_connections%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '28000', MESSAGE = 'Authentication is required.';
  END IF;
  SELECT lower(btrim(COALESCE(account.email, ''))) INTO v_own_email
  FROM auth.users AS account WHERE account.id = v_user_id;
  IF v_email !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Enter a valid caregiver email address.';
  END IF;
  IF v_own_email <> '' AND v_email = v_own_email THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'You cannot invite your own account as a caregiver.';
  END IF;
  IF NOT (COALESCE(p_share_medications, false) OR COALESCE(p_share_schedules, false) OR COALESCE(p_share_dose_status, false)) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Select at least one information category to share.';
  END IF;

  INSERT INTO public.caregiver_connections (
    patient_id, invited_email, share_medications, share_schedules, share_dose_status
  ) VALUES (
    v_user_id, v_email, COALESCE(p_share_medications, false),
    COALESCE(p_share_schedules, false), COALESCE(p_share_dose_status, false)
  ) RETURNING * INTO v_connection;

  RETURN pg_catalog.jsonb_build_object(
    'id', v_connection.id,
    'email', v_connection.invited_email,
    'status', v_connection.status,
    'share_medications', v_connection.share_medications,
    'share_schedules', v_connection.share_schedules,
    'share_dose_status', v_connection.share_dose_status,
    'created_at', v_connection.created_at
  );
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'An active invitation or caregiver connection already exists for this email.';
END;
$$;

CREATE OR REPLACE FUNCTION public.respond_to_caregiver_invitation(
  p_invitation_id uuid,
  p_decision text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_email text;
  v_email_confirmed_at timestamptz;
  v_connection public.caregiver_connections%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '28000', MESSAGE = 'Sign in with the invited email address to respond.';
  END IF;
  SELECT lower(btrim(COALESCE(account.email, ''))), account.email_confirmed_at
    INTO v_email, v_email_confirmed_at
  FROM auth.users AS account WHERE account.id = v_user_id;
  IF COALESCE(v_email, '') = '' OR v_email_confirmed_at IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '28000', MESSAGE = 'Verify the invited email address before responding to this invitation.';
  END IF;
  IF p_decision IS NULL OR p_decision NOT IN ('accept', 'decline') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Choose accept or decline.';
  END IF;

  SELECT connection.* INTO v_connection
  FROM public.caregiver_connections AS connection
  WHERE connection.id = p_invitation_id
    AND connection.status = 'pending'
    AND connection.invited_email = v_email
    AND connection.patient_id <> v_user_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'This invitation is unavailable, expired, or was already used.';
  END IF;

  UPDATE public.caregiver_connections AS connection
  SET status = CASE WHEN p_decision = 'accept' THEN 'accepted' ELSE 'declined' END,
      caregiver_id = CASE WHEN p_decision = 'accept' THEN v_user_id ELSE NULL END,
      consented_at = CASE WHEN p_decision = 'accept' THEN pg_catalog.now() ELSE connection.consented_at END,
      responded_at = pg_catalog.now()
  WHERE connection.id = v_connection.id
  RETURNING connection.* INTO v_connection;

  RETURN pg_catalog.jsonb_build_object('id', v_connection.id, 'status', v_connection.status, 'responded_at', v_connection.responded_at);
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_caregiver_connection(p_connection_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_connection public.caregiver_connections%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '28000', MESSAGE = 'Authentication is required.';
  END IF;

  UPDATE public.caregiver_connections AS connection
  SET status = 'revoked', revoked_at = pg_catalog.now()
  WHERE connection.id = p_connection_id
    AND connection.patient_id = v_user_id
    AND connection.status IN ('pending', 'accepted')
  RETURNING connection.* INTO v_connection;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'This caregiver invitation or connection is unavailable.';
  END IF;
  RETURN pg_catalog.jsonb_build_object('id', v_connection.id, 'status', v_connection.status, 'revoked_at', v_connection.revoked_at);
END;
$$;

CREATE OR REPLACE FUNCTION public.list_caregiver_connections()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_email text;
  v_email_confirmed_at timestamptz;
  v_patient_rows jsonb;
  v_invitation_rows jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '28000', MESSAGE = 'Authentication is required.';
  END IF;
  SELECT lower(btrim(COALESCE(account.email, ''))), account.email_confirmed_at
    INTO v_email, v_email_confirmed_at
  FROM auth.users AS account WHERE account.id = v_user_id;

  SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'id', connection.id,
    'email', connection.invited_email,
    'status', connection.status,
    'share_medications', connection.share_medications,
    'share_schedules', connection.share_schedules,
    'share_dose_status', connection.share_dose_status,
    'created_at', connection.created_at,
    'responded_at', connection.responded_at
  ) ORDER BY connection.created_at DESC), '[]'::jsonb)
  INTO v_patient_rows
  FROM public.caregiver_connections AS connection
  WHERE connection.patient_id = v_user_id;

  SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'id', connection.id,
    'patient_name', COALESCE(NULLIF(pg_catalog.btrim(account.raw_user_meta_data ->> 'full_name'), ''), 'MediCare user'),
    'status', connection.status,
    'share_medications', connection.share_medications,
    'share_schedules', connection.share_schedules,
    'share_dose_status', connection.share_dose_status,
    'created_at', connection.created_at,
    'responded_at', connection.responded_at
  ) ORDER BY connection.created_at DESC), '[]'::jsonb)
  INTO v_invitation_rows
  FROM public.caregiver_connections AS connection
  JOIN auth.users AS account ON account.id = connection.patient_id
  WHERE connection.caregiver_id = v_user_id
     OR (
       connection.status = 'pending'
       AND v_email_confirmed_at IS NOT NULL
       AND v_email <> ''
       AND connection.invited_email = v_email
       AND connection.patient_id <> v_user_id
     );

  RETURN pg_catalog.jsonb_build_object('patient_connections', v_patient_rows, 'caregiver_invitations', v_invitation_rows);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_caregiver_shared_data(
  p_connection_id uuid,
  p_start_date date,
  p_end_date date
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_connection public.caregiver_connections%ROWTYPE;
  v_medications jsonb := '[]'::jsonb;
  v_schedules jsonb := '[]'::jsonb;
  v_doses jsonb := '[]'::jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '28000', MESSAGE = 'Authentication is required.';
  END IF;
  IF p_start_date IS NULL OR p_end_date IS NULL OR p_end_date < p_start_date
     OR NOT pg_catalog.isfinite(p_start_date) OR NOT pg_catalog.isfinite(p_end_date)
     OR p_end_date - p_start_date + 1 > 366 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Choose a valid date range of 366 days or less.';
  END IF;

  SELECT connection.* INTO v_connection
  FROM public.caregiver_connections AS connection
  WHERE connection.id = p_connection_id
    AND connection.caregiver_id = v_user_id
    AND connection.status = 'accepted'
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'This patient has not authorized caregiver access.';
  END IF;

  IF v_connection.share_medications THEN
    SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'name', medication.name, 'strength', medication.strength
    ) ORDER BY medication.name), '[]'::jsonb)
    INTO v_medications
    FROM public.medications AS medication
    WHERE medication.user_id = v_connection.patient_id AND medication.archived_at IS NULL;
  END IF;

  IF v_connection.share_schedules THEN
    SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'medication_name', medication.name,
      'frequency', schedule.frequency,
      'classification', schedule.schedule_classification,
      'scheduled_times', schedule.scheduled_times,
      'timezone', schedule.timezone,
      'effective_start_date', schedule.effective_start_date,
      'effective_end_date', schedule.effective_end_date
    ) ORDER BY medication.name, schedule.effective_start_date), '[]'::jsonb)
    INTO v_schedules
    FROM public.medication_schedule_versions AS schedule
    JOIN public.medications AS medication
      ON medication.id = schedule.medication_id AND medication.user_id = schedule.user_id
    WHERE schedule.user_id = v_connection.patient_id;
  END IF;

  IF v_connection.share_dose_status THEN
    SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'medication_name', medication.name,
      'scheduled_local_date', dose.scheduled_local_date,
      'scheduled_local_time', dose.scheduled_local_time,
      'timezone', dose.timezone,
      'status', dose.status
    ) ORDER BY dose.scheduled_local_date DESC, dose.scheduled_local_time DESC), '[]'::jsonb)
    INTO v_doses
    FROM public.medication_doses AS dose
    JOIN public.medications AS medication
      ON medication.id = dose.medication_id AND medication.user_id = dose.user_id
    WHERE dose.user_id = v_connection.patient_id
      AND dose.scheduled_local_date BETWEEN p_start_date AND p_end_date;
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'patient_name', COALESCE(NULLIF(pg_catalog.btrim((SELECT account.raw_user_meta_data ->> 'full_name' FROM auth.users AS account WHERE account.id = v_connection.patient_id)), ''), 'MediCare user'),
    'period', pg_catalog.jsonb_build_object('start_date', p_start_date, 'end_date', p_end_date),
    'medications', v_medications,
    'schedules', v_schedules,
    'doses', v_doses
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_caregiver_invitation(text, boolean, boolean, boolean) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.respond_to_caregiver_invitation(uuid, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.revoke_caregiver_connection(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.list_caregiver_connections() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.get_caregiver_shared_data(uuid, date, date) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_caregiver_invitation(text, boolean, boolean, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.respond_to_caregiver_invitation(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_caregiver_connection(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_caregiver_connections() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_caregiver_shared_data(uuid, date, date) TO authenticated;

COMMIT;
