import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const migrationUrl = new URL('../../supabase/migrations/004_phase7_security_and_validation.sql', import.meta.url)
const sql = await readFile(migrationUrl, 'utf8')
const migration002 = await readFile(new URL('../../supabase/migrations/002_phase6_database_foundation.sql', import.meta.url), 'utf8')

function functionBody(name, nextMarker) {
  const start = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${name}`)
  assert.notEqual(start, -1, `${name} function should exist`)
  const end = nextMarker ? sql.indexOf(nextMarker, start) : sql.indexOf('$$;', start) + 3
  assert.ok(end > start, `${name} function body should be present`)
  return sql.slice(start, end)
}

test('migration is transaction wrapped and enforces all recognized frequency/time counts', () => {
  assert.match(sql, /^\s*BEGIN\s*;/i)
  assert.match(sql, /COMMIT\s*;\s*$/i)
  assert.doesNotMatch(sql, /IF\s+NOT\s+CASE/i)
  assert.match(sql, /IF NOT \(CASE v_schedule\.frequency[\s\S]*?END\) THEN/i)
  for (const [frequency, count] of [
    ['Once daily', 1],
    ['Twice daily', 2],
    ['Three times daily', 3],
    ['Four times daily', 4],
  ]) {
    assert.ok(sql.includes(`WHEN '${frequency}' THEN pg_catalog.cardinality(schedule.scheduled_times) = ${count}`))
    assert.ok(sql.includes(`WHEN '${frequency}' THEN pg_catalog.cardinality(scheduled_times) = ${count}`))
  }
  assert.match(sql, /ADD CONSTRAINT medication_schedule_versions_frequency_time_count_check/)
})

test('existing recognized schedules with duplicate times stop migration without historical rewrites', () => {
  assert.match(sql, /cardinality\(schedule\.scheduled_times\) IS DISTINCT FROM \([\s\S]*?count\(DISTINCT item\.scheduled_time\)/i)
  assert.match(sql, /Existing recognized schedule versions have unsupported frequencies, mismatched time counts, or duplicate times/)
  assert.match(sql, /CREATE OR REPLACE FUNCTION private\.validate_phase7_recognized_schedule_times\(\)/)
  assert.match(sql, /BEFORE INSERT OR UPDATE OF schedule_classification, scheduled_times[\s\S]*?EXECUTE FUNCTION private\.validate_phase7_recognized_schedule_times\(\)/i)
  assert.match(sql, /ERRCODE = '23514'/)
  assert.match(sql, /Recognized schedules must contain distinct scheduled times/)
  assert.doesNotMatch(sql, /UPDATE public\.medication_schedule_versions[\s\S]*?SET scheduled_times/i)
})

test('authenticated users retain dose reads but no direct insert, update, or delete grants/policies', () => {
  assert.match(migration002, /grant select, insert, update on table public\.medication_doses to authenticated/i)
  assert.match(sql, /REVOKE INSERT, UPDATE, DELETE ON TABLE public\.medication_doses\s+FROM PUBLIC, anon, authenticated/i)
  assert.match(sql, /GRANT SELECT ON TABLE public\.medication_doses TO authenticated/i)
  assert.match(sql, /DROP POLICY IF EXISTS "Users can add their medication doses"/i)
  assert.match(sql, /DROP POLICY IF EXISTS "Users can update their medication doses"/i)
  assert.match(sql, /DROP POLICY IF EXISTS "Users can delete their medication doses"/i)
  assert.match(migration002, /create policy "Users can add their medication doses"[\s\S]*?for insert/i)
  assert.match(migration002, /create policy "Users can update their medication doses"[\s\S]*?for update/i)
  assert.doesNotMatch(sql, /GRANT\s+[^;]*(?:INSERT|UPDATE|DELETE)[^;]*ON\s+TABLE\s+public\.medication_doses/i)
})

test('generation RPC checks identity, bounded dates, saved timezone, active ownership, and recognized schedules', () => {
  const generation = functionBody('generate_medication_doses', 'CREATE OR REPLACE FUNCTION public.mark_medication_dose_taken')
  assert.match(generation, /SECURITY DEFINER/i)
  assert.match(generation, /SET search_path = ''/i)
  assert.match(generation, /auth\.uid\(\)/)
  assert.match(generation, /v_user_id IS NULL/)
  assert.match(generation, /p_end_date - p_start_date \+ 1 > 366/)
  assert.match(generation, /public\.user_preferences/)
  assert.match(generation, /public\.medications/)
  assert.match(generation, /medication\.user_id = v_user_id/)
  assert.match(generation, /medication\.archived_at IS NULL/)
  assert.match(generation, /public\.medication_schedule_versions/)
  assert.match(generation, /schedule_classification = 'recognized_schedule'/)
  assert.match(generation, /effective_start_date/)
  assert.match(generation, /v_skipped_unconfigured_medication_count/)
  assert.match(generation, /IF NOT EXISTS \([\s\S]*?FROM public\.medication_schedule_versions AS existing_schedule[\s\S]*?\) THEN[\s\S]*?CONTINUE;/)
  assert.match(generation, /'skipped_unconfigured_medication_count', v_skipped_unconfigured_medication_count/)
  assert.match(generation, /ON CONFLICT\s*\(schedule_version_id, scheduled_local_date, scheduled_local_time, timezone\)\s*DO NOTHING/i)
  assert.doesNotMatch(generation, /SET status\s*=\s*'missed'/i)
  assert.doesNotMatch(generation, /DELETE FROM public\.medication_doses/i)
})

test('mark-taken RPC is owner-scoped, one-way from scheduled, and timestamps on the database', () => {
  const marking = functionBody('mark_medication_dose_taken')
  assert.match(marking, /SECURITY DEFINER/i)
  assert.match(marking, /SET search_path = ''/i)
  assert.match(marking, /auth\.uid\(\)/)
  assert.match(marking, /dose\.user_id = v_user_id/)
  assert.match(marking, /dose\.status = 'scheduled'/)
  assert.match(marking, /SET status = 'taken', marked_at = pg_catalog\.now\(\)/)
  assert.match(marking, /IF NOT FOUND THEN/)
})

test('only authenticated users can execute the dose RPCs', () => {
  for (const signature of [
    'public.generate_medication_doses(date, date)',
    'public.mark_medication_dose_taken(uuid)',
  ]) {
    const escaped = signature.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    assert.match(sql, new RegExp(`REVOKE ALL ON FUNCTION ${escaped}\\s+FROM PUBLIC, anon, authenticated, service_role`, 'i'))
    assert.match(sql, new RegExp(`GRANT EXECUTE ON FUNCTION ${escaped}\\s+TO authenticated`, 'i'))
  }
})
