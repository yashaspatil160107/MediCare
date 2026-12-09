BEGIN;

-- Roll back the schema, function, and privilege changes introduced by
-- 003_phase6_atomic_schedule_updates.sql. No application records are changed.

alter table public.medication_schedule_versions
  drop constraint if exists medication_schedule_versions_no_overlapping_periods;

alter table public.medication_schedule_versions
  drop constraint if exists medication_schedule_versions_classification_times_check;

drop function if exists public.save_medication_with_schedule(uuid, jsonb, text, date, date, boolean);

-- Remove the column-level UPDATE grant added by migration 003 before restoring
-- the table-level permissions that authenticated users had after migrations 001/002.
revoke update (name, strength, dosage_instructions, dosage_form, notes, archived_at)
  on table public.medications from authenticated;
grant insert, update on table public.medications to authenticated;

grant insert, update on table public.medication_schedule_versions to authenticated;

COMMIT;
