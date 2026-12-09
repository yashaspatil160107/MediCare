-- Phase 6A: user timezone preferences, medication archiving, schedule versions,
-- and dose occurrences. This migration intentionally does not generate doses.

-- Medication ownership is already represented by id and user_id. This index
-- allows child rows to reference both values together and enforce ownership.
create unique index if not exists medications_id_user_id_key
  on public.medications (id, user_id);

alter table public.medications
  add column if not exists archived_at timestamptz;

create index if not exists medications_active_user_start_date_idx
  on public.medications (user_id, start_date)
  where archived_at is null;

-- Authenticated clients must archive through UPDATE, never hard-delete a
-- medication and its future history through the existing CRUD path.
drop policy if exists "Users can delete their medications" on public.medications;
revoke delete on table public.medications from public, anon, authenticated, service_role;

create schema if not exists private;

create or replace function private.validate_phase6_timezone()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Accept IANA region identifiers and UTC, while rejecting abbreviations
  -- such as EST that do not identify a stable geographic timezone.
  if new.timezone is null
     or (new.timezone <> 'UTC' and strpos(new.timezone, '/') = 0)
     or not exists (
       select 1
       from pg_catalog.pg_timezone_names as known_timezone
       where known_timezone.name = new.timezone
     ) then
    raise exception 'timezone must be a valid IANA timezone identifier';
  end if;
  return new;
end;
$$;

revoke all on function private.validate_phase6_timezone() from public, anon, authenticated;

create table if not exists public.user_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  timezone text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint user_preferences_timezone_not_blank check (length(btrim(timezone)) > 0)
);

create trigger validate_user_preferences_timezone
  before insert or update on public.user_preferences
  for each row execute function private.validate_phase6_timezone();

create or replace function private.set_user_preferences_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function private.set_user_preferences_updated_at() from public, anon, authenticated;

create trigger set_user_preferences_updated_at
  before update on public.user_preferences
  for each row execute function private.set_user_preferences_updated_at();

alter table public.user_preferences enable row level security;
revoke all on table public.user_preferences from public, anon, authenticated, service_role;
grant select, insert, update, delete on table public.user_preferences to authenticated;

drop policy if exists "Users can read their preferences" on public.user_preferences;
create policy "Users can read their preferences" on public.user_preferences
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Users can create their preferences" on public.user_preferences;
create policy "Users can create their preferences" on public.user_preferences
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their preferences" on public.user_preferences;
create policy "Users can update their preferences" on public.user_preferences
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete their preferences" on public.user_preferences;
create policy "Users can delete their preferences" on public.user_preferences
  for delete to authenticated using ((select auth.uid()) = user_id);

create table if not exists public.medication_schedule_versions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  medication_id uuid not null,
  frequency text not null check (length(btrim(frequency)) > 0),
  schedule_classification text not null
    check (schedule_classification in ('recognized_schedule', 'as_needed', 'needs_confirmation')),
  scheduled_times time[] not null default '{}',
  timezone text not null,
  effective_start_date date not null,
  effective_end_date date,
  created_at timestamptz not null default now(),
  constraint medication_schedule_versions_valid_period
    check (effective_end_date is null or effective_end_date >= effective_start_date),
  constraint medication_schedule_versions_no_null_times
    check (array_position(scheduled_times, null) is null),
  constraint medication_schedule_versions_timezone_not_blank
    check (length(btrim(timezone)) > 0),
  constraint medication_schedule_versions_medication_owner_fk
    foreign key (medication_id, user_id)
    references public.medications (id, user_id) on delete cascade,
  constraint medication_schedule_versions_id_medication_owner_key
    unique (id, medication_id, user_id)
);

create trigger validate_medication_schedule_timezone
  before insert or update on public.medication_schedule_versions
  for each row execute function private.validate_phase6_timezone();

create or replace function private.prevent_schedule_version_rewrite()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if row(
    new.id, new.user_id, new.medication_id, new.frequency,
    new.schedule_classification, new.scheduled_times, new.timezone,
    new.effective_start_date, new.created_at
  ) is distinct from row(
    old.id, old.user_id, old.medication_id, old.frequency,
    old.schedule_classification, old.scheduled_times, old.timezone,
    old.effective_start_date, old.created_at
  ) then
    raise exception 'schedule version details are immutable; create a new version instead';
  end if;
  if new.effective_end_date is not null and new.effective_end_date < new.effective_start_date then
    raise exception 'schedule version end date cannot precede its start date';
  end if;
  return new;
end;
$$;

revoke all on function private.prevent_schedule_version_rewrite() from public, anon, authenticated;

create trigger prevent_medication_schedule_version_rewrite
  before update on public.medication_schedule_versions
  for each row execute function private.prevent_schedule_version_rewrite();

alter table public.medication_schedule_versions enable row level security;
revoke all on table public.medication_schedule_versions from public, anon, authenticated, service_role;
grant select, insert, update on table public.medication_schedule_versions to authenticated;

drop policy if exists "Users can read their medication schedules" on public.medication_schedule_versions;
create policy "Users can read their medication schedules" on public.medication_schedule_versions
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Users can add their medication schedules" on public.medication_schedule_versions;
create policy "Users can add their medication schedules" on public.medication_schedule_versions
  for insert to authenticated with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.medications as medication
      where medication.id = medication_schedule_versions.medication_id
        and medication.user_id = medication_schedule_versions.user_id
        and medication.archived_at is null
    )
  );

drop policy if exists "Users can close their medication schedules" on public.medication_schedule_versions;
create policy "Users can close their medication schedules" on public.medication_schedule_versions
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create index if not exists medication_schedule_versions_user_medication_start_idx
  on public.medication_schedule_versions (user_id, medication_id, effective_start_date desc);

create table if not exists public.medication_doses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  medication_id uuid not null,
  schedule_version_id uuid not null,
  scheduled_local_date date not null,
  scheduled_local_time time not null,
  timezone text not null,
  scheduled_at timestamptz not null,
  status text not null default 'scheduled'
    check (status in ('scheduled', 'taken', 'missed')),
  marked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint medication_doses_status_marked_at_check check (
    (status = 'scheduled' and marked_at is null)
    or (status in ('taken', 'missed') and marked_at is not null)
  ),
  constraint medication_doses_timezone_not_blank check (length(btrim(timezone)) > 0),
  constraint medication_doses_unique_occurrence unique (
    schedule_version_id, scheduled_local_date, scheduled_local_time, timezone
  ),
  constraint medication_doses_medication_owner_fk
    foreign key (medication_id, user_id)
    references public.medications (id, user_id) on delete cascade,
  constraint medication_doses_schedule_owner_fk
    foreign key (schedule_version_id, medication_id, user_id)
    references public.medication_schedule_versions (id, medication_id, user_id) on delete cascade
);

create trigger validate_medication_dose_timezone
  before insert or update on public.medication_doses
  for each row execute function private.validate_phase6_timezone();

create or replace function private.enforce_medication_dose_integrity()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  schedule_timezone text;
  local_scheduled timestamp without time zone;
begin
  if tg_op = 'UPDATE' and row(
    new.id, new.user_id, new.medication_id, new.schedule_version_id,
    new.scheduled_local_date, new.scheduled_local_time, new.timezone,
    new.scheduled_at, new.created_at
  ) is distinct from row(
    old.id, old.user_id, old.medication_id, old.schedule_version_id,
    old.scheduled_local_date, old.scheduled_local_time, old.timezone,
    old.scheduled_at, old.created_at
  ) then
    raise exception 'scheduled dose date, time, timezone, and ownership are immutable';
  end if;

  select schedule.timezone into schedule_timezone
  from public.medication_schedule_versions as schedule
  where schedule.id = new.schedule_version_id
    and schedule.medication_id = new.medication_id
    and schedule.user_id = new.user_id;

  if schedule_timezone is null then
    raise exception 'dose must reference a schedule version belonging to the same user and medication';
  end if;
  if new.timezone <> schedule_timezone then
    raise exception 'dose timezone must match its schedule version';
  end if;

  local_scheduled := new.scheduled_local_date + new.scheduled_local_time;
  if (local_scheduled at time zone new.timezone) at time zone new.timezone <> local_scheduled then
    raise exception 'scheduled local time does not exist in this timezone due to a daylight-saving transition';
  end if;
  if new.scheduled_at <> (local_scheduled at time zone new.timezone) then
    raise exception 'scheduled_at must represent the stored local date, time, and timezone';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

revoke all on function private.enforce_medication_dose_integrity() from public, anon, authenticated;

create trigger enforce_medication_dose_integrity
  before insert or update on public.medication_doses
  for each row execute function private.enforce_medication_dose_integrity();

alter table public.medication_doses enable row level security;
revoke all on table public.medication_doses from public, anon, authenticated, service_role;
grant select, insert, update on table public.medication_doses to authenticated;
revoke delete on table public.medication_doses from public, anon, authenticated;

drop policy if exists "Users can read their medication doses" on public.medication_doses;
create policy "Users can read their medication doses" on public.medication_doses
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Users can add their medication doses" on public.medication_doses;
create policy "Users can add their medication doses" on public.medication_doses
  for insert to authenticated with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.medications as medication
      where medication.id = medication_doses.medication_id
        and medication.user_id = medication_doses.user_id
        and medication.archived_at is null
    )
    and exists (
      select 1 from public.medication_schedule_versions as schedule
      where schedule.id = medication_doses.schedule_version_id
        and schedule.medication_id = medication_doses.medication_id
        and schedule.user_id = medication_doses.user_id
    )
  );

drop policy if exists "Users can update their medication doses" on public.medication_doses;
create policy "Users can update their medication doses" on public.medication_doses
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete their medication doses" on public.medication_doses;

create index if not exists medication_doses_user_date_time_idx
  on public.medication_doses (user_id, scheduled_local_date, scheduled_local_time);
create index if not exists medication_doses_medication_date_idx
  on public.medication_doses (medication_id, scheduled_local_date);

-- Do not backfill schedule versions: existing accounts have no stored timezone,
-- and deriving one or interpreting free-text frequencies would be unsafe.
