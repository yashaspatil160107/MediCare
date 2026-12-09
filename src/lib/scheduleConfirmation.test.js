import assert from 'node:assert/strict'
import test from 'node:test'
import {
  getScheduleConfirmationKey,
  normalizeScheduleDefiningData,
  prepareConfirmedMedicationSubmission,
} from './scheduleConfirmation.js'

const formValues = {
  name: 'Medication A', strength: '10 mg', dosage_instructions: ' Use as prescribed ', dosage_form: 'Tablet',
  frequency: 'Twice daily', scheduled_times: ['08:00', '20:00'], start_date: '2026-01-01', end_date: '', notes: 'Keep note',
}
const setup = { classification: 'recognized_schedule', effectiveStartDate: '2026-01-01', effectiveEndDate: '' }
function normalized(values = formValues, classification = setup.classification, extra = {}) {
  return normalizeScheduleDefiningData({
    frequency: values.frequency, scheduledTimes: values.scheduled_times,
    classification, startDate: values.start_date, endDate: values.end_date,
    effectiveStartDate: values.start_date, effectiveEndDate: '',
    dosageInstructions: values.dosage_instructions, ...extra,
  })
}
function prepared(values = formValues, confirmedKey = getScheduleConfirmationKey(normalized(values))) {
  return prepareConfirmedMedicationSubmission({
    values, scheduleClassification: setup.classification,
    effectiveStartDate: values.start_date, effectiveEndDate: '', confirmedScheduleKey: confirmedKey,
  })
}

test('normalization makes frequency, instructions, times, and optional dates consistent', () => {
  const a = normalizeScheduleDefiningData({
    frequency: '  Twice daily ', scheduledTimes: ['08:00', '20:00'], classification: 'recognized_schedule',
    startDate: '2026-01-01', endDate: '', effectiveStartDate: '2026-01-01', effectiveEndDate: '',
    dosageInstructions: ' Use as prescribed ',
  })
  const b = normalizeScheduleDefiningData({
    frequency: 'Twice daily', scheduledTimes: ['08:00:00', '20:00:00'], classification: 'recognized_schedule',
    startDate: '2026-01-01', endDate: null, effectiveStartDate: '2026-01-01', effectiveEndDate: null,
    dosageInstructions: 'Use as prescribed',
  })
  assert.deepEqual(a, b)
  assert.equal(getScheduleConfirmationKey(a), getScheduleConfirmationKey(b))
})

test('all four recognized frequencies require exactly their corresponding number of times', () => {
  const combinations = [
    ['Once daily', ['08:00']],
    ['Twice daily', ['08:00', '20:00']],
    ['Three times daily', ['08:00', '14:00', '20:00']],
    ['Four times daily', ['08:00', '12:00', '16:00', '20:00']],
  ]
  for (const [frequency, scheduledTimes] of combinations) {
    assert.equal(normalized({ ...formValues, frequency, scheduled_times: scheduledTimes }).scheduledTimes.length, scheduledTimes.length)
  }
})

test('recognized schedules accept distinct times and reject duplicate times', () => {
  const valid = normalized({ ...formValues, frequency: 'Three times daily', scheduled_times: ['08:00', '14:00', '20:00'] })
  assert.deepEqual(valid.scheduledTimes, ['08:00:00', '14:00:00', '20:00:00'])
  assert.throws(
    () => normalized({ ...formValues, frequency: 'Twice daily', scheduled_times: ['08:00', '08:00:00'] }),
    { code: 'DUPLICATE_SCHEDULE_TIMES' },
  )
})

test('all recognized frequency/time-count mismatches are rejected without changing times', () => {
  const counts = { 'Once daily': 1, 'Twice daily': 2, 'Three times daily': 3, 'Four times daily': 4 }
  for (const [frequency, expected] of Object.entries(counts)) {
    for (let count = 0; count <= 4; count += 1) {
      if (count === expected) continue
      const scheduledTimes = Array.from({ length: count }, (_, index) => `${String(8 + index * 2).padStart(2, '0')}:00`)
      assert.throws(
        () => normalized({ ...formValues, frequency, scheduled_times: scheduledTimes }),
        { code: count === 0 ? 'SCHEDULE_TIMES_REQUIRED' : 'SCHEDULE_TIME_COUNT_MISMATCH' },
      )
    }
  }
})

test('changing each schedule-defining field blocks submission until reconfirmed', () => {
  const confirmation = getScheduleConfirmationKey(normalized())
  const changes = [
    { ...formValues, frequency: 'Once daily', scheduled_times: ['08:00'] },
    { ...formValues, scheduled_times: ['08:30', '20:00'] },
    { ...formValues, start_date: '2026-01-02' },
    { ...formValues, end_date: '2026-02-01' },
    { ...formValues, dosage_instructions: 'Use only as directed' },
  ]
  for (const changedValues of changes) {
    assert.throws(() => prepared(changedValues, confirmation), { code: 'SCHEDULE_CONFIRMATION_REQUIRED' })
  }
  assert.throws(() => prepareConfirmedMedicationSubmission({
    values: { ...formValues, scheduled_times: [] }, scheduleClassification: 'as_needed', effectiveStartDate: formValues.start_date,
    effectiveEndDate: '', confirmedScheduleKey: confirmation,
  }), { code: 'SCHEDULE_CONFIRMATION_REQUIRED' })
  assert.throws(() => prepareConfirmedMedicationSubmission({
    values: formValues, scheduleClassification: setup.classification, effectiveStartDate: '2026-01-03',
    effectiveEndDate: '', confirmedScheduleKey: confirmation,
  }), { code: 'SCHEDULE_CONFIRMATION_REQUIRED' })
  assert.throws(() => prepareConfirmedMedicationSubmission({
    values: formValues, scheduleClassification: setup.classification, effectiveStartDate: formValues.start_date,
    effectiveEndDate: '2026-02-03', confirmedScheduleKey: confirmation,
  }), { code: 'SCHEDULE_CONFIRMATION_REQUIRED' })
})

test('notes do not invalidate confirmation and payload shares the same normalized schedule', () => {
  const key = getScheduleConfirmationKey(normalized())
  const submission = prepared({ ...formValues, notes: '  updated note  ' }, key)
  assert.equal(submission.scheduleSetup.confirmationKey, key)
  assert.deepEqual(submission.scheduleSetup.normalizedSchedule, normalized())
  assert.equal(submission.dosage_instructions, submission.scheduleSetup.normalizedSchedule.dosageInstructions)
  assert.equal(submission.frequency, submission.scheduleSetup.normalizedSchedule.frequency)
  assert.deepEqual(submission.scheduled_times, submission.scheduleSetup.normalizedSchedule.scheduledTimes)
  assert.equal(submission.notes, 'updated note')
})

test('empty and malformed schedules cannot be confirmed or submitted', () => {
  for (const times of [[], [''], ['25:99']]) {
    assert.throws(() => normalized({ ...formValues, scheduled_times: times }))
    assert.throws(() => prepared({ ...formValues, scheduled_times: times }))
  }
  assert.throws(() => normalizeScheduleDefiningData({
    frequency: 'Twice daily', scheduledTimes: ['08:00'], classification: 'recognized_schedule',
    startDate: '', endDate: '', effectiveStartDate: '', effectiveEndDate: '', dosageInstructions: 'ok',
  }))
})
