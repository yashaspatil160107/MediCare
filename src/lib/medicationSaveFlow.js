import { setupError } from './phase6Setup.js'

export async function persistMedicationChanges({
  medicationId = null,
  medicationValues,
  scheduleSetup,
  saveWithSchedule,
  updateDetails,
}) {
  if (scheduleSetup) {
    await saveWithSchedule(medicationId, medicationValues, scheduleSetup)
    return { savedWithSchedule: true }
  }

  if (!medicationId) {
    throw setupError('SCHEDULE_SETUP_REQUIRED', 'Choose and confirm a schedule classification before adding this medication.')
  }

  await updateDetails(medicationId, medicationValues)
  return { savedWithSchedule: false }
}
