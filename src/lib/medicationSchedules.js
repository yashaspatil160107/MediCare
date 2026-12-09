import { supabase } from './supabase.js'
import { assertQuerySucceeded, getAuthenticatedUserId, setupError } from './phase6Setup.js'
import { getScheduleConfirmationKey, normalizeScheduleDefiningData } from './scheduleConfirmation.js'

const SCHEDULE_COLUMNS = 'id, user_id, medication_id, frequency, schedule_classification, scheduled_times, timezone, effective_start_date, effective_end_date, created_at'

function mapRpcError(error) {
  let mappedError
  if (error?.code === '23502' && /timezone preference/i.test(error.message ?? '')) {
    mappedError = setupError('TIMEZONE_PREFERENCE_REQUIRED', 'Save your timezone in Dashboard Settings before creating or changing a medication schedule.')
  } else if (/timezone.*(?:valid IANA|valid|invalid|unsupported|identifier)|(?:invalid|unsupported).*timezone/i.test(error?.message ?? '')) {
    mappedError = setupError('TIMEZONE_PREFERENCE_INVALID', 'Your saved timezone is invalid or unsupported. Correct and save it in Dashboard Settings before creating or changing a medication schedule.')
  } else if (error?.code === 'P0002') {
    mappedError = setupError('MEDICATION_NOT_FOUND', 'This active medication could not be found in your account.')
  } else if (error?.code === '42501' || error?.code === '28000') {
    mappedError = setupError('AUTHENTICATION_REQUIRED', 'Your session does not have permission to save this schedule.')
  } else if (error?.code === '23P01') {
    mappedError = setupError('SCHEDULE_PERIOD_OVERLAP', 'This effective date overlaps another saved schedule. Choose a later date and try again.')
  } else if (error?.code === '22023' && /must start after the latest saved version/i.test(error.message ?? '')) {
    mappedError = setupError('SCHEDULE_VERSION_ORDER', 'Choose an effective start date after the latest saved schedule version.')
  } else if (error?.code === '23514' && /frequency_time_count/i.test(error.message ?? '')) {
    mappedError = setupError('SCHEDULE_TIME_COUNT_MISMATCH', 'The number of scheduled times must match the confirmed frequency.')
  } else if (error?.code === '22023' || error?.code === '23514') {
    mappedError = setupError('INVALID_SCHEDULE', 'The schedule details or effective dates are invalid. Review them and try again.')
  } else {
    mappedError = setupError('SCHEDULE_UPDATE_FAILED', 'Medication and schedule changes could not be saved. Your existing data was not changed. Try again.')
  }
  mappedError.cause = error
  return mappedError
}

export async function readMedicationScheduleVersionsWithClient(client, medicationId) {
  const userId = await getAuthenticatedUserId(client)
  const { data: medication, error: medicationError } = await client
    .from('medications')
    .select('id')
    .eq('id', medicationId)
    .eq('user_id', userId)
    .is('archived_at', null)
    .maybeSingle()
  assertQuerySucceeded(medicationError, 'MEDICATION_READ_FAILED', 'The medication could not be verified. Refresh and try again.')
  if (!medication) throw setupError('MEDICATION_NOT_FOUND', 'This active medication could not be found in your account.')

  const { data, error } = await client
    .from('medication_schedule_versions')
    .select(SCHEDULE_COLUMNS)
    .eq('user_id', userId)
    .eq('medication_id', medicationId)
    .order('effective_start_date', { ascending: true })
  assertQuerySucceeded(error, 'SCHEDULES_READ_FAILED', 'Medication schedule versions could not be loaded. Try again.')
  return data ?? []
}

export async function saveMedicationWithScheduleWithClient(client, {
  medicationId = null,
  medicationValues,
  scheduleSetup,
} = {}) {
  if (!client?.rpc) throw setupError('SUPABASE_NOT_CONFIGURED', 'Supabase is not configured.')
  if (scheduleSetup?.confirmed !== true) throw setupError('SCHEDULE_CONFIRMATION_REQUIRED', 'Confirm the schedule details before saving.')
  const normalizedSchedule = normalizeScheduleDefiningData(scheduleSetup.normalizedSchedule)
  const confirmationKey = getScheduleConfirmationKey(normalizedSchedule)
  if (!scheduleSetup.confirmationKey || scheduleSetup.confirmationKey !== confirmationKey) {
    throw setupError('SCHEDULE_CONFIRMATION_REQUIRED', 'Confirm the final schedule details before saving.')
  }
  if (!medicationValues || typeof medicationValues !== 'object') throw setupError('INVALID_MEDICATION', 'Medication details are incomplete.')
  for (const field of ['name', 'strength']) {
    if (typeof medicationValues[field] !== 'string' || !medicationValues[field].trim()) {
      throw setupError('INVALID_MEDICATION', 'Medication name and strength are required.')
    }
  }
  if (medicationValues.frequency !== normalizedSchedule.frequency
      || medicationValues.dosage_instructions !== normalizedSchedule.dosageInstructions
      || medicationValues.start_date !== normalizedSchedule.startDate
      || medicationValues.end_date !== normalizedSchedule.endDate
      || JSON.stringify(medicationValues.scheduled_times) !== JSON.stringify(normalizedSchedule.scheduledTimes)) {
    throw setupError('SCHEDULE_FIELDS_MISMATCH', 'Medication fields must match the confirmed normalized schedule values.')
  }

  const payload = {
    name: medicationValues.name.trim(),
    strength: medicationValues.strength.trim(),
    dosage_instructions: normalizedSchedule.dosageInstructions,
    dosage_form: medicationValues.dosage_form ?? null,
    frequency: normalizedSchedule.frequency,
    scheduled_times: [...normalizedSchedule.scheduledTimes],
    start_date: normalizedSchedule.startDate,
    end_date: normalizedSchedule.endDate,
    notes: medicationValues.notes?.trim() || null,
  }
  const { data, error } = await client.rpc('save_medication_with_schedule', {
    p_medication_id: medicationId,
    p_medication_values: payload,
    p_schedule_classification: normalizedSchedule.classification,
    p_effective_start_date: normalizedSchedule.effectiveStartDate,
    p_effective_end_date: normalizedSchedule.effectiveEndDate,
    p_confirmed: true,
  })
  if (error) throw mapRpcError(error)
  if (!data?.medication || !data?.schedule_version) {
    throw setupError('SCHEDULE_UPDATE_FAILED', 'The schedule save returned an incomplete result. Refresh before trying again.')
  }
  return data
}

export async function readMedicationScheduleVersions(medicationId) {
  if (!supabase) throw setupError('SUPABASE_NOT_CONFIGURED', 'Supabase is not configured.')
  return readMedicationScheduleVersionsWithClient(supabase, medicationId)
}
