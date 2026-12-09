# Migration 003 manual verification

Do not treat the mocked Node tests as proof of PostgreSQL constraints, RLS, or concurrency behavior. Apply `003_phase6_atomic_schedule_updates.sql` to a non-production Supabase project first, using two test accounts and temporary medication records.

## Verify constraints and permissions

Run as a database administrator:

```sql
select conname, contype, pg_catalog.pg_get_constraintdef(oid)
from pg_catalog.pg_constraint
where conrelid = 'public.medication_schedule_versions'::regclass
  and conname in (
    'medication_schedule_versions_classification_times_check',
    'medication_schedule_versions_no_overlapping_periods'
  );

select
  has_table_privilege('authenticated', 'public.medication_schedule_versions', 'SELECT') as can_read_schedules,
  has_table_privilege('authenticated', 'public.medication_schedule_versions', 'INSERT') as can_insert_schedules,
  has_table_privilege('authenticated', 'public.medication_schedule_versions', 'UPDATE') as can_update_schedules,
  has_column_privilege('authenticated', 'public.medications', 'frequency', 'UPDATE') as can_directly_update_frequency,
  has_column_privilege('authenticated', 'public.medications', 'scheduled_times', 'UPDATE') as can_directly_update_times,
  has_column_privilege('authenticated', 'public.medications', 'start_date', 'UPDATE') as can_directly_update_start_date,
  has_column_privilege('authenticated', 'public.medications', 'notes', 'UPDATE') as can_update_notes;

select
  has_function_privilege('authenticated', 'public.save_medication_with_schedule(uuid,jsonb,text,date,date,boolean)', 'EXECUTE') as authenticated_can_execute,
  has_function_privilege('anon', 'public.save_medication_with_schedule(uuid,jsonb,text,date,date,boolean)', 'EXECUTE') as anon_can_execute;
```

Expected: both constraints exist; authenticated can read but cannot directly insert/update schedule versions; authenticated cannot directly update medication frequency/times/start date but can update notes; authenticated can execute the RPC and anon cannot.

## Verify classification rules and atomic rollback

Using an authenticated test account and an active test medication, call the RPC through Supabase Auth/PostgREST with `p_confirmed: true` and the full medication JSON object defined by migration 001.

- Try `recognized_schedule` with `scheduled_times: []`; expect an error and verify the medication fields remain unchanged.
- Try `as_needed` with a non-empty `scheduled_times` array; expect an error and verify the medication fields remain unchanged.
- Try `needs_confirmation` with a non-empty `scheduled_times` array; expect an error and verify the medication fields remain unchanged.
- Try a valid recognized schedule; verify the medication row and new schedule version have matching `frequency` and times, and the prior version’s detail fields are unchanged except for its `effective_end_date`.
- Try the RPC for an archived medication and for a medication owned by the second account; both should return the same not-found result and change no rows.
- Call the RPC as anon; execution must be denied.
- Attempt direct authenticated INSERT and UPDATE on `medication_schedule_versions`; both must be denied. Owner-level SQL writes with invalid classification/time combinations should fail the check constraint.
- Attempt direct authenticated updates to `medications.frequency`, `scheduled_times`, `start_date`, and `end_date`; they must be denied. An update to an unrelated field such as `notes` must remain available under owner-scoped RLS.

To exercise transactional rollback through the RPC, submit a medication change whose `start_date` makes the supplied schedule effective date fall outside the active medication period. The RPC updates the medication before checking this relation; it must return an error, and a fresh query must show that neither the medication nor the schedule-version history changed.

## Verify overlap protection under concurrency

Use two authenticated sessions for the same owner and medication. The medication-row lock serializes RPC calls for that medication; each request observes committed schedule history after acquiring the lock. The exclusion constraint is the final database-level guard against overlap.

- **Same effective date:** start two replacement RPC calls concurrently with the same effective start date. The first call to acquire the lock may succeed; the second must fail because its date is not later than the latest version. Confirm there is only one new version and no partial medication update from the rejected call.
- **Earlier-effective then later-effective:** submit an earlier replacement first, wait for it to commit, then submit a later replacement. Both may succeed. The later call closes the earlier version through the prior day and inserts its own version.
- **Later-effective then earlier-effective:** submit a later replacement first, wait for it to commit, then submit an earlier replacement. The later call may succeed; the earlier call must fail because replacement starts must be later than the latest saved version. It must leave medication and schedule history unchanged.

For genuinely simultaneous calls with different dates, the lock acquisition order determines which case applies. Do not expect exactly one success in every different-date race: an earlier request that acquires the lock first can be followed by a later request, allowing both to succeed; if the later request commits first, the earlier request fails. Query history afterward and confirm no two `daterange(effective_start_date, effective_end_date, '[]')` values overlap for that medication.

Also try privileged SQL inserts that create an overlapping period. The exclusion constraint must reject the second row even when the write does not use the RPC. Authenticated clients should be unable to perform those direct writes at all.
