import assert from 'node:assert/strict'
import test from 'node:test'
import { persistMedicationChanges } from './medicationSaveFlow.js'

test('new medication creation always uses the schedule RPC path', async () => {
  const calls = []
  const result = await persistMedicationChanges({
    medicationId: null,
    medicationValues: { name: 'Medication A' },
    scheduleSetup: { classification: 'needs_confirmation', confirmed: true },
    saveWithSchedule: async (...args) => calls.push(['rpc', ...args]),
    updateDetails: async (...args) => calls.push(['update', ...args]),
  })
  assert.deepEqual(result, { savedWithSchedule: true })
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], 'rpc')
  assert.equal(calls[0][1], null)
})

test('missing schedule setup rejects creation without invoking a persistence path', async () => {
  const calls = []
  await assert.rejects(
    persistMedicationChanges({
      medicationId: null,
      medicationValues: { name: 'Medication A' },
      saveWithSchedule: async (...args) => calls.push(['rpc', ...args]),
      updateDetails: async (...args) => calls.push(['update', ...args]),
    }),
    { code: 'SCHEDULE_SETUP_REQUIRED' },
  )
  assert.deepEqual(calls, [])
})

test('RPC failures propagate so the form cannot report a successful save', async () => {
  const failure = new Error('The schedule could not be saved.')
  await assert.rejects(
    persistMedicationChanges({
      medicationId: null,
      medicationValues: { name: 'Medication A' },
      scheduleSetup: { classification: 'needs_confirmation', confirmed: true },
      saveWithSchedule: async () => { throw failure },
      updateDetails: async () => assert.fail('Creation must not use medication update.'),
    }),
    failure,
  )
})

test('editing without schedule changes preserves the existing update path', async () => {
  const calls = []
  const result = await persistMedicationChanges({
    medicationId: 'med-1', medicationValues: { notes: 'Changed note' },
    saveWithSchedule: async (...args) => calls.push(['rpc', ...args]),
    updateDetails: async (...args) => calls.push(['update', ...args]),
  })
  assert.deepEqual(result, { savedWithSchedule: false })
  assert.deepEqual(calls, [['update', 'med-1', { notes: 'Changed note' }]])
})

test('editing a schedule continues through the atomic RPC path', async () => {
  const calls = []
  await persistMedicationChanges({
    medicationId: 'med-1', medicationValues: { frequency: 'Twice daily' },
    scheduleSetup: { classification: 'recognized_schedule', confirmed: true },
    saveWithSchedule: async (...args) => calls.push(args),
    updateDetails: async () => assert.fail('Schedule edits must not use the non-schedule update path.'),
  })
  assert.equal(calls[0][0], 'med-1')
})
