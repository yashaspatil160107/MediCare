import assert from 'node:assert/strict'
import test from 'node:test'
import { saveMedicationWithScheduleWithClient } from './medicationSchedules.js'
import { getScheduleConfirmationKey, normalizeScheduleDefiningData, prepareConfirmedMedicationSubmission } from './scheduleConfirmation.js'

const medicationValues = {
  name: 'Medication A',
  strength: '10 mg',
  dosage_instructions: 'Use as prescribed',
  dosage_form: 'Tablet',
  frequency: 'Twice daily',
  scheduled_times: ['08:00:00', '20:00:00'],
  start_date: '2026-01-01',
  end_date: null,
  notes: 'User note',
}
const normalizedSchedule = normalizeScheduleDefiningData({
  classification: 'recognized_schedule', frequency: 'Twice daily', scheduledTimes: ['08:00', '20:00'],
  startDate: '2026-01-01', endDate: null, effectiveStartDate: '2026-04-10', effectiveEndDate: null,
  dosageInstructions: 'Use as prescribed',
})
const scheduleSetup = {
  classification: 'recognized_schedule',
  normalizedSchedule,
  confirmationKey: getScheduleConfirmationKey(normalizedSchedule),
  confirmed: true,
}

function rpcClient({ data, error } = {}) {
  const calls = []
  return {
    calls,
    rpc: async (name, args) => {
      calls.push({ name, args })
      return { data, error }
    },
    from() { throw new Error('The atomic schedule service must not use direct table writes.') },
  }
}

test('saves a schedule replacement through the atomic RPC with all medication fields', async () => {
  const result = { medication: { id: 'med-1' }, schedule_version: { id: 'version-2' } }
  const client = rpcClient({ data: result })
  const saved = await saveMedicationWithScheduleWithClient(client, {
    medicationId: 'med-1',
    medicationValues,
    scheduleSetup,
  })
  assert.deepEqual(saved, result)
  assert.equal(client.calls.length, 1)
  assert.equal(client.calls[0].name, 'save_medication_with_schedule')
  assert.deepEqual(client.calls[0].args, {
    p_medication_id: 'med-1',
    p_medication_values: { ...medicationValues, frequency: 'Twice daily', scheduled_times: ['08:00:00', '20:00:00'] },
    p_schedule_classification: 'recognized_schedule',
    p_effective_start_date: '2026-04-10',
    p_effective_end_date: null,
    p_confirmed: true,
  })
})

test('confirmation snapshot and RPC payload use the identical normalized schedule object', async () => {
  const rawValues = { ...medicationValues, dosage_instructions: '  Use as prescribed  ', scheduled_times: ['08:00', '20:00'] }
  const snapshot = normalizeScheduleDefiningData({
    classification: 'recognized_schedule', frequency: ' Twice daily ', scheduledTimes: rawValues.scheduled_times,
    startDate: rawValues.start_date, endDate: '', effectiveStartDate: '2026-04-10', effectiveEndDate: '',
    dosageInstructions: rawValues.dosage_instructions,
  })
  const formSubmission = prepareConfirmedMedicationSubmission({
    values: rawValues, scheduleClassification: 'recognized_schedule', effectiveStartDate: '2026-04-10',
    effectiveEndDate: '', confirmedScheduleKey: getScheduleConfirmationKey(snapshot),
  })
  const { scheduleSetup, ...normalizedMedicationValues } = formSubmission
  const client = rpcClient({ data: { medication: { id: 'med-1' }, schedule_version: { id: 'version-3' } } })
  await saveMedicationWithScheduleWithClient(client, { medicationId: 'med-1', medicationValues: normalizedMedicationValues, scheduleSetup })

  const rpcArgs = client.calls[0].args
  assert.equal(rpcArgs.p_medication_values.frequency, snapshot.frequency)
  assert.equal(rpcArgs.p_medication_values.dosage_instructions, snapshot.dosageInstructions)
  assert.equal(rpcArgs.p_medication_values.start_date, snapshot.startDate)
  assert.equal(rpcArgs.p_medication_values.end_date, snapshot.endDate)
  assert.deepEqual(rpcArgs.p_medication_values.scheduled_times, snapshot.scheduledTimes)
  assert.equal(rpcArgs.p_schedule_classification, snapshot.classification)
  assert.equal(rpcArgs.p_effective_start_date, snapshot.effectiveStartDate)
  assert.equal(rpcArgs.p_effective_end_date, snapshot.effectiveEndDate)
})

test('RPC failure is surfaced as a readable form error and no success result is returned', async () => {
  const client = rpcClient({ error: { code: '23P01' } })
  await assert.rejects(
    saveMedicationWithScheduleWithClient(client, { medicationId: 'med-1', medicationValues, scheduleSetup }),
    (error) => {
      assert.equal(error.code, 'SCHEDULE_PERIOD_OVERLAP')
      assert.match(error.message, /overlaps another saved schedule/i)
      return true
    },
  )
  assert.equal(client.calls.length, 1)
})

test('missing timezone preference returns a settings-specific message and retains the original RPC error', async () => {
  const databaseError = { code: '23502', message: 'Save a timezone preference before saving a medication schedule.' }
  const client = rpcClient({ error: databaseError })
  await assert.rejects(
    saveMedicationWithScheduleWithClient(client, { medicationId: 'med-1', medicationValues, scheduleSetup }),
    (error) => {
      assert.equal(error.code, 'TIMEZONE_PREFERENCE_REQUIRED')
      assert.match(error.message, /save your timezone in Dashboard Settings/i)
      assert.equal(error.cause, databaseError)
      assert.doesNotMatch(error.message, /23502|preference before saving/i)
      return true
    },
  )
})

test('invalid stored timezone returns a correction message without exposing database details', async () => {
  const databaseError = { code: 'P0001', message: 'timezone must be a valid IANA timezone identifier' }
  const client = rpcClient({ error: databaseError })
  await assert.rejects(
    saveMedicationWithScheduleWithClient(client, { medicationId: 'med-1', medicationValues, scheduleSetup }),
    (error) => {
      assert.equal(error.code, 'TIMEZONE_PREFERENCE_INVALID')
      assert.match(error.message, /correct and save it in Dashboard Settings/i)
      assert.equal(error.cause, databaseError)
      assert.doesNotMatch(error.message, /P0001|valid IANA timezone identifier/i)
      return true
    },
  )
})

test('archived and foreign-owned medication rejections are returned by the RPC without exposing ownership', async () => {
  for (const medicationId of ['archived-medication-id', 'foreign-medication-id']) {
    const client = rpcClient({ error: { code: 'P0002' } })
    await assert.rejects(
      saveMedicationWithScheduleWithClient(client, { medicationId, medicationValues, scheduleSetup }),
      { code: 'MEDICATION_NOT_FOUND' },
    )
    assert.equal(client.calls[0].args.p_medication_id, medicationId)
    assert.equal(Object.hasOwn(client.calls[0].args, 'user_id'), false)
  }
})

test('new non-recognized versions send no scheduled times for either table record', async () => {
  const client = rpcClient({ data: { medication: { id: 'med-new' }, schedule_version: { id: 'version-1' } } })
  await saveMedicationWithScheduleWithClient(client, {
    medicationId: null,
    medicationValues: { ...medicationValues, frequency: 'As needed', scheduled_times: [] },
    scheduleSetup: makeSetup('as_needed', 'As needed', [], '2026-01-01'),
  })
  assert.deepEqual(client.calls[0].args.p_medication_values.scheduled_times, [])
  assert.equal(client.calls[0].args.p_schedule_classification, 'as_needed')
})

test('needs-confirmation schedules remain supported and contain no times', async () => {
  const client = rpcClient({ data: { medication: { id: 'med-1' }, schedule_version: { id: 'version-1' } } })
  await saveMedicationWithScheduleWithClient(client, {
    medicationId: 'med-1',
    medicationValues: { ...medicationValues, frequency: 'as directed', scheduled_times: [] },
    scheduleSetup: makeSetup('needs_confirmation', 'as directed', [], '2026-04-10'),
  })
  assert.equal(client.calls[0].args.p_schedule_classification, 'needs_confirmation')
  assert.deepEqual(client.calls[0].args.p_medication_values.scheduled_times, [])
})

test('recognized schedules reject unsupported frequency text before RPC persistence', async () => {
  const client = rpcClient({ data: { medication: {}, schedule_version: {} } })
  const unsupportedSchedule = { ...normalizedSchedule, frequency: 'every other day' }
  await assert.rejects(
    saveMedicationWithScheduleWithClient(client, {
      medicationId: 'med-1',
      medicationValues: { ...medicationValues, frequency: 'every other day' },
      scheduleSetup: { classification: 'recognized_schedule', normalizedSchedule: unsupportedSchedule, confirmationKey: getScheduleConfirmationKey(unsupportedSchedule), confirmed: true },
    }),
    { code: 'FREQUENCY_NEEDS_CONFIRMATION' },
  )
  assert.equal(client.calls.length, 0)
})

test('schedule times accept up to three fractional digits and reject four', async () => {
  const okClient = rpcClient({ data: { medication: {}, schedule_version: {} } })
  await saveMedicationWithScheduleWithClient(okClient, {
    medicationId: 'med-1',
    medicationValues: { ...medicationValues, scheduled_times: ['08:00:00.123', '20:00:00'] },
    scheduleSetup: makeSetup('recognized_schedule', 'Twice daily', ['08:00:00.123', '20:00:00'], '2026-04-10'),
  })
  assert.deepEqual(okClient.calls[0].args.p_medication_values.scheduled_times, ['08:00:00.123', '20:00:00'])

  const invalidClient = rpcClient({ data: { medication: {}, schedule_version: {} } })
  await assert.rejects(
    saveMedicationWithScheduleWithClient(invalidClient, {
      medicationId: 'med-1',
      medicationValues: { ...medicationValues, scheduled_times: ['08:00:00.1234'] },
      scheduleSetup: { ...scheduleSetup, normalizedSchedule: { ...normalizedSchedule, scheduledTimes: ['08:00:00.1234'] } },
    }),
    { code: 'INVALID_SCHEDULE_TIMES' },
  )
  assert.equal(invalidClient.calls.length, 0)
})

function makeSetup(classification, frequency, scheduledTimes, effectiveStartDate) {
  const normalized = normalizeScheduleDefiningData({
    classification, frequency, scheduledTimes, startDate: '2026-01-01', endDate: null,
    effectiveStartDate, effectiveEndDate: null, dosageInstructions: 'Use as prescribed',
  })
  return { classification, normalizedSchedule: normalized, confirmationKey: getScheduleConfirmationKey(normalized), confirmed: true }
}

test('rejects incomplete or unconfirmed input before calling the RPC', async () => {
  const client = rpcClient({ data: { medication: {}, schedule_version: {} } })
  await assert.rejects(
    saveMedicationWithScheduleWithClient(client, { medicationId: 'med-1', medicationValues, scheduleSetup: { ...scheduleSetup, confirmed: false } }),
    { code: 'SCHEDULE_CONFIRMATION_REQUIRED' },
  )
  await assert.rejects(
    saveMedicationWithScheduleWithClient(client, {
      medicationId: 'med-1', medicationValues: { ...medicationValues, scheduled_times: [] },
      scheduleSetup: { ...scheduleSetup, normalizedSchedule: { ...normalizedSchedule, scheduledTimes: [] } },
    }),
    { code: 'SCHEDULE_TIMES_REQUIRED' },
  )
  assert.equal(client.calls.length, 0)
})
