import { supabase } from './supabase.js'
import { validateGenerationRange, validateIanaTimezone } from './scheduleGeneration.js'

const doseColumns = 'id, user_id, medication_id, schedule_version_id, scheduled_local_date, scheduled_local_time, timezone, scheduled_at, status, marked_at'

export class DoseTrackingError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'DoseTrackingError'
    this.code = code
  }
}

function fail(code, message) {
  throw new DoseTrackingError(code, message)
}

async function getAuthenticatedUserId(client) {
  if (!client) fail('SUPABASE_NOT_CONFIGURED', 'Supabase is not configured.')
  const { data, error } = await client.auth.getUser()
  if (error || !data?.user?.id) fail('AUTHENTICATION_REQUIRED', 'Sign in to view or update your schedule.')
  return data.user.id
}

function addCalendarDays(dateValue, days) {
  const [year, month, day] = dateValue.split('-').map(Number)
  const date = new Date(0)
  date.setUTCHours(0, 0, 0, 0)
  date.setUTCFullYear(year, month - 1, day + days)
  return `${String(date.getUTCFullYear()).padStart(4, '0')}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
}

export function getDefaultScheduleDateRange(timezone, now = new Date()) {
  const validTimezone = validateIanaTimezone(timezone)
  const dateParts = new Intl.DateTimeFormat('en-US', {
    timeZone: validTimezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const parts = Object.fromEntries(dateParts.map(({ type, value }) => [type, value]))
  const startDate = `${parts.year}-${parts.month}-${parts.day}`
  return { startDate, endDate: addCalendarDays(startDate, 7) }
}

// This is a presentation-only hint based on the device clock. The currently
// deployed database RPC checks ownership and status, but does not enforce due time.
export function isDoseEligibleToMarkTaken(dose, now = new Date()) {
  if (dose?.status !== 'scheduled' || !dose.timezone || !dose.scheduled_at) return false
  try {
    validateIanaTimezone(dose.timezone)
    const scheduledAt = Date.parse(dose.scheduled_at)
    const currentTime = now instanceof Date ? now.getTime() : Number(now)
    return Number.isFinite(scheduledAt) && Number.isFinite(currentTime) && scheduledAt <= currentTime
  } catch {
    return false
  }
}

export async function listMedicationDosesWithClient(client, { startDate, endDate } = {}) {
  validateGenerationRange(startDate, endDate)
  const userId = await getAuthenticatedUserId(client)
  const { data: doses, error: doseError } = await client
    .from('medication_doses')
    .select(doseColumns)
    .eq('user_id', userId)
    .gte('scheduled_local_date', startDate)
    .lte('scheduled_local_date', endDate)
    .order('scheduled_local_date', { ascending: true })
    .order('scheduled_local_time', { ascending: true })
  if (doseError) fail('DOSES_READ_FAILED', 'Your medication schedule could not be loaded. Please try again.')

  const doseRows = doses ?? []
  const medicationIds = [...new Set(doseRows.map((dose) => dose.medication_id).filter(Boolean))]
  if (medicationIds.length === 0) return []

  const { data: medications, error: medicationError } = await client
    .from('medications')
    .select('id, name, strength')
    .eq('user_id', userId)
    .in('id', medicationIds)
  if (medicationError) fail('MEDICATIONS_READ_FAILED', 'Medication details for this schedule could not be loaded. Please try again.')

  const medicationById = new Map((medications ?? []).map((medication) => [medication.id, medication]))
  return doseRows.map((dose) => ({
    ...dose,
    medication: medicationById.get(dose.medication_id) ?? null,
  }))
}

export async function listMedicationDoses({ startDate, endDate } = {}) {
  if (!supabase) fail('SUPABASE_NOT_CONFIGURED', 'Supabase is not configured.')
  return listMedicationDosesWithClient(supabase, { startDate, endDate })
}

export async function markMedicationDoseTakenWithClient(client, doseId) {
  if (typeof doseId !== 'string' || !doseId.trim()) fail('INVALID_DOSE_ID', 'Select a scheduled dose to update.')
  const userId = await getAuthenticatedUserId(client)
  const { data, error } = await client.rpc('mark_medication_dose_taken', { p_dose_id: doseId })
  if (error?.code === 'P0002') fail('DOSE_NOT_SCHEDULED', 'This dose is no longer scheduled or is not available in your account.')
  if (error?.code === '22023' && /not yet due|scheduled time has not arrived/i.test(error.message ?? '')) {
    fail('DOSE_NOT_DUE', 'This dose is not due yet. It will be available at its scheduled time.')
  }
  if (error?.code === '28000') fail('AUTHENTICATION_REQUIRED', 'Sign in to update your medication schedule.')
  if (error) fail('DOSE_UPDATE_FAILED', 'This dose could not be marked as taken. Please try again.')
  if (!data || data.status !== 'taken' || !data.marked_at || data.user_id !== userId) {
    fail('DOSE_NOT_SCHEDULED', 'This dose is no longer scheduled or is not available in your account.')
  }
  return data
}

export async function correctMedicationDoseTakenWithClient(client, doseId) {
  if (typeof doseId !== 'string' || !doseId.trim()) fail('INVALID_DOSE_ID', 'Select a dose to correct.')
  const userId = await getAuthenticatedUserId(client)
  const { data, error } = await client.rpc('correct_medication_dose_taken', { p_dose_id: doseId })
  if (error?.code === 'P0002') fail('DOSE_NOT_CORRECTABLE', 'This dose is no longer recorded as taken or is not available in your account.')
  if (error?.code === '28000') fail('AUTHENTICATION_REQUIRED', 'Sign in to correct your medication schedule.')
  if (error) fail('DOSE_CORRECTION_FAILED', 'This dose status could not be corrected. Please try again.')
  if (!data || data.status !== 'scheduled' || data.marked_at !== null || data.user_id !== userId) {
    fail('DOSE_CORRECTION_NOT_CONFIRMED', 'The database did not confirm that this dose returned to Scheduled.')
  }
  return data
}

export async function markMedicationDoseTaken(doseId) {
  if (!supabase) fail('SUPABASE_NOT_CONFIGURED', 'Supabase is not configured.')
  return markMedicationDoseTakenWithClient(supabase, doseId)
}

export async function correctMedicationDoseTaken(doseId) {
  if (!supabase) fail('SUPABASE_NOT_CONFIGURED', 'Supabase is not configured.')
  return correctMedicationDoseTakenWithClient(supabase, doseId)
}
