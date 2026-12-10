import { supabase } from './supabase.js'
import { calculateAdherence, getAdherenceDateRange, getDoseDateInTimezone, getEffectiveDoseStatus, shiftLocalDate } from './adherence.js'
import { validateIanaTimezone } from './scheduleGeneration.js'

function dashboardError(code, message, cause) {
  const error = new Error(message)
  error.code = code
  if (cause) error.cause = cause
  return error
}

function localDateTime(value) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? Number.POSITIVE_INFINITY : date.getTime()
}

export function applyOverviewDoseTaken(overview, doseId, updatedDose, now = new Date()) {
  if (!overview || !doseId || updatedDose?.status !== 'taken') return overview
  const previous = overview.todayDoses.find((dose) => dose.id === doseId)
  if (!previous || previous.status !== 'scheduled') return overview
  const takenDose = { ...previous, ...updatedDose }
  const previousStatus = getEffectiveDoseStatus(previous, now)
  const reportDate = getDoseDateInTimezone(previous, overview.timezone)
  const wasMissed = previousStatus === 'missed'
  const taken = overview.adherence.taken + 1
  const missed = Math.max(0, overview.adherence.missed - Number(wasMissed))
  const pending = Math.max(0, overview.adherence.pending - Number(previousStatus === 'scheduled'))
  const medicationTaken = (medication) => {
    const medicationTakenCount = medication.taken + 1
    const medicationMissedCount = Math.max(0, medication.missed - Number(wasMissed))
    const medicationPendingCount = Math.max(0, medication.pending - Number(previousStatus === 'scheduled'))
    const outcomeCount = medicationTakenCount + medicationMissedCount
    return {
      ...medication,
      taken: medicationTakenCount,
      missed: medicationMissedCount,
      pending: medicationPendingCount,
      adherenceRate: outcomeCount ? Math.round((medicationTakenCount / outcomeCount) * 100) : null,
    }
  }
  return {
    ...overview,
    todayDoses: overview.todayDoses.map((dose) => dose.id === doseId ? takenDose : dose),
    upcomingDoses: overview.upcomingDoses.filter((dose) => dose.id !== doseId),
    todayTaken: overview.todayTaken + 1,
    adherence: {
      ...overview.adherence,
      pending,
      taken,
      missed,
      adherenceRate: Math.round((taken / (taken + missed)) * 100),
      hasDecidedHistory: true,
      byDay: overview.adherence.byDay.map((day) => day.date === reportDate
        ? { ...day, pending: Math.max(0, day.pending - Number(previousStatus === 'scheduled')), missed: Math.max(0, day.missed - Number(wasMissed)), taken: day.taken + 1 }
        : day),
      byMedication: overview.adherence.byMedication.map((medication) => medication.id === previous.medication_id
        ? medicationTaken(medication)
        : medication),
    },
    recentActivity: [takenDose, ...overview.recentActivity.filter((dose) => dose.id !== doseId)].slice(0, 4),
  }
}

export function applyOverviewDoseCorrection(overview, doseId, correctedDose, now = new Date()) {
  if (!overview || correctedDose?.status !== 'scheduled') return overview
  const previous = overview.todayDoses.find((dose) => dose.id === doseId)
  if (!previous || previous.status !== 'taken') return overview
  const scheduleUnchanged = correctedDose.scheduled_at === previous.scheduled_at
    && correctedDose.scheduled_local_date === previous.scheduled_local_date
    && correctedDose.scheduled_local_time === previous.scheduled_local_time
    && correctedDose.timezone === previous.timezone
  if (!scheduleUnchanged) return overview

  const reportDate = getDoseDateInTimezone(previous, overview.timezone)
  const correctedStatus = getEffectiveDoseStatus(correctedDose, now)
  const taken = Math.max(0, overview.adherence.taken - 1)
  const missed = overview.adherence.missed + Number(correctedStatus === 'missed')
  const pending = overview.adherence.pending + Number(correctedStatus === 'scheduled')
  const recorded = taken + missed
  const correction = { ...previous, ...correctedDose }
  const upcoming = reportDate === overview.today
    && localDateTime(previous.scheduled_at) > now.getTime()
  const upcomingDoses = overview.upcomingDoses.filter((dose) => dose.id !== doseId)
  if (upcoming) upcomingDoses.push(correction)
  upcomingDoses.sort((left, right) => localDateTime(left.scheduled_at) - localDateTime(right.scheduled_at))

  return {
    ...overview,
    todayDoses: overview.todayDoses.map((dose) => dose.id === doseId ? correction : dose),
    upcomingDoses,
    todayTaken: reportDate === overview.today ? Math.max(0, overview.todayTaken - 1) : overview.todayTaken,
    adherence: {
      ...overview.adherence,
      taken,
      pending,
      adherenceRate: recorded === 0 ? null : Math.round((taken / recorded) * 100),
      hasDecidedHistory: recorded > 0,
      byDay: overview.adherence.byDay.map((day) => day.date === reportDate
        ? { ...day, taken: Math.max(0, day.taken - 1), pending: day.pending + Number(correctedStatus === 'scheduled'), missed: day.missed + Number(correctedStatus === 'missed') }
        : day),
      byMedication: overview.adherence.byMedication.map((medication) => medication.id === previous.medication_id
        ? {
            ...medication,
            taken: Math.max(0, medication.taken - 1),
            pending: medication.pending + Number(correctedStatus === 'scheduled'),
            missed: medication.missed + Number(correctedStatus === 'missed'),
            adherenceRate: medication.taken - 1 + medication.missed + Number(correctedStatus === 'missed') === 0
              ? null
              : Math.round(((medication.taken - 1) / (medication.taken - 1 + medication.missed + Number(correctedStatus === 'missed'))) * 100),
          }
        : medication),
    },
    recentActivity: overview.recentActivity.filter((dose) => dose.id !== doseId),
  }
}

export async function loadDashboardOverviewWithClient(client, now = new Date()) {
  if (!client) throw dashboardError('SUPABASE_NOT_CONFIGURED', 'Supabase is not configured.')
  let authResult
  try { authResult = await client.auth.getUser() }
  catch (cause) { throw dashboardError('OVERVIEW_AUTH_READ_FAILED', 'Your account session could not be checked. Please sign in again.', cause) }
  const { data: authData, error: authError } = authResult
  const userId = authData?.user?.id
  if (authError || !userId) throw dashboardError('AUTHENTICATION_REQUIRED', 'Sign in to view your overview.')

  let preferenceResult
  let medicationResult
  try {
    [preferenceResult, medicationResult] = await Promise.all([
      client.from('user_preferences').select('timezone').eq('user_id', userId).maybeSingle(),
      client.from('medications')
        .select('id, name, strength, dosage_instructions, start_date, end_date, archived_at, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false }),
    ])
  } catch (cause) {
    throw dashboardError('OVERVIEW_READ_FAILED', 'Your overview could not be loaded. Please try again.', cause)
  }

  if (preferenceResult.error) throw dashboardError('OVERVIEW_PREFERENCES_READ_FAILED', 'Your timezone preference could not be loaded. Please try again.')
  if (medicationResult.error) throw dashboardError('OVERVIEW_MEDICATIONS_READ_FAILED', 'Your medication list could not be loaded. Please try again.')

  const allMedications = medicationResult.data ?? []
  const medications = allMedications.filter((medication) => !medication.archived_at)
  const timezoneValue = preferenceResult.data?.timezone ?? ''
  if (!timezoneValue) {
    return {
      userId,
      timezone: '',
      timezoneError: 'Save your confirmed timezone in Dashboard Settings to view schedule and date-based progress.',
      today: null,
      medications,
      medicationCount: medications.length,
      todayDoses: [],
      upcomingDoses: [],
      todayTaken: 0,
      adherence: calculateAdherence([], allMedications),
      recentActivity: [],
    }
  }

  let timezone
  try { timezone = validateIanaTimezone(timezoneValue) }
  catch { throw dashboardError('OVERVIEW_TIMEZONE_INVALID', 'Correct your saved timezone in Dashboard Settings before viewing schedule and progress information.') }

  let range
  try { range = getAdherenceDateRange('month', timezone, now) }
  catch { throw dashboardError('OVERVIEW_TIMEZONE_INVALID', 'Correct your saved timezone in Dashboard Settings before viewing schedule and progress information.') }

  let doseResult
  try {
    doseResult = await client.from('medication_doses')
      .select('id, user_id, medication_id, scheduled_local_date, scheduled_local_time, scheduled_at, status, marked_at')
      .eq('user_id', userId)
      .gte('scheduled_local_date', shiftLocalDate(range.startDate, -2))
      .lte('scheduled_local_date', shiftLocalDate(range.endDate, 2))
      .order('scheduled_local_date', { ascending: true })
      .order('scheduled_local_time', { ascending: true })
  } catch (cause) {
    throw dashboardError('OVERVIEW_DOSES_READ_FAILED', 'Your medication progress could not be loaded. Please try again.', cause)
  }
  const { data: doseRows, error: doseError } = doseResult
  if (doseError) throw dashboardError('OVERVIEW_DOSES_READ_FAILED', 'Your medication progress could not be loaded. Please try again.')

  const medicationById = new Map(allMedications.map((medication) => [medication.id, medication]))
  const doses = (doseRows ?? [])
    .map((dose) => ({ ...dose, medication: medicationById.get(dose.medication_id) ?? null }))
    .filter((dose) => {
      const medication = medicationById.get(dose.medication_id)
      const reportDate = getDoseDateInTimezone(dose, timezone)
      return medication && !medication.archived_at
        && (!medication.start_date || dose.scheduled_local_date >= medication.start_date)
        && (!medication.end_date || dose.scheduled_local_date <= medication.end_date)
        && reportDate >= range.startDate && reportDate <= range.endDate
    })
  const todayDoses = doses.filter((dose) => getDoseDateInTimezone(dose, timezone) === range.endDate)
  const upcomingDoses = todayDoses.filter((dose) => dose.status === 'scheduled' && localDateTime(dose.scheduled_at) > now.getTime())
  const adherence = calculateAdherence(doses, allMedications, { now, timezone, requireMedicationMatch: true })
  const recentActivity = doses
    .filter((dose) => dose.marked_at && ['taken', 'missed'].includes(dose.status))
    .sort((left, right) => localDateTime(right.marked_at) - localDateTime(left.marked_at))
    .slice(0, 4)

  return {
    userId,
    timezone,
    timezoneError: '',
    today: range.endDate,
    monthRange: range,
    medications,
    medicationCount: medications.length,
    todayDoses,
    upcomingDoses,
    todayTaken: todayDoses.filter((dose) => dose.status === 'taken').length,
    adherence,
    recentActivity,
  }
}

export async function loadDashboardOverview(now = new Date()) {
  if (!supabase) throw dashboardError('SUPABASE_NOT_CONFIGURED', 'Supabase is not configured.')
  return loadDashboardOverviewWithClient(supabase, now)
}
