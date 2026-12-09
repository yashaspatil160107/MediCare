import assert from 'node:assert/strict'
import test from 'node:test'
import { persistMedicationChanges } from './medicationSaveFlow.js'
import { getScheduleConfirmationKey, normalizeScheduleDefiningData, prepareConfirmedMedicationSubmission } from './scheduleConfirmation.js'

function correctedManualReview(confirmed) {
  const values = {
    name: 'Corrected medication name',
    strength: '10 mg',
    dosage_instructions: 'Use only as written on the verified prescription',
    dosage_form: 'Tablet',
    frequency: 'Once daily',
    start_date: '2026-12-01',
    end_date: '',
    scheduled_times: ['08:30'],
    notes: 'Manually checked against original',
  }
  const normalized = normalizeScheduleDefiningData({
    frequency: values.frequency,
    scheduledTimes: values.scheduled_times,
    classification: 'recognized_schedule',
    startDate: values.start_date,
    endDate: values.end_date,
    effectiveStartDate: values.start_date,
    effectiveEndDate: '',
    dosageInstructions: values.dosage_instructions,
  })
  return prepareConfirmedMedicationSubmission({
    values,
    scheduleClassification: 'recognized_schedule',
    effectiveStartDate: values.start_date,
    confirmedScheduleKey: confirmed ? getScheduleConfirmationKey(normalized) : null,
  })
}

test('prescription review cannot create medication until the user confirms manually entered details', async () => {
  const calls = []
  await assert.rejects(async () => {
    const values = correctedManualReview(false)
    await persistMedicationChanges({ medicationValues: values, scheduleSetup: values.scheduleSetup, saveWithSchedule: (...args) => calls.push(args) })
  }, /Confirm the final schedule details/)
  assert.equal(calls.length, 0)
})

test('manually corrected and confirmed prescription fields go through the existing medication RPC service', async () => {
  const values = correctedManualReview(true)
  const { scheduleSetup, ...medicationValues } = values
  const calls = []
  const result = await persistMedicationChanges({
    medicationValues,
    scheduleSetup,
    saveWithSchedule: async (...args) => { calls.push(args); return { medication: { id: 'saved' } } },
    updateDetails: async () => assert.fail('new medication must not use the edit path'),
  })
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], null)
  assert.equal(calls[0][1].name, 'Corrected medication name')
  assert.deepEqual(calls[0][2].scheduledTimes, ['08:30:00'])
  assert.equal(result.savedWithSchedule, true)
})
