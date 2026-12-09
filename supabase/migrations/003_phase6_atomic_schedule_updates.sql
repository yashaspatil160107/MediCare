BEGIN;

-- Phase 6B Step 3: atomic medication/schedule writes and database invariants.
-- This migration preserves schedule history and does not touch medication_doses.

-- Stop before changing permissions or constraints if existing rows need review.
do $$
begin
  if exists (
    select 1
    from public.medication_schedule_versions as schedule
    where (schedule.schedule_classification = 'recognized_schedule'
           and coalesce(pg_catalog.cardinality(schedule.scheduled_times), 0) = 0)
       or (schedule.schedule_classification in ('as_needed', 'needs_confirmation')
           and pg_catalog.cardinality(schedule.scheduled_times) <> 0)
  ) then
    raise exception 'Existing medication schedule versions violate classification/time rules; review them before applying migration 003.';
  end if;

  if exists (
    select 1
    from public.medication_schedule_versions as older
    join public.medication_schedule_versions as newer
      on newer.user_id = older.user_id
     and newer.medication_id = older.medication_id
     and newer.id <> older.id
     and pg_catalog.daterange(older.effective_start_date, older.effective_end_date, '[]')
         && pg_catalog.daterange(newer.effective_start_date, newer.effective_end_date, '[]')
  ) then
    raise exception 'Existing medication schedule versions overlap; review and close affected versions before applying migration 003.';
  end if;
end;
$$;

-- Preserve an existing extension's schema. The exclusion constraint below
-- resolves and schema-qualifies its UUID GiST operator class from the catalog.
create extension if not exists btree_gist;

alter table public.medication_schedule_versions
  add constraint medication_schedule_versions_classification_times_check
  check (
    (
      schedule_classification = 'recognized_schedule'
      and pg_catalog.cardinality(scheduled_times) > 0
      and (pg_catalog.array_ndims(scheduled_times) is null or pg_catalog.array_ndims(scheduled_times) = 1)
      and not (scheduled_times @> array['24:00:00'::time])
    )
    or (
      schedule_classification in ('as_needed', 'needs_confirmation')
      and pg_catalog.cardinality(scheduled_times) = 0
    )
  );

do $$
declare
  v_opclass_schema text;
  v_opclass_name text;
begin
  select namespace.nspname, operator_class.opcname
    into v_opclass_schema, v_opclass_name
  from pg_catalog.pg_extension as extension
  join pg_catalog.pg_depend as dependency
    on dependency.refclassid = 'pg_catalog.pg_extension'::pg_catalog.regclass
   and dependency.refobjid = extension.oid
   and dependency.classid = 'pg_catalog.pg_opclass'::pg_catalog.regclass
   and dependency.deptype = 'e'
  join pg_catalog.pg_opclass as operator_class on operator_class.oid = dependency.objid
  join pg_catalog.pg_namespace as namespace on namespace.oid = operator_class.opcnamespace
  join pg_catalog.pg_am as access_method on access_method.oid = operator_class.opcmethod
  where extension.extname = 'btree_gist'
    and access_method.amname = 'gist'
    and operator_class.opcintype = 'pg_catalog.uuid'::pg_catalog.regtype
  limit 1;

  if v_opclass_schema is null or v_opclass_name is null then
    raise exception 'btree_gist must provide a UUID GiST operator class before migration 003 can continue.';
  end if;

  execute pg_catalog.format(
    'alter table public.medication_schedule_versions add constraint medication_schedule_versions_no_overlapping_periods exclude using gist (user_id %I.%I with =, medication_id %I.%I with =, (pg_catalog.daterange(effective_start_date, effective_end_date, %L)) with &&)',
    v_opclass_schema, v_opclass_name,
    v_opclass_schema, v_opclass_name,
    '[]'
  );
end;
$$;

-- Schedule versions remain readable, but all authenticated writes must go
-- through the atomic RPC below. Existing owner-scoped RLS policies remain in
-- place as defense in depth.
revoke insert, update on table public.medication_schedule_versions from public, anon, authenticated, service_role;

-- Keep ordinary profile edits and archiving available, but require the RPC for
-- every field that affects the medication's active schedule period or cadence.
revoke insert on table public.medications from public, anon, authenticated;
revoke update on table public.medications from public, anon, authenticated;
revoke update (frequency, scheduled_times, start_date, end_date)
  on table public.medications from public, anon, authenticated;
grant update (name, strength, dosage_instructions, dosage_form, notes, archived_at)
  on table public.medications to authenticated;

create or replace function public.save_medication_with_schedule(
  p_medication_id uuid,
  p_medication_values jsonb,
  p_schedule_classification text,
  p_effective_start_date date,
  p_effective_end_date date,
  p_confirmed boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_medication public.medications%rowtype;
  v_schedule public.medication_schedule_versions%rowtype;
  v_latest record;
  v_frequency text;
  v_medication_times text[];
  v_schedule_times time[];
  v_start_date date;
  v_end_date date;
  v_dosage_form text;
  v_notes text;
  v_timezone text;
  v_key text;
  v_allowed_keys constant text[] := array[
    'name', 'strength', 'dosage_instructions', 'dosage_form',
    'frequency', 'scheduled_times', 'start_date', 'end_date', 'notes'
  ];
begin
  if v_user_id is null then
    raise exception using errcode = '28000', message = 'Authentication is required.';
  end if;
  if p_confirmed is distinct from true then
    raise exception using errcode = '22023', message = 'The schedule must be explicitly confirmed.';
  end if;
  if p_schedule_classification is null
     or p_schedule_classification not in ('recognized_schedule', 'as_needed', 'needs_confirmation') then
    raise exception using errcode = '22023', message = 'Unsupported schedule classification.';
  end if;
  if p_effective_start_date is null
     or not pg_catalog.isfinite(p_effective_start_date)
     or (p_effective_end_date is not null and p_effective_end_date < p_effective_start_date) then
    raise exception using errcode = '22023', message = 'The schedule effective date range is invalid.';
  end if;
  if p_effective_end_date is not null and not pg_catalog.isfinite(p_effective_end_date) then
    raise exception using errcode = '22023', message = 'The schedule effective date range must use finite dates.';
  end if;
  if pg_catalog.jsonb_typeof(p_medication_values) is distinct from 'object'
     or not (p_medication_values ?& v_allowed_keys) then
    raise exception using errcode = '22023', message = 'Medication values are incomplete.';
  end if;
  for v_key in select pg_catalog.jsonb_object_keys(p_medication_values)
  loop
    if not (v_key = any(v_allowed_keys)) then
      raise exception using errcode = '22023', message = 'Medication values contain unsupported fields.';
    end if;
  end loop;
  if pg_catalog.jsonb_typeof(p_medication_values -> 'scheduled_times') is distinct from 'array' then
    raise exception using errcode = '22023', message = 'Scheduled times must be provided as an array.';
  end if;

  v_frequency := p_medication_values ->> 'frequency';
  if p_schedule_classification = 'recognized_schedule'
     and (v_frequency is null or v_frequency not in ('Once daily', 'Twice daily', 'Three times daily', 'Four times daily')) then
    raise exception using errcode = '22023', message = 'Recognized schedules require one of the supported structured frequencies.';
  end if;
  v_start_date := (p_medication_values ->> 'start_date')::date;
  v_end_date := (p_medication_values ->> 'end_date')::date;
  if v_start_date is null or not pg_catalog.isfinite(v_start_date)
     or (v_end_date is not null and not pg_catalog.isfinite(v_end_date)) then
    raise exception using errcode = '22023', message = 'Medication active dates must be finite calendar dates.';
  end if;
  v_dosage_form := p_medication_values ->> 'dosage_form';
  v_notes := p_medication_values ->> 'notes';

  select coalesce(pg_catalog.array_agg(item.value order by item.ordinality), array[]::text[])
    into v_medication_times
  from pg_catalog.jsonb_array_elements_text(p_medication_values -> 'scheduled_times')
       with ordinality as item(value, ordinality);

  if pg_catalog.array_position(v_medication_times, null) is not null
     or exists (
       select 1
       from pg_catalog.unnest(v_medication_times) as item(value)
       where item.value !~ '^(0[0-9]|1[0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9](\.[0-9]{1,3})?)?$'
     ) then
    raise exception using errcode = '22023', message = 'Scheduled times must use valid 24-hour clock values.';
  end if;

  select coalesce(pg_catalog.array_agg(item.value::time order by item.ordinality), array[]::time[])
    into v_schedule_times
  from pg_catalog.unnest(v_medication_times) with ordinality as item(value, ordinality);

  if (select pg_catalog.count(*) from pg_catalog.unnest(v_schedule_times))
     <> (select pg_catalog.count(distinct item.value) from pg_catalog.unnest(v_schedule_times) as item(value)) then
    raise exception using errcode = '22023', message = 'Scheduled times must be unique.';
  end if;
  if p_schedule_classification = 'recognized_schedule'
     and pg_catalog.cardinality(v_schedule_times) = 0 then
    raise exception using errcode = '22023', message = 'A recognized schedule requires at least one scheduled time.';
  end if;
  if p_schedule_classification in ('as_needed', 'needs_confirmation')
     and pg_catalog.cardinality(v_schedule_times) <> 0 then
    raise exception using errcode = '22023', message = 'As-needed and needs-confirmation schedules cannot have scheduled times.';
  end if;

  select preference.timezone into v_timezone
  from public.user_preferences as preference
  where preference.user_id = v_user_id;
  if v_timezone is null then
    raise exception using errcode = '23502', message = 'Save a timezone preference before saving a medication schedule.';
  end if;

  if p_medication_id is null then
    insert into public.medications (
      user_id, name, strength, dosage_instructions, dosage_form, frequency,
      scheduled_times, start_date, end_date, notes
    ) values (
      v_user_id,
      p_medication_values ->> 'name',
      p_medication_values ->> 'strength',
      p_medication_values ->> 'dosage_instructions',
      v_dosage_form,
      v_frequency,
      v_medication_times,
      v_start_date,
      v_end_date,
      v_notes
    ) returning * into v_medication;
  else
    select medication.* into v_medication
    from public.medications as medication
    where medication.id = p_medication_id
      and medication.user_id = v_user_id
      and medication.archived_at is null
    for update;
    if not found then
      raise exception using errcode = 'P0002', message = 'The active medication was not found for this account.';
    end if;

    update public.medications as medication
    set name = p_medication_values ->> 'name',
        strength = p_medication_values ->> 'strength',
        dosage_instructions = p_medication_values ->> 'dosage_instructions',
        dosage_form = v_dosage_form,
        frequency = v_frequency,
        scheduled_times = v_medication_times,
        start_date = v_start_date,
        end_date = v_end_date,
        notes = v_notes
    where medication.id = p_medication_id
      and medication.user_id = v_user_id
      and medication.archived_at is null
    returning medication.* into v_medication;
  end if;

  if p_effective_start_date < v_medication.start_date
     or (v_medication.end_date is not null and p_effective_start_date > v_medication.end_date)
     or (p_effective_end_date is not null and v_medication.end_date is not null
         and p_effective_end_date > v_medication.end_date) then
    raise exception using errcode = '22023', message = 'Schedule effective dates must fall within the medication active dates.';
  end if;

  select schedule.id, schedule.effective_start_date, schedule.effective_end_date
    into v_latest
  from public.medication_schedule_versions as schedule
  where schedule.user_id = v_user_id
    and schedule.medication_id = v_medication.id
  order by schedule.effective_start_date desc
  limit 1
  for update;

  if found then
    if p_effective_start_date <= v_latest.effective_start_date then
      raise exception using errcode = '22023', message = 'A replacement schedule must start after the latest saved version.';
    end if;
    if v_latest.effective_end_date is null or v_latest.effective_end_date >= p_effective_start_date then
      update public.medication_schedule_versions as schedule
      set effective_end_date = p_effective_start_date - 1
      where schedule.id = v_latest.id
        and schedule.user_id = v_user_id
        and schedule.medication_id = v_medication.id;
    end if;
  end if;

  insert into public.medication_schedule_versions (
    user_id, medication_id, frequency, schedule_classification,
    scheduled_times, timezone, effective_start_date, effective_end_date
  ) values (
    v_user_id, v_medication.id, v_medication.frequency, p_schedule_classification,
    v_schedule_times, v_timezone, p_effective_start_date, p_effective_end_date
  ) returning * into v_schedule;

  return pg_catalog.jsonb_build_object(
    'medication', pg_catalog.to_jsonb(v_medication),
    'schedule_version', pg_catalog.to_jsonb(v_schedule)
  );
end;
$$;

revoke all on function public.save_medication_with_schedule(uuid, jsonb, text, date, date, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.save_medication_with_schedule(uuid, jsonb, text, date, date, boolean)
  to authenticated;

COMMIT;
