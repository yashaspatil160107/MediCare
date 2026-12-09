import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildDoseOccurrences,
  resolveScheduledAt,
  validateGenerationRange,
} from './scheduleGeneration.js'
import { generateDoseOccurrencesWithClient } from './doseGenerationService.js'
import { generationSummary } from './scheduleGenerationSummary.js'

const timezone = 'America/New_York'
const baseMedication = {
  id: 'med-1',
  user_id: 'user-1',
  start_date: '2026-01-01',
  end_date: null,
  archived_at: null,
}
const baseSchedule = {
  id: 'schedule-1',
  user_id: 'user-1',
  medication_id: 'med-1',
  frequency: 'Twice daily',
  schedule_classification: 'recognized_schedule',
  scheduled_times: ['08:00:00', '20:00:00'],
  timezone,
  effective_start_date: '2026-01-01',
  effective_end_date: null,
}

test('requires an explicit valid date range and rejects unlimited ranges', () => {
  assert.throws(() => validateGenerationRange(undefined, '2026-01-02'), { code: 'INVALID_DATE' })
  assert.throws(() => validateGenerationRange('2026-01-03', '2026-01-02'), { code: 'INVALID_DATE_RANGE' })
  assert.throws(() => validateGenerationRange('2025-01-01', '2026-01-02'), { code: 'DATE_RANGE_TOO_LARGE' })
})

test('generates only the requested dates and intersects medication and schedule effective dates', () => {
  const { rows } = buildDoseOccurrences({
    medications: [{ ...baseMedication, start_date: '2026-04-09', end_date: '2026-04-11' }],
    scheduleVersions: [{ ...baseSchedule, effective_start_date: '2026-04-10', effective_end_date: '2026-04-10' }],
    startDate: '2026-04-10',
    endDate: '2026-04-10',
    timezone,
  })
  assert.deepEqual(rows.map((row) => [row.scheduled_local_date, row.scheduled_local_time]), [
    ['2026-04-10', '08:00:00'],
    ['2026-04-10', '20:00:00'],
  ])
})

test('keeps a missing medication end date open through the requested range', () => {
  const { rows } = buildDoseOccurrences({
    medications: [baseMedication],
    scheduleVersions: [baseSchedule],
    startDate: '2026-04-10',
    endDate: '2026-04-11',
    timezone,
  })
  assert.equal(rows.length, 4)
  assert.equal(rows.at(-1).scheduled_local_date, '2026-04-11')
})

test('does not generate for archived medications', () => {
  const { rows } = buildDoseOccurrences({
    medications: [{ ...baseMedication, archived_at: '2026-04-01T00:00:00Z' }],
    scheduleVersions: [baseSchedule],
    startDate: '2026-04-10',
    endDate: '2026-04-10',
    timezone,
  })
  assert.equal(rows.length, 0)
})

test('skips as-needed and needs-confirmation schedules without interpreting frequency text', () => {
  const { rows, skipped } = buildDoseOccurrences({
    medications: [baseMedication],
    scheduleVersions: [
      { ...baseSchedule, id: 'schedule-prn', schedule_classification: 'as_needed', frequency: 'as often as prescribed', scheduled_times: [], effective_start_date: '2026-04-10', effective_end_date: '2026-04-10' },
      { ...baseSchedule, id: 'schedule-review', schedule_classification: 'needs_confirmation', frequency: 'unclear instructions', scheduled_times: [], effective_start_date: '2026-04-11', effective_end_date: '2026-04-11' },
    ],
    startDate: '2026-04-10',
    endDate: '2026-04-11',
    timezone,
  })
  assert.equal(rows.length, 0)
  assert.deepEqual(skipped, { as_needed: 1, needs_confirmation: 1 })
})

test('reports missing versions, unsupported classifications, and timezone mismatch', () => {
  const input = { medications: [baseMedication], startDate: '2026-04-10', endDate: '2026-04-10', timezone }
  assert.throws(() => buildDoseOccurrences({ ...input, scheduleVersions: [] }), { code: 'MISSING_SCHEDULE_VERSION' })
  assert.throws(() => buildDoseOccurrences({ ...input, scheduleVersions: [{ ...baseSchedule, schedule_classification: 'weekly' }] }), { code: 'UNSUPPORTED_SCHEDULE_CLASSIFICATION' })
  assert.throws(() => buildDoseOccurrences({ ...input, scheduleVersions: [{ ...baseSchedule, timezone: 'UTC' }] }), { code: 'SCHEDULE_TIMEZONE_MISMATCH' })
})

test('resolves ordinary timezone times, rejects DST gaps, and deterministically resolves repeated times', () => {
  assert.equal(resolveScheduledAt('2026-04-10', '08:00:00', timezone).scheduledAt, '2026-04-10T12:00:00.000Z')
  assert.throws(() => resolveScheduledAt('2026-03-08', '02:30:00', timezone), { code: 'NONEXISTENT_LOCAL_TIME' })
  assert.equal(resolveScheduledAt('2026-11-01', '01:30:00', timezone).scheduledAt, '2026-11-01T06:30:00.000Z')
})

function generationClient({ user = { id: 'user-1' }, authError = null, rpcData, rpcError } = {}) {
  const calls = []
  return {
    calls,
    auth: { getUser: async () => ({ data: { user }, error: authError }) },
    async rpc(name, args) {
      calls.push({ name, args })
      return { data: rpcData, error: rpcError }
    },
    from() { throw new Error('Dose generation must use the protected database RPC.') },
  }
}

test('generation calls the protected RPC with a finite requested range and reports inserted and duplicate candidates', async () => {
  const client = generationClient({ rpcData: {
    start_date: '2026-04-10', end_date: '2026-04-10', timezone,
    candidate_count: 2, inserted_count: 0, skipped_unconfigured_medication_count: 1,
  } })
  const result = await generateDoseOccurrencesWithClient(client, { startDate: '2026-04-10', endDate: '2026-04-10' })
  assert.deepEqual(client.calls, [{ name: 'generate_medication_doses', args: { p_start_date: '2026-04-10', p_end_date: '2026-04-10' } }])
  assert.equal(result.candidates, 2)
  assert.equal(result.inserted, 0)
  assert.equal(result.timezone, timezone)
  assert.equal(result.skippedUnconfiguredMedicationCount, 1)
  assert.match(generationSummary(result), /Skipped 1 active medication without a schedule version; no schedule was inferred/i)
})

test('generation report includes unconfigured medication skips even when there are no dose candidates', () => {
  const message = generationSummary({ candidates: 0, inserted: 0, skippedUnconfiguredMedicationCount: 2 })
  assert.match(message, /Skipped 2 active medications without a schedule version/i)
  assert.match(message, /no schedule was inferred/i)
  assert.match(message, /history was left unchanged/i)
})

test('legacy generation results without the skip count remain compatible', async () => {
  const client = generationClient({ rpcData: { candidate_count: 0, inserted_count: 0, timezone } })
  const result = await generateDoseOccurrencesWithClient(client, { startDate: '2026-04-10', endDate: '2026-04-10' })
  assert.equal(result.skippedUnconfiguredMedicationCount, 0)
})

test('generation rejects an invalid date range before calling the RPC', async () => {
  const client = generationClient({ rpcData: {} })
  await assert.rejects(
    generateDoseOccurrencesWithClient(client, { startDate: '2026-04-11', endDate: '2026-04-10' }),
    { code: 'INVALID_DATE_RANGE' },
  )
  assert.equal(client.calls.length, 0)
})

test('unauthenticated generation is rejected before calling the RPC', async () => {
  const client = generationClient({ user: null, authError: { code: 'AUTH' }, rpcData: {} })
  await assert.rejects(
    generateDoseOccurrencesWithClient(client, { startDate: '2026-04-10', endDate: '2026-04-10' }),
    { code: 'AUTHENTICATION_REQUIRED' },
  )
  assert.equal(client.calls.length, 0)
})

test('database rejection for invalid or unauthorized generation does not report success', async () => {
  for (const rpcError of [
    { code: '42501', message: 'ownership or permission detail' },
    { code: '22023', message: 'invalid recognized schedule' },
  ]) {
    const client = generationClient({ rpcError })
    await assert.rejects(
      generateDoseOccurrencesWithClient(client, { startDate: '2026-04-10', endDate: '2026-04-10' }),
      { code: 'DOSE_GENERATION_FAILED' },
    )
    assert.equal(client.calls.length, 1)
  }
})

test('missing saved timezone receives a settings-specific error and does not claim generation succeeded', async () => {
  const client = generationClient({ rpcError: { code: '23502', message: 'Save a timezone preference before generating medication doses.' } })
  await assert.rejects(
    generateDoseOccurrencesWithClient(client, { startDate: '2026-04-10', endDate: '2026-04-10' }),
    { code: 'TIMEZONE_NOT_CONFIGURED' },
  )
  assert.equal(client.calls.length, 1)
})

test('unsupported saved timezone receives a settings-specific correction message', async () => {
  const client = generationClient({ rpcError: { code: '22023', message: 'The saved timezone is not a supported IANA timezone.' } })
  await assert.rejects(
    generateDoseOccurrencesWithClient(client, { startDate: '2026-04-10', endDate: '2026-04-10' }),
    (error) => {
      assert.equal(error.code, 'TIMEZONE_PREFERENCE_INVALID')
      assert.match(error.message, /correct and save your timezone in Dashboard Settings/i)
      return true
    },
  )
  assert.equal(client.calls.length, 1)
})

test('RPC failure reports no committed partial batch', async () => {
  const client = generationClient({ rpcError: { code: '42501', message: 'private database detail' } })
  await assert.rejects(
    generateDoseOccurrencesWithClient(client, { startDate: '2026-04-10', endDate: '2026-04-10' }),
    (error) => {
      assert.equal(error.code, 'DOSE_GENERATION_FAILED')
      assert.match(error.message, /no partial batch was committed/i)
      assert.doesNotMatch(error.message, /private database detail/)
      return true
    },
  )
})
