BEGIN;

-- Preserve a minimal, append-only application audit of dose status changes.
-- Existing medication_doses rows and scheduled occurrence fields are untouched.
CREATE UNIQUE INDEX IF NOT EXISTS medication_doses_id_user_audit_key
  ON public.medication_doses (id, user_id);

CREATE TABLE public.medication_dose_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dose_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  previous_status text NOT NULL,
  new_status text NOT NULL,
  previous_marked_at timestamptz,
  new_marked_at timestamptz,
  changed_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  changed_by uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  CONSTRAINT medication_dose_status_history_transition_check CHECK (
    (previous_status = 'scheduled' AND new_status = 'taken'
      AND previous_marked_at IS NULL AND new_marked_at IS NOT NULL)
    OR
    (previous_status = 'taken' AND new_status = 'scheduled'
      AND previous_marked_at IS NOT NULL AND new_marked_at IS NULL)
  ),
  CONSTRAINT medication_dose_status_history_actor_owner_check CHECK (changed_by = user_id),
  CONSTRAINT medication_dose_status_history_dose_owner_fk
    FOREIGN KEY (dose_id, user_id)
    REFERENCES public.medication_doses (id, user_id) ON DELETE CASCADE
);

CREATE INDEX medication_dose_status_history_user_changed_idx
  ON public.medication_dose_status_history (user_id, changed_at DESC);
CREATE INDEX medication_dose_status_history_dose_changed_idx
  ON public.medication_dose_status_history (dose_id, changed_at DESC);

ALTER TABLE public.medication_dose_status_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.medication_dose_status_history FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.medication_dose_status_history TO authenticated;
CREATE POLICY "Users can read their dose status history"
  ON public.medication_dose_status_history FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- Replace the Phase 7A operation with a due-time check based on PostgreSQL's
-- clock. The status predicate makes retries and concurrent requests one-way.
CREATE OR REPLACE FUNCTION public.mark_medication_dose_taken(p_dose_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_dose public.medication_doses%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '28000', MESSAGE = 'Authentication is required.';
  END IF;
  IF p_dose_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Select a scheduled dose to update.';
  END IF;

  UPDATE public.medication_doses AS dose
  SET status = 'taken', marked_at = pg_catalog.clock_timestamp()
  WHERE dose.id = p_dose_id
    AND dose.user_id = v_user_id
    AND dose.status = 'scheduled'
    AND dose.scheduled_at <= pg_catalog.clock_timestamp()
  RETURNING dose.* INTO v_dose;

  IF NOT FOUND THEN
    IF EXISTS (
      SELECT 1 FROM public.medication_doses AS dose
      WHERE dose.id = p_dose_id AND dose.user_id = v_user_id
        AND dose.status = 'scheduled'
        AND dose.scheduled_at > pg_catalog.clock_timestamp()
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'This dose is not yet due; wait until its scheduled time.';
    END IF;
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'The dose is not available or is no longer scheduled.';
  END IF;

  INSERT INTO public.medication_dose_status_history (
    dose_id, user_id, previous_status, new_status,
    previous_marked_at, new_marked_at, changed_at, changed_by
  ) VALUES (
    v_dose.id, v_user_id, 'scheduled', 'taken',
    NULL, v_dose.marked_at, v_dose.marked_at, v_user_id
  );

  RETURN pg_catalog.to_jsonb(v_dose);
END;
$$;

CREATE OR REPLACE FUNCTION public.correct_medication_dose_taken(p_dose_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_previous_marked_at timestamptz;
  v_dose public.medication_doses%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '28000', MESSAGE = 'Authentication is required.';
  END IF;
  IF p_dose_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Select a dose to correct.';
  END IF;

  SELECT dose.marked_at INTO v_previous_marked_at
  FROM public.medication_doses AS dose
  WHERE dose.id = p_dose_id
    AND dose.user_id = v_user_id
    AND dose.status = 'taken'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'The dose is not available or is no longer recorded as taken.';
  END IF;

  UPDATE public.medication_doses AS dose
  SET status = 'scheduled', marked_at = NULL
  WHERE dose.id = p_dose_id
    AND dose.user_id = v_user_id
    AND dose.status = 'taken'
  RETURNING dose.* INTO v_dose;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'The dose status changed before the correction could be saved.';
  END IF;

  INSERT INTO public.medication_dose_status_history (
    dose_id, user_id, previous_status, new_status,
    previous_marked_at, new_marked_at, changed_at, changed_by
  ) VALUES (
    v_dose.id, v_user_id, 'taken', 'scheduled',
    v_previous_marked_at, NULL, pg_catalog.clock_timestamp(), v_user_id
  );

  RETURN pg_catalog.to_jsonb(v_dose);
END;
$$;

-- Permanent deletion is available only for archived records with no dose
-- history. Schedule versions may cascade only after that history check passes.
CREATE OR REPLACE FUNCTION public.permanently_delete_archived_medication(p_medication_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_medication public.medications%ROWTYPE;
  v_deleted_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '28000', MESSAGE = 'Authentication is required.';
  END IF;
  IF p_medication_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Select an archived medication to delete.';
  END IF;

  SELECT medication.* INTO v_medication
  FROM public.medications AS medication
  WHERE medication.id = p_medication_id
    AND medication.user_id = v_user_id
    AND medication.archived_at IS NOT NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'The archived medication is unavailable.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.medication_doses AS dose
    WHERE dose.medication_id = v_medication.id
      AND dose.user_id = v_user_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23503', MESSAGE = 'Medication has dose history and cannot be permanently deleted.';
  END IF;

  DELETE FROM public.medications AS medication
  WHERE medication.id = v_medication.id
    AND medication.user_id = v_user_id
    AND medication.archived_at IS NOT NULL
  RETURNING medication.id INTO v_deleted_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'The archived medication could not be deleted.';
  END IF;

  RETURN pg_catalog.jsonb_build_object('id', v_deleted_id, 'user_id', v_user_id, 'deleted', true);
END;
$$;

REVOKE ALL ON FUNCTION public.mark_medication_dose_taken(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.mark_medication_dose_taken(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.correct_medication_dose_taken(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.correct_medication_dose_taken(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.permanently_delete_archived_medication(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.permanently_delete_archived_medication(uuid) TO authenticated;

COMMIT;
