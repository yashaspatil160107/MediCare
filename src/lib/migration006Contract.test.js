import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const sql = await readFile(new URL('../../supabase/migrations/006_medication_lifecycle_and_dose_corrections.sql', import.meta.url), 'utf8')

function functionBody(name, nextMarker) {
  const start = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${name}`)
  assert.notEqual(start, -1, `${name} function should exist`)
  const end = nextMarker ? sql.indexOf(nextMarker, start) : sql.indexOf('$$;', start) + 3
  assert.ok(end > start, `${name} function body should be present`)
  return sql.slice(start, end)
}

test('migration creates an owner-scoped read-only dose status audit table without rewriting history', () => {
  assert.match(sql, /^\s*BEGIN\s*;/i)
  assert.match(sql, /COMMIT\s*;\s*$/i)
  assert.match(sql, /CREATE TABLE public\.medication_dose_status_history/i)
  assert.match(sql, /previous_status text NOT NULL/i)
  assert.match(sql, /new_status text NOT NULL/i)
  assert.match(sql, /changed_at timestamptz NOT NULL/i)
  assert.match(sql, /changed_by uuid NOT NULL/i)
  assert.match(sql, /FOREIGN KEY \(dose_id, user_id\)[\s\S]*?REFERENCES public\.medication_doses \(id, user_id\)/i)
  assert.match(sql, /REVOKE ALL ON TABLE public\.medication_dose_status_history FROM PUBLIC, anon, authenticated, service_role/i)
  assert.match(sql, /GRANT SELECT ON TABLE public\.medication_dose_status_history TO authenticated/i)
  assert.match(sql, /USING \(\(SELECT auth\.uid\(\)\) = user_id\)/i)
  assert.doesNotMatch(sql, /DELETE FROM public\.medication_doses/i)
  assert.doesNotMatch(sql, /UPDATE public\.medication_doses[\s\S]*?SET scheduled_(?:local_date|local_time|at)/i)
})

test('Mark as Taken uses database time, owner/status predicates, and audit insert atomically', () => {
  const body = functionBody('mark_medication_dose_taken', 'CREATE OR REPLACE FUNCTION public.correct_medication_dose_taken')
  assert.match(body, /SECURITY DEFINER/i)
  assert.match(body, /SET search_path = ''/i)
  assert.match(body, /auth\.uid\(\)/)
  assert.match(body, /dose\.user_id = v_user_id/)
  assert.match(body, /dose\.status = 'scheduled'/)
  assert.match(body, /dose\.scheduled_at <= pg_catalog\.clock_timestamp\(\)/)
  assert.match(body, /not yet due/i)
  assert.match(body, /INSERT INTO public\.medication_dose_status_history/i)
  assert.match(body, /previous_status, new_status/i)
  assert.match(body, /'scheduled', 'taken'/i)
  assert.doesNotMatch(body, /SET\s+(?:scheduled_local_date|scheduled_local_time|scheduled_at)\s*=/i)
})

test('correction is locked, owner-scoped, only changes Taken back to Scheduled, and writes audit history', () => {
  const body = functionBody('correct_medication_dose_taken', 'CREATE OR REPLACE FUNCTION public.permanently_delete_archived_medication')
  assert.match(body, /SECURITY DEFINER/i)
  assert.match(body, /SET search_path = ''/i)
  assert.match(body, /auth\.uid\(\)/)
  assert.match(body, /dose\.user_id = v_user_id/)
  assert.match(body, /dose\.status = 'taken'[\s\S]*?FOR UPDATE/i)
  assert.match(body, /SET status = 'scheduled', marked_at = NULL/i)
  assert.match(body, /INSERT INTO public\.medication_dose_status_history/i)
  assert.match(body, /'taken', 'scheduled'/i)
  assert.doesNotMatch(body, /SET\s+(?:scheduled_local_date|scheduled_local_time|scheduled_at)\s*=/i)
})

test('permanent deletion is limited to owned archived medication with no dose history', () => {
  const body = functionBody('permanently_delete_archived_medication')
  assert.match(body, /SECURITY DEFINER/i)
  assert.match(body, /SET search_path = ''/i)
  assert.match(body, /auth\.uid\(\)/)
  assert.match(body, /medication\.user_id = v_user_id/)
  assert.match(body, /medication\.archived_at IS NOT NULL[\s\S]*?FOR UPDATE/i)
  assert.match(body, /FROM public\.medication_doses[\s\S]*?dose\.medication_id = v_medication\.id[\s\S]*?RAISE EXCEPTION USING ERRCODE = '23503'/i)
  assert.match(body, /DELETE FROM public\.medications[\s\S]*?medication\.user_id = v_user_id[\s\S]*?medication\.archived_at IS NOT NULL/i)
})

test('new RPCs are executable only by authenticated users', () => {
  for (const functionName of ['mark_medication_dose_taken', 'correct_medication_dose_taken', 'permanently_delete_archived_medication']) {
    assert.match(sql, new RegExp(`REVOKE ALL ON FUNCTION public\\.${functionName}\\(uuid\\) FROM PUBLIC, anon, authenticated, service_role`, 'i'))
    assert.match(sql, new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${functionName}\\(uuid\\) TO authenticated`, 'i'))
  }
})
