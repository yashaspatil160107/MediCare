import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const medicationsPage = await readFile(new URL('../pages/MedicationsPage.jsx', import.meta.url), 'utf8')
const schedulePage = await readFile(new URL('../pages/SchedulePage.jsx', import.meta.url), 'utf8')
const overviewPage = await readFile(new URL('../pages/DashboardOverview.jsx', import.meta.url), 'utf8')
const doseTracking = await readFile(new URL('./doseTracking.js', import.meta.url), 'utf8')

test('medication UI keeps archive and restore, with permanent deletion unavailable', () => {
  assert.match(medicationsPage, /archiveMedication\(/)
  assert.match(medicationsPage, /restoreMedication\(/)
  assert.match(medicationsPage, /Archived Medications/)
  assert.match(medicationsPage, /Permanent deletion is temporarily unavailable/)
  assert.doesNotMatch(medicationsPage, /permanentlyDeleteArchivedMedication|permanently_delete_archived_medication|confirmDelete|permanent-delete|Permanently Delete/)
})

test('Schedule and Overview keep normal Taken actions but expose no correction flow', () => {
  for (const page of [schedulePage, overviewPage]) {
    assert.match(page, /markMedicationDoseTaken/)
    assert.doesNotMatch(page, /correctMedicationDoseTaken|correct_medication_dose_taken|Correct status|doseToCorrect|handleCorrectDose|ConfirmActionDialog/)
  }
})

test('future-dose UI guard remains client-side and is not described as database enforcement', () => {
  assert.match(schedulePage, /isDoseEligibleToMarkTaken/)
  assert.match(overviewPage, /isDoseEligibleToMarkTaken/)
  assert.match(doseTracking, /presentation-only hint based on the device clock/i)
  assert.match(doseTracking, /does not enforce due time/i)
  assert.doesNotMatch(doseTracking, /remains authoritative if the device clock/i)
})
