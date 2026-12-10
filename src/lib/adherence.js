import { supabase } from './supabase.js'
import { getAuthenticatedUserId, setupError, validateIanaTimezone } from './phase6Setup.js'

function localDateInTimezone(value, timezone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(value)
  const date = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]))
  return `${date.year}-${date.month}-${date.day}`
}

export function shiftLocalDate(value, days) {
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(0)
  date.setUTCHours(0, 0, 0, 0)
  date.setUTCFullYear(year, month - 1, day + days)
  return `${String(date.getUTCFullYear()).padStart(4, '0')}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
}

export function getDoseDateInTimezone(dose, timezone) {
  const scheduledAt = dose?.scheduled_at ? new Date(dose.scheduled_at) : null
  if (scheduledAt && !Number.isNaN(scheduledAt.getTime()) && timezone) {
    return localDateInTimezone(scheduledAt, timezone)
  }
  return dose?.scheduled_local_date ?? ''
}

export function getEffectiveDoseStatus(dose, now = new Date()) {
  if (dose?.status !== 'scheduled') return dose?.status
  const scheduledAt = new Date(dose?.scheduled_at)
  if (!dose?.scheduled_at || Number.isNaN(scheduledAt.getTime())) return 'scheduled'
  return scheduledAt.getTime() <= now.getTime() ? 'missed' : 'scheduled'
}

function isDoseInMedicationScope(dose, medication, timezone) {
  if (!medication || medication.archived_at) return false
  const scheduleDate = dose.scheduled_local_date
  if (medication.start_date && scheduleDate < medication.start_date) return false
  if (medication.end_date && scheduleDate > medication.end_date) return false
  const reportDate = getDoseDateInTimezone(dose, timezone)
  return Boolean(reportDate)
}

export function getAdherenceDateRange(period, timezone, now = new Date()) {
  if (!['week', 'month'].includes(period)) throw setupError('INVALID_ADHERENCE_PERIOD', 'Choose a weekly or monthly adherence view.')
  const zone = validateIanaTimezone(timezone)
  const today = localDateInTimezone(now, zone)
  const startDate = period === 'week' ? shiftLocalDate(today, -6) : `${today.slice(0, 7)}-01`
  return { startDate, endDate: today }
}

export function calculateRecordedOutcomeRate(taken, missed) {
  const recordedOutcomes = taken + missed
  return recordedOutcomes === 0 ? null : Math.round((taken / recordedOutcomes) * 100)
}

export function calculateAdherence(doses, medications = [], { now = new Date(), timezone = '', requireMedicationMatch = false } = {}) {
  const medicationById = new Map(medications.map((medication) => [medication.id, medication]))
  const scopedDoses = requireMedicationMatch || medications.length
    ? doses.filter((dose) => isDoseInMedicationScope(dose, medicationById.get(dose.medication_id), timezone))
    : doses
  const summary = { total: scopedDoses.length, taken: 0, pending: 0, missed: 0 }
  const byDay = new Map()
  const byMedication = new Map()

  for (const dose of scopedDoses) {
    const status = getEffectiveDoseStatus(dose, now)
    const reportDate = getDoseDateInTimezone(dose, timezone)
    if (status === 'taken') summary.taken += 1
    else if (status === 'missed') summary.missed += 1
    else if (status === 'scheduled') summary.pending += 1

    const day = byDay.get(reportDate) ?? { date: reportDate, total: 0, taken: 0, pending: 0, missed: 0 }
    day.total += 1
    if (status === 'taken') day.taken += 1
    else if (status === 'missed') day.missed += 1
    else if (status === 'scheduled') day.pending += 1
    byDay.set(reportDate, day)

    const medication = medicationById.get(dose.medication_id)
    const medicationRow = byMedication.get(dose.medication_id) ?? {
      id: dose.medication_id,
      name: medication?.name ?? 'Medication unavailable',
      strength: medication?.strength ?? '',
      total: 0,
      taken: 0,
      pending: 0,
      missed: 0,
    }
    medicationRow.total += 1
    if (status === 'taken') medicationRow.taken += 1
    else if (status === 'missed') medicationRow.missed += 1
    else if (status === 'scheduled') medicationRow.pending += 1
    byMedication.set(dose.medication_id, medicationRow)
  }

  const decided = summary.taken + summary.missed
  const medicationSummaries = [...byMedication.values()]
    .map((medication) => ({
      ...medication,
      adherenceRate: calculateRecordedOutcomeRate(medication.taken, medication.missed),
    }))
    .sort((left, right) => left.name.localeCompare(right.name))
  return {
    ...summary,
    adherenceRate: calculateRecordedOutcomeRate(summary.taken, summary.missed),
    byDay: [...byDay.values()].sort((left, right) => left.date.localeCompare(right.date)),
    byMedication: medicationSummaries,
    hasDecidedHistory: decided > 0,
  }
}

export async function loadAdherenceReportWithClient(client, period, now = new Date()) {
  const userId = await getAuthenticatedUserId(client)
  const { data: preference, error: preferenceError } = await client
    .from('user_preferences').select('timezone').eq('user_id', userId).maybeSingle()
  if (preferenceError) throw setupError('ADHERENCE_TIMEZONE_READ_FAILED', 'Your saved timezone could not be loaded. Try again.')
  if (!preference?.timezone) throw setupError('ADHERENCE_TIMEZONE_REQUIRED', 'Save your timezone in Dashboard Settings to view adherence by local date.')
  const range = getAdherenceDateRange(period, preference.timezone, now)
  const queryStartDate = shiftLocalDate(range.startDate, -2)
  const queryEndDate = shiftLocalDate(range.endDate, 2)
  const { data: doses, error: doseError } = await client
    .from('medication_doses')
    .select('id, user_id, medication_id, scheduled_local_date, scheduled_local_time, scheduled_at, timezone, status, marked_at')
    .eq('user_id', userId)
    .gte('scheduled_local_date', queryStartDate)
    .lte('scheduled_local_date', queryEndDate)
    .order('scheduled_local_date', { ascending: true })
    .order('scheduled_local_time', { ascending: true })
  if (doseError) throw setupError('ADHERENCE_DOSES_READ_FAILED', 'Adherence records could not be loaded. Try again.')

  const rows = doses ?? []
  const medicationIds = [...new Set(rows.map((dose) => dose.medication_id))]
  let medications = []
  if (medicationIds.length) {
    const { data, error } = await client.from('medications').select('id, name, strength, start_date, end_date, archived_at').eq('user_id', userId).in('id', medicationIds)
    if (error) throw setupError('ADHERENCE_MEDICATIONS_READ_FAILED', 'Medication names for adherence records could not be loaded.')
    medications = data ?? []
  }
  const inRangeRows = rows.filter((dose) => {
    const reportDate = getDoseDateInTimezone(dose, preference.timezone)
    return reportDate >= range.startDate && reportDate <= range.endDate
  })
  return { period, range, ...calculateAdherence(inRangeRows, medications, { now, timezone: preference.timezone, requireMedicationMatch: true }) }
}

export async function loadAdherenceReport(period, now = new Date()) {
  if (!supabase) throw setupError('SUPABASE_NOT_CONFIGURED', 'Supabase is not configured.')
  return loadAdherenceReportWithClient(supabase, period, now)
}
