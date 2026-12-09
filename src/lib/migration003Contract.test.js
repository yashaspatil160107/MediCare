import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const migration = await readFile(new URL('../../supabase/migrations/003_phase6_atomic_schedule_updates.sql', import.meta.url), 'utf8')

test('RPC restricts recognized schedules to the exact structured UI frequencies', () => {
  assert.match(migration, /v_frequency not in \('Once daily', 'Twice daily', 'Three times daily', 'Four times daily'\)/)
  assert.match(migration, /p_schedule_classification = 'recognized_schedule'/)
})

test('RPC time parser permits no more than three fractional second digits', () => {
  assert.match(migration, /\\\.\[0-9\]\{1,3\}/)
  assert.doesNotMatch(migration, /\\\.\[0-9\]\{1,6\}/)
})

test('schedule-save RPC rejects duplicate recognized schedule times', () => {
  assert.match(migration, /count\(distinct item\.value\)/i)
  assert.match(migration, /Scheduled times must be unique\./)
})

test('UUID GiST operator class is discovered and schema-qualified without relocating extension', () => {
  assert.match(migration, /create extension if not exists btree_gist/)
  assert.match(migration, /pg_catalog\.pg_extension/)
  assert.match(migration, /v_opclass_schema, v_opclass_name/)
  assert.doesNotMatch(migration, /alter extension btree_gist set schema/i)
})
