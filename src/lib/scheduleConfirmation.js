import { setupError, validateLocalDate } from './phase6Setup.js'

export const SCHEDULE_CLASSIFICATIONS = new Set(['recognized_schedule', 'as_needed', 'needs_confirmation'])
export const STRUCTURED_FREQUENCIES = new Set(['Once daily', 'Twice daily', 'Three times daily', 'Four times daily'])
export const SCHEDULED_TIME_COUNT_BY_FREQUENCY = Object.freeze({
  'Once daily': 1,
  'Twice daily': 2,
  'Three times daily': 3,
  'Four times daily': 4,
})

export function normalizeScheduledTimes(values, classification) {
  if (!Array.isArray(values)) throw setupError('INVALID_SCHEDULE_TIMES', 'Scheduled times must be provided as a list.')
  if (classification !== 'recognized_schedule') {
    if (values.length > 0) throw setupError('UNEXPECTED_SCHEDULE_TIMES', 'As-needed and unconfirmed schedules must not include scheduled times.')
    return []
  }
  if (values.length === 0) throw setupError('SCHEDULE_TIMES_REQUIRED', 'Add at least one explicit scheduled time for a recognized schedule.')
  const normalized = values.map((value) => {
    if (typeof value !== 'string') throw setupError('INVALID_SCHEDULE_TIMES', 'Enter each scheduled time using 24-hour clock time.')
    const match = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(value)
    if (!match || Number(match[1]) > 23 || Number(match[2]) > 59 || Number(match[3] ?? 0) > 59) {
      throw setupError('INVALID_SCHEDULE_TIMES', 'Enter each scheduled time using a valid 24-hour clock time.')
    }
    return `${match[1]}:${match[2]}:${match[3] ?? '00'}${match[4] ? `.${match[4].padEnd(3, '0')}` : ''}`
  })
  if (new Set(normalized).size !== normalized.length) throw setupError('DUPLICATE_SCHEDULE_TIMES', 'Scheduled times must be unique.')
  return normalized
}

// This is the single canonical shape used for both confirmation and persistence.
export function normalizeScheduleDefiningData(input = {}) {
  const classification = input.classification
  if (!SCHEDULE_CLASSIFICATIONS.has(classification)) {
    throw setupError('INVALID_SCHEDULE_CLASSIFICATION', 'Choose a supported schedule classification.')
  }

  if (typeof input.frequency !== 'string' || !input.frequency.trim()) {
    throw setupError('FREQUENCY_REQUIRED', 'Enter the frequency exactly as provided to you.')
  }
  const frequency = input.frequency.trim()
  if (classification === 'recognized_schedule' && !STRUCTURED_FREQUENCIES.has(frequency)) {
    throw setupError('FREQUENCY_NEEDS_CONFIRMATION', 'A free-text frequency cannot be treated as a recognized schedule. Choose needs confirmation until the schedule is clarified.')
  }
  const scheduledTimes = normalizeScheduledTimes(input.scheduledTimes, classification)
  if (classification === 'recognized_schedule' && scheduledTimes.length !== SCHEDULED_TIME_COUNT_BY_FREQUENCY[frequency]) {
    const expectedCount = SCHEDULED_TIME_COUNT_BY_FREQUENCY[frequency]
    throw setupError('SCHEDULE_TIME_COUNT_MISMATCH', `${frequency} requires exactly ${expectedCount} scheduled time${expectedCount === 1 ? '' : 's'}.`)
  }

  if (typeof input.dosageInstructions !== 'string' || !input.dosageInstructions.trim()) {
    throw setupError('INVALID_MEDICATION', 'Medication instructions are required.')
  }
  const dosageInstructions = input.dosageInstructions.trim()
  const startDate = validateLocalDate(input.startDate, 'Medication start date')
  const endDate = input.endDate == null || input.endDate === '' ? null : validateLocalDate(input.endDate, 'Medication end date')
  if (endDate && endDate < startDate) throw setupError('INVALID_MEDICATION_PERIOD', 'End date must be on or after the start date.')

  const effectiveStartDate = validateLocalDate(input.effectiveStartDate, 'Effective start date')
  const effectiveEndDate = input.effectiveEndDate == null || input.effectiveEndDate === ''
    ? null
    : validateLocalDate(input.effectiveEndDate, 'Effective end date')
  if (effectiveEndDate && effectiveEndDate < effectiveStartDate) {
    throw setupError('INVALID_EFFECTIVE_PERIOD', 'Schedule end date must be on or after its effective start date.')
  }
  if (effectiveStartDate < startDate || (endDate && effectiveStartDate > endDate)
      || (effectiveEndDate && endDate && effectiveEndDate > endDate)) {
    throw setupError('INVALID_EFFECTIVE_PERIOD', 'Schedule effective dates must fall within the medication active dates.')
  }

  return Object.freeze({
    frequency,
    scheduledTimes: Object.freeze(scheduledTimes),
    classification,
    startDate,
    endDate,
    effectiveStartDate,
    effectiveEndDate,
    dosageInstructions,
  })
}

export function getScheduleConfirmationKey(normalizedSchedule) {
  if (!normalizedSchedule || typeof normalizedSchedule !== 'object') return null
  return JSON.stringify({
    frequency: normalizedSchedule.frequency,
    scheduledTimes: normalizedSchedule.scheduledTimes,
    classification: normalizedSchedule.classification,
    startDate: normalizedSchedule.startDate,
    endDate: normalizedSchedule.endDate,
    effectiveStartDate: normalizedSchedule.effectiveStartDate,
    effectiveEndDate: normalizedSchedule.effectiveEndDate,
    dosageInstructions: normalizedSchedule.dosageInstructions,
  })
}

export function prepareConfirmedMedicationSubmission({
  values, otherFrequency, scheduleClassification, effectiveStartDate, effectiveEndDate,
  confirmedScheduleKey,
}) {
  if (!scheduleClassification) {
    return {
      ...values,
      name: values.name.trim(),
      strength: values.strength.trim(),
      dosage_instructions: values.dosage_instructions.trim(),
      frequency: values.frequency === 'Other' ? otherFrequency.trim() : values.frequency,
      dosage_form: values.dosage_form || null,
      end_date: values.end_date || null,
      scheduled_times: values.scheduled_times.filter(Boolean),
      notes: values.notes.trim() || null,
      scheduleSetup: null,
    }
  }

  if (values.frequency === 'Other' && scheduleClassification === 'recognized_schedule') {
    throw setupError('FREQUENCY_NEEDS_CONFIRMATION', 'A free-text frequency cannot be treated as a recognized schedule.')
  }

  const normalizedSchedule = normalizeScheduleDefiningData({
    frequency: values.frequency === 'Other' ? otherFrequency : values.frequency,
    scheduledTimes: values.scheduled_times,
    classification: scheduleClassification,
    startDate: values.start_date,
    endDate: values.end_date,
    effectiveStartDate: effectiveStartDate || values.start_date,
    effectiveEndDate,
    dosageInstructions: values.dosage_instructions,
  })
  const confirmationKey = getScheduleConfirmationKey(normalizedSchedule)
  if (!confirmedScheduleKey || confirmedScheduleKey !== confirmationKey) {
    throw setupError('SCHEDULE_CONFIRMATION_REQUIRED', 'Confirm the final schedule details before saving.')
  }

  return {
    ...values,
    dosage_instructions: normalizedSchedule.dosageInstructions,
    frequency: normalizedSchedule.frequency,
    start_date: normalizedSchedule.startDate,
    end_date: normalizedSchedule.endDate,
    scheduled_times: [...normalizedSchedule.scheduledTimes],
    notes: values.notes?.trim() || null,
    scheduleSetup: {
      ...normalizedSchedule,
      normalizedSchedule,
      confirmationKey,
      confirmed: true,
    },
  }
}
