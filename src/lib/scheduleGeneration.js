const DAY_MS = 24 * 60 * 60 * 1000
export const MAX_GENERATION_RANGE_DAYS = 366

export class ScheduleGenerationError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'ScheduleGenerationError'
    this.code = code
  }
}

function error(code, message) {
  return new ScheduleGenerationError(code, message)
}

function parseDate(value, fieldName) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw error('INVALID_DATE', `${fieldName} must be a valid YYYY-MM-DD date.`)
  }
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(0)
  date.setUTCHours(0, 0, 0, 0)
  date.setUTCFullYear(year, month - 1, day)
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw error('INVALID_DATE', `${fieldName} must be a valid YYYY-MM-DD date.`)
  }
  return { value, epoch: date.getTime(), year, month, day }
}

export function validateGenerationRange(startDate, endDate) {
  const start = parseDate(startDate, 'startDate')
  const end = parseDate(endDate, 'endDate')
  if (end.epoch < start.epoch) {
    throw error('INVALID_DATE_RANGE', 'endDate must be the same as or later than startDate.')
  }
  const numberOfDays = Math.floor((end.epoch - start.epoch) / DAY_MS) + 1
  if (numberOfDays > MAX_GENERATION_RANGE_DAYS) {
    throw error('DATE_RANGE_TOO_LARGE', `Choose a date range of ${MAX_GENERATION_RANGE_DAYS} days or less.`)
  }
  return { startDate, endDate, numberOfDays }
}

export function validateIanaTimezone(timezone) {
  if (typeof timezone !== 'string' || !timezone.trim() || (timezone !== 'UTC' && !timezone.includes('/'))) {
    throw error('INVALID_TIMEZONE', 'The saved timezone is not a valid IANA timezone identifier.')
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(0)
  } catch {
    throw error('INVALID_TIMEZONE', 'The saved timezone is not supported by this browser.')
  }
  return timezone
}

function makeUtcEpoch({ year, month, day, hour = 0, minute = 0, second = 0, millisecond = 0 }) {
  const date = new Date(0)
  date.setUTCFullYear(year, month - 1, day)
  date.setUTCHours(hour, minute, second, millisecond)
  return date.getTime()
}

function parseTime(value) {
  if (typeof value !== 'string') throw error('INVALID_SCHEDULE_TIME', 'A scheduled time is not valid.')
  const match = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?$/.exec(value)
  if (!match) throw error('INVALID_SCHEDULE_TIME', 'A scheduled time must use 24-hour HH:MM or HH:MM:SS format.')
  const hour = Number(match[1])
  const minute = Number(match[2])
  const second = Number(match[3] ?? 0)
  const fraction = match[4] ?? ''
  if (hour > 23 || minute > 59 || second > 59) throw error('INVALID_SCHEDULE_TIME', 'A scheduled time is outside the valid clock range.')
  if (fraction.slice(3).replaceAll('0', '')) {
    throw error('UNSUPPORTED_TIME_PRECISION', 'Scheduled times with precision smaller than a millisecond are not supported.')
  }
  const millisecond = Number((fraction.slice(0, 3) + '000').slice(0, 3))
  const normalized = `${match[1]}:${match[2]}:${String(second).padStart(2, '0')}${millisecond ? `.${String(millisecond).padStart(3, '0')}` : ''}`
  return { hour, minute, second, millisecond, normalized }
}

function getFormatter(timezone) {
  try {
    return new Intl.DateTimeFormat('en-US-u-ca-iso8601-nu-latn', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
  } catch {
    throw error('INVALID_TIMEZONE', 'The saved timezone is not supported by this browser.')
  }
}

function getZonedParts(formatter, epoch) {
  const parts = Object.fromEntries(formatter.formatToParts(new Date(epoch)).map(({ type, value }) => [type, value]))
  return {
    year: Number(parts.year), month: Number(parts.month), day: Number(parts.day),
    hour: Number(parts.hour), minute: Number(parts.minute), second: Number(parts.second),
  }
}

function sameWallClock(a, b) {
  return a.year === b.year && a.month === b.month && a.day === b.day
    && a.hour === b.hour && a.minute === b.minute && a.second === b.second
}

// Resolve a local wall-clock time to an instant without assuming the machine's timezone.
// Repeated fall-back times use the later (standard-time) instant, matching Postgres AT TIME ZONE.
export function resolveScheduledAt(localDate, localTime, timezone) {
  const date = parseDate(localDate, 'scheduled_local_date')
  const time = parseTime(localTime)
  validateIanaTimezone(timezone)
  const formatter = getFormatter(timezone)
  const target = { ...date, ...time }
  const wallClockEpoch = makeUtcEpoch(target)
  const offsets = new Set()

  for (let hours = -36; hours <= 36; hours += 3) {
    const sampleEpoch = wallClockEpoch + hours * 60 * 60 * 1000
    const localAtSample = getZonedParts(formatter, sampleEpoch)
    const offset = makeUtcEpoch(localAtSample) - sampleEpoch
    offsets.add(offset)
  }

  const candidates = [...offsets]
    .map((offset) => wallClockEpoch - offset)
    .filter((candidate) => sameWallClock(getZonedParts(formatter, candidate), target))
    .sort((a, b) => a - b)

  if (candidates.length === 0) {
    throw error('NONEXISTENT_LOCAL_TIME', `${localDate} ${time.normalized} does not exist in ${timezone} because of a daylight-saving transition.`)
  }

  return { scheduledAt: new Date(candidates[candidates.length - 1]).toISOString(), normalizedTime: time.normalized }
}

function isDateInRange(date, start, end) {
  return date >= start && date <= end
}

function dayString(epoch) {
  const date = new Date(epoch)
  return `${String(date.getUTCFullYear()).padStart(4, '0')}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
}

function nextDate(value) {
  return dayString(parseDate(value, 'schedule date').epoch + DAY_MS)
}

function dateAtOrAfter(left, right) {
  return left >= right ? left : right
}

function dateAtOrBefore(left, right) {
  return left <= right ? left : right
}

function validateRecordDate(value, field, nullable = false) {
  if (nullable && value == null) return null
  return parseDate(value, field).value
}

export function buildDoseOccurrences({ medications, scheduleVersions, startDate, endDate, timezone, userId }) {
  validateGenerationRange(startDate, endDate)
  validateIanaTimezone(timezone)
  if (!Array.isArray(medications) || !Array.isArray(scheduleVersions)) {
    throw error('INVALID_SCHEDULE_DATA', 'Medication and schedule data must be arrays.')
  }

  const activeMedications = medications.filter((medication) => medication && !medication.archived_at)
  const scheduleByMedication = new Map()
  for (const schedule of scheduleVersions) {
    if (!schedule?.medication_id) throw error('INVALID_SCHEDULE_DATA', 'A schedule version is missing its medication reference.')
    const current = scheduleByMedication.get(schedule.medication_id) ?? []
    current.push(schedule)
    scheduleByMedication.set(schedule.medication_id, current)
  }

  const rows = []
  const skipped = { as_needed: 0, needs_confirmation: 0 }
  const occurrenceKeys = new Map()

  for (const medication of activeMedications) {
    if (!medication.id) throw error('INVALID_SCHEDULE_DATA', 'An active medication is missing its ID.')
    if (!medication.user_id || (userId && medication.user_id !== userId)) {
      throw error('OWNERSHIP_MISMATCH', 'An active medication does not belong to the authenticated user.')
    }
    const medicationStart = validateRecordDate(medication.start_date, 'medication start_date')
    const medicationEnd = validateRecordDate(medication.end_date, 'medication end_date', true)
    if (medicationEnd && medicationEnd < medicationStart) throw error('INVALID_SCHEDULE_DATA', 'A medication end date precedes its start date.')

    const medicationRangeStart = dateAtOrAfter(startDate, medicationStart)
    const medicationRangeEnd = dateAtOrBefore(endDate, medicationEnd ?? endDate)
    if (medicationRangeEnd < medicationRangeStart) continue

    const overlappingSchedules = (scheduleByMedication.get(medication.id) ?? []).flatMap((schedule) => {
      const effectiveStart = validateRecordDate(schedule.effective_start_date, 'effective_start_date')
      const effectiveEnd = validateRecordDate(schedule.effective_end_date, 'effective_end_date', true)
      if (effectiveEnd && effectiveEnd < effectiveStart) throw error('INVALID_SCHEDULE_DATA', 'A schedule version end date precedes its start date.')
      const generationStart = dateAtOrAfter(medicationRangeStart, effectiveStart)
      const generationEnd = dateAtOrBefore(medicationRangeEnd, effectiveEnd ?? endDate)
      return generationEnd < generationStart ? [] : [{ schedule, generationStart, generationEnd }]
    })

    if (overlappingSchedules.length === 0) {
      throw error('MISSING_SCHEDULE_VERSION', 'An active medication in the requested date range has no applicable schedule version.')
    }

    overlappingSchedules.sort((a, b) => a.generationStart.localeCompare(b.generationStart))
    for (let index = 1; index < overlappingSchedules.length; index += 1) {
      if (overlappingSchedules[index].generationStart <= overlappingSchedules[index - 1].generationEnd) {
        throw error('OVERLAPPING_SCHEDULE_VERSIONS', 'Two schedule versions overlap in the requested date range. Resolve their effective dates before generating doses.')
      }
      if (overlappingSchedules[index].generationStart !== nextDate(overlappingSchedules[index - 1].generationEnd)) {
        throw error('MISSING_SCHEDULE_VERSION', 'There is a gap between schedule versions in the requested date range.')
      }
    }
    if (overlappingSchedules[0].generationStart !== medicationRangeStart
        || overlappingSchedules[overlappingSchedules.length - 1].generationEnd !== medicationRangeEnd) {
      throw error('MISSING_SCHEDULE_VERSION', 'Schedule versions do not cover the full active medication period in the requested date range.')
    }

    for (const { schedule, generationStart, generationEnd } of overlappingSchedules) {
      if (!schedule.user_id || schedule.user_id !== medication.user_id) {
        throw error('OWNERSHIP_MISMATCH', 'A schedule version does not belong to the active medication owner.')
      }
      const classification = schedule.schedule_classification
      if (classification === 'as_needed') {
        skipped.as_needed += 1
        continue
      }
      if (classification === 'needs_confirmation') {
        skipped.needs_confirmation += 1
        continue
      }
      if (classification !== 'recognized_schedule') {
        throw error('UNSUPPORTED_SCHEDULE_CLASSIFICATION', 'A schedule version has an unsupported classification. No doses were generated.')
      }
      if (!schedule.id) throw error('INVALID_SCHEDULE_DATA', 'A recognized schedule version is missing its ID.')
      if (schedule.timezone !== timezone) {
        throw error('SCHEDULE_TIMEZONE_MISMATCH', 'The saved timezone differs from a schedule version timezone. Create a new schedule version for the saved timezone before generating doses.')
      }
      if (!Array.isArray(schedule.scheduled_times) || schedule.scheduled_times.length === 0) {
        throw error('MISSING_SCHEDULE_TIMES', 'A recognized schedule has no scheduled times. Confirm its schedule before generating doses.')
      }

      const times = schedule.scheduled_times.map((value) => parseTime(value).normalized)
      if (new Set(times).size !== times.length) {
        throw error('DUPLICATE_SCHEDULE_TIME', 'A schedule version contains duplicate scheduled times.')
      }

      const generationStartEpoch = parseDate(generationStart, 'generation start date').epoch
      const generationEndEpoch = parseDate(generationEnd, 'generation end date').epoch
      for (let epoch = generationStartEpoch; epoch <= generationEndEpoch; epoch += DAY_MS) {
        const localDate = dayString(epoch)
        if (!isDateInRange(localDate, startDate, endDate)) continue
        for (const localTime of times) {
          const occurrenceKey = `${medication.id}|${localDate}|${localTime}`
          const existingScheduleId = occurrenceKeys.get(occurrenceKey)
          if (existingScheduleId && existingScheduleId !== schedule.id) {
            throw error('OVERLAPPING_SCHEDULE_VERSIONS', 'Two recognized schedule versions define the same medication dose occurrence. Resolve the schedule version dates first.')
          }
          if (existingScheduleId) throw error('DUPLICATE_SCHEDULE_TIME', 'A medication schedule defines the same dose time more than once.')
          occurrenceKeys.set(occurrenceKey, schedule.id)

          const { scheduledAt } = resolveScheduledAt(localDate, localTime, timezone)
          rows.push({
            user_id: medication.user_id,
            medication_id: medication.id,
            schedule_version_id: schedule.id,
            scheduled_local_date: localDate,
            scheduled_local_time: localTime,
            timezone,
            scheduled_at: scheduledAt,
            status: 'scheduled',
            marked_at: null,
          })
        }
      }
    }
  }

  rows.sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at)
    || a.medication_id.localeCompare(b.medication_id))
  return { rows, skipped }
}

export function getRequestedMedicationIds(medications, startDate, endDate) {
  validateGenerationRange(startDate, endDate)
  return medications
    .filter((medication) => medication && !medication.archived_at)
    .filter((medication) => {
      const start = validateRecordDate(medication.start_date, 'medication start_date')
      const end = validateRecordDate(medication.end_date, 'medication end_date', true)
      return start <= endDate && (end == null || end >= startDate)
    })
    .map((medication) => medication.id)
}
