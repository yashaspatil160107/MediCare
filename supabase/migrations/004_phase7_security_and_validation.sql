BEGIN;

-- Phase 7A: bind recognized frequency labels to explicit time counts and move
-- dose creation/status writes behind authenticated, owner-checked RPCs.
-- Existing dose and schedule history is never rewritten or deleted.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.medication_schedule_versions AS schedule
    WHERE schedule.schedule_classification = 'recognized_schedule'
      AND NOT CASE schedule.frequency
        WHEN 'Once daily' THEN pg_catalog.cardinality(schedule.scheduled_times) = 1
        WHEN 'Twice daily' THEN pg_catalog.cardinality(schedule.scheduled_times) = 2
        WHEN 'Three times daily' THEN pg_catalog.cardinality(schedule.scheduled_times) = 3
        WHEN 'Four times daily' THEN pg_catalog.cardinality(schedule.scheduled_times) = 4
        ELSE false
      END
  ) OR EXISTS (
    SELECT 1
    FROM public.medication_schedule_versions AS schedule
    WHERE schedule.schedule_classification = 'recognized_schedule'
      AND pg_catalog.cardinality(schedule.scheduled_times) IS DISTINCT FROM (
        SELECT pg_catalog.count(DISTINCT item.scheduled_time)::integer
        FROM pg_catalog.unnest(schedule.scheduled_times) AS item(scheduled_time)
      )
  ) THEN
    RAISE EXCEPTION 'Existing recognized schedule versions have unsupported frequencies, mismatched time counts, or duplicate times; review them before migration 004.';
  END IF;
END;
$$;

ALTER TABLE public.medication_schedule_versions
  ADD CONSTRAINT medication_schedule_versions_frequency_time_count_check
  CHECK (
    schedule_classification <> 'recognized_schedule'
    OR CASE frequency
      WHEN 'Once daily' THEN pg_catalog.cardinality(scheduled_times) = 1
      WHEN 'Twice daily' THEN pg_catalog.cardinality(scheduled_times) = 2
      WHEN 'Three times daily' THEN pg_catalog.cardinality(scheduled_times) = 3
      WHEN 'Four times daily' THEN pg_catalog.cardinality(scheduled_times) = 4
      ELSE false
    END
  );

-- Keep direct SQL writes subject to the same distinct-time rule as the
-- medication-save RPC. The preflight above stops safely rather than rewriting
-- any existing schedule history.
CREATE OR REPLACE FUNCTION private.validate_phase7_recognized_schedule_times()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_time_count integer;
  v_distinct_time_count integer;
BEGIN
  IF NEW.schedule_classification = 'recognized_schedule' THEN
    SELECT pg_catalog.cardinality(NEW.scheduled_times),
           pg_catalog.count(DISTINCT item.scheduled_time)::integer
      INTO v_time_count, v_distinct_time_count
    FROM pg_catalog.unnest(NEW.scheduled_times) AS item(scheduled_time);

    IF v_time_count IS DISTINCT FROM v_distinct_time_count THEN
      RAISE EXCEPTION USING
        ERRCODE = '23514',
        CONSTRAINT = 'medication_schedule_versions_recognized_times_unique_check',
        MESSAGE = 'Recognized schedules must contain distinct scheduled times.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.validate_phase7_recognized_schedule_times()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS validate_phase7_recognized_schedule_times
  ON public.medication_schedule_versions;
CREATE TRIGGER validate_phase7_recognized_schedule_times
  BEFORE INSERT OR UPDATE OF schedule_classification, scheduled_times
  ON public.medication_schedule_versions
  FOR EACH ROW
  EXECUTE FUNCTION private.validate_phase7_recognized_schedule_times();

-- Authenticated application clients may read their own dose rows, but may not
-- create, update, or delete rows directly. The RPCs below perform all writes.
REVOKE INSERT, UPDATE, DELETE ON TABLE public.medication_doses
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.medication_doses TO authenticated;

DROP POLICY IF EXISTS "Users can add their medication doses" ON public.medication_doses;
DROP POLICY IF EXISTS "Users can update their medication doses" ON public.medication_doses;
DROP POLICY IF EXISTS "Users can delete their medication doses" ON public.medication_doses;

CREATE OR REPLACE FUNCTION public.generate_medication_doses(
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
  v_timezone text;
  v_medication record;
  v_schedule record;
  v_active_start date;
  v_active_end date;
  v_schedule_start date;
  v_schedule_end date;
  v_covered_through date;
  v_candidate_count integer := 0;
  v_inserted_count integer := 0;
  v_skipped_unconfigured_medication_count integer := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '28000', MESSAGE = 'Authentication is required.';
  END IF;
  IF p_start_date IS NULL OR p_end_date IS NULL
     OR NOT pg_catalog.isfinite(p_start_date)
     OR NOT pg_catalog.isfinite(p_end_date)
     OR p_end_date < p_start_date THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Choose a valid finite inclusive date range.';
  END IF;
  IF p_end_date - p_start_date + 1 > 366 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Dose generation is limited to 366 inclusive calendar days.';
  END IF;

  SELECT preference.timezone
    INTO v_timezone
  FROM public.user_preferences AS preference
  WHERE preference.user_id = v_user_id;
  IF v_timezone IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '23502', MESSAGE = 'Save a timezone preference before generating medication doses.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_timezone_names AS known_timezone
    WHERE known_timezone.name = v_timezone
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'The saved timezone is not a supported IANA timezone.';
  END IF;

  -- Lock active medication rows first. Schedule replacement and archiving use
  -- these same parent rows, so this call sees a consistent schedule snapshot.
  FOR v_medication IN
    SELECT medication.id, medication.start_date, medication.end_date
    FROM public.medications AS medication
    WHERE medication.user_id = v_user_id
      AND medication.archived_at IS NULL
      AND medication.start_date <= p_end_date
      AND (medication.end_date IS NULL OR medication.end_date >= p_start_date)
    ORDER BY medication.id
    FOR SHARE OF medication
  LOOP
    v_active_start := greatest(v_medication.start_date, p_start_date);
    v_active_end := least(coalesce(v_medication.end_date, p_end_date), p_end_date);
    v_covered_through := NULL;

    -- An active medication with no schedule history is intentionally skipped.
    -- Do not infer a schedule or create a version during dose generation.
    IF NOT EXISTS (
      SELECT 1
      FROM public.medication_schedule_versions AS existing_schedule
      WHERE existing_schedule.user_id = v_user_id
        AND existing_schedule.medication_id = v_medication.id
    ) THEN
      v_skipped_unconfigured_medication_count := v_skipped_unconfigured_medication_count + 1;
      CONTINUE;
    END IF;

    FOR v_schedule IN
      SELECT schedule.id, schedule.frequency, schedule.schedule_classification,
             schedule.scheduled_times, schedule.timezone,
             schedule.effective_start_date, schedule.effective_end_date
      FROM public.medication_schedule_versions AS schedule
      WHERE schedule.user_id = v_user_id
        AND schedule.medication_id = v_medication.id
        AND schedule.effective_start_date <= v_active_end
        AND (schedule.effective_end_date IS NULL OR schedule.effective_end_date >= v_active_start)
      ORDER BY schedule.effective_start_date
      FOR SHARE OF schedule
    LOOP
      v_schedule_start := greatest(v_schedule.effective_start_date, v_active_start);
      v_schedule_end := least(coalesce(v_schedule.effective_end_date, v_active_end), v_active_end);

      IF v_covered_through IS NULL THEN
        IF v_schedule_start <> v_active_start THEN
          RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'A medication schedule version is missing for part of the requested active date range.';
        END IF;
      ELSE
        IF v_schedule_start <= v_covered_through THEN
          RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Medication schedule versions overlap in the requested date range.';
        END IF;
        IF v_schedule_start > v_covered_through + 1 THEN
          RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'A medication schedule version is missing for part of the requested active date range.';
        END IF;
      END IF;
      v_covered_through := v_schedule_end;

      IF v_schedule.schedule_classification = 'recognized_schedule' THEN
        IF v_schedule.timezone <> v_timezone THEN
          RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'A recognized schedule uses a different timezone. Save a matching schedule version before generation.';
        END IF;
        IF NOT (CASE v_schedule.frequency
          WHEN 'Once daily' THEN pg_catalog.cardinality(v_schedule.scheduled_times) = 1
          WHEN 'Twice daily' THEN pg_catalog.cardinality(v_schedule.scheduled_times) = 2
          WHEN 'Three times daily' THEN pg_catalog.cardinality(v_schedule.scheduled_times) = 3
          WHEN 'Four times daily' THEN pg_catalog.cardinality(v_schedule.scheduled_times) = 4
          ELSE false
        END) THEN
          RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'A recognized schedule frequency does not match its scheduled-time count.';
        END IF;
      END IF;
    END LOOP;

    IF v_covered_through IS DISTINCT FROM v_active_end THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'A medication schedule version is missing for part of the requested active date range.';
    END IF;
  END LOOP;

  -- Reject nonexistent wall-clock times on daylight-saving transitions rather
  -- than silently dropping doses. Ambiguous fall-back times use PostgreSQL's
  -- standard-time resolution, matching the existing JavaScript generator.
  IF EXISTS (
    SELECT 1
    FROM public.medications AS medication
    JOIN public.medication_schedule_versions AS schedule
      ON schedule.user_id = medication.user_id
     AND schedule.medication_id = medication.id
    CROSS JOIN LATERAL pg_catalog.generate_series(
      greatest(medication.start_date, schedule.effective_start_date, p_start_date)::timestamp without time zone,
      least(coalesce(medication.end_date, p_end_date), coalesce(schedule.effective_end_date, p_end_date), p_end_date)::timestamp without time zone,
      interval '1 day'
    ) AS generated(day_timestamp)
    CROSS JOIN LATERAL pg_catalog.unnest(schedule.scheduled_times) AS times(local_time)
    WHERE medication.user_id = v_user_id
      AND medication.archived_at IS NULL
      AND schedule.schedule_classification = 'recognized_schedule'
      AND schedule.timezone = v_timezone
      AND medication.start_date <= p_end_date
      AND (medication.end_date IS NULL OR medication.end_date >= p_start_date)
      AND schedule.effective_start_date <= p_end_date
      AND (schedule.effective_end_date IS NULL OR schedule.effective_end_date >= p_start_date)
      AND (((generated.day_timestamp::date + times.local_time) AT TIME ZONE v_timezone) AT TIME ZONE v_timezone)
          IS DISTINCT FROM (generated.day_timestamp::date + times.local_time)
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'A scheduled local time does not exist because of a daylight-saving transition; review the schedule times.';
  END IF;

  WITH candidates AS MATERIALIZED (
    SELECT medication.user_id,
           medication.id AS medication_id,
           schedule.id AS schedule_version_id,
           generated.day_timestamp::date AS scheduled_local_date,
           times.local_time AS scheduled_local_time,
           schedule.timezone,
           ((generated.day_timestamp::date + times.local_time) AT TIME ZONE schedule.timezone) AS scheduled_at
    FROM public.medications AS medication
    JOIN public.medication_schedule_versions AS schedule
      ON schedule.user_id = medication.user_id
     AND schedule.medication_id = medication.id
    CROSS JOIN LATERAL pg_catalog.generate_series(
      greatest(medication.start_date, schedule.effective_start_date, p_start_date)::timestamp without time zone,
      least(coalesce(medication.end_date, p_end_date), coalesce(schedule.effective_end_date, p_end_date), p_end_date)::timestamp without time zone,
      interval '1 day'
    ) AS generated(day_timestamp)
    CROSS JOIN LATERAL pg_catalog.unnest(schedule.scheduled_times) AS times(local_time)
    WHERE medication.user_id = v_user_id
      AND medication.archived_at IS NULL
      AND schedule.schedule_classification = 'recognized_schedule'
      AND schedule.timezone = v_timezone
      AND medication.start_date <= p_end_date
      AND (medication.end_date IS NULL OR medication.end_date >= p_start_date)
      AND schedule.effective_start_date <= p_end_date
      AND (schedule.effective_end_date IS NULL OR schedule.effective_end_date >= p_start_date)
  ), inserted AS (
    INSERT INTO public.medication_doses (
      user_id, medication_id, schedule_version_id,
      scheduled_local_date, scheduled_local_time, timezone, scheduled_at,
      status, marked_at
    )
    SELECT candidates.user_id, candidates.medication_id, candidates.schedule_version_id,
           candidates.scheduled_local_date, candidates.scheduled_local_time,
           candidates.timezone, candidates.scheduled_at, 'scheduled', NULL
    FROM candidates
    ON CONFLICT (schedule_version_id, scheduled_local_date, scheduled_local_time, timezone)
    DO NOTHING
    RETURNING id
  )
  SELECT (SELECT pg_catalog.count(*)::integer FROM candidates),
         (SELECT pg_catalog.count(*)::integer FROM inserted)
    INTO v_candidate_count, v_inserted_count;

  RETURN pg_catalog.jsonb_build_object(
    'start_date', p_start_date,
    'end_date', p_end_date,
    'timezone', v_timezone,
    'candidate_count', v_candidate_count,
    'inserted_count', v_inserted_count,
    'skipped_unconfigured_medication_count', v_skipped_unconfigured_medication_count
  );
END;
$$;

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
  SET status = 'taken', marked_at = pg_catalog.now()
  WHERE dose.id = p_dose_id
    AND dose.user_id = v_user_id
    AND dose.status = 'scheduled'
  RETURNING dose.* INTO v_dose;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'The dose is not available or is no longer scheduled.';
  END IF;
  RETURN pg_catalog.to_jsonb(v_dose);
END;
$$;

REVOKE ALL ON FUNCTION public.generate_medication_doses(date, date)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.generate_medication_doses(date, date) TO authenticated;

REVOKE ALL ON FUNCTION public.mark_medication_dose_taken(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.mark_medication_dose_taken(uuid) TO authenticated;

COMMIT;
