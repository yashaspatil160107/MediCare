import {
  ScheduleGenerationError,
  validateGenerationRange,
} from './scheduleGeneration.js'

function fail(code, message) {
  throw new ScheduleGenerationError(code, message)
}

export async function generateDoseOccurrencesWithClient(client, { startDate, endDate } = {}) {
  validateGenerationRange(startDate, endDate)
  if (!client) fail('SUPABASE_NOT_CONFIGURED', 'Supabase is not configured for schedule generation.')

  const { data: authData, error: authError } = await client.auth.getUser()
  if (authError || !authData?.user?.id) fail('AUTHENTICATION_REQUIRED', 'Sign in to generate your medication schedule.')
  const { data, error: rpcError } = await client.rpc('generate_medication_doses', {
    p_start_date: startDate,
    p_end_date: endDate,
  })
  if (rpcError) {
    if (rpcError.code === '23502' && /timezone preference/i.test(rpcError.message ?? '')) {
      fail('TIMEZONE_NOT_CONFIGURED', 'Save a timezone in Dashboard Settings before generating doses.')
    }
    if (rpcError.code === '22023' && /saved timezone is not a supported IANA timezone/i.test(rpcError.message ?? '')) {
      fail('TIMEZONE_PREFERENCE_INVALID', 'Correct and save your timezone in Dashboard Settings before generating doses.')
    }
    if (rpcError.code === '28000') fail('AUTHENTICATION_REQUIRED', 'Sign in to generate your medication schedule.')
    const mapped = new ScheduleGenerationError('DOSE_GENERATION_FAILED', 'Dose generation failed. No partial batch was committed; review the saved schedule and try again.')
    mapped.cause = rpcError
    throw mapped
  }
  const candidates = Number(data?.candidate_count)
  const inserted = Number(data?.inserted_count)
  const skippedUnconfiguredMedicationCount = data?.skipped_unconfigured_medication_count == null
    ? 0
    : Number(data.skipped_unconfigured_medication_count)
  if (!Number.isInteger(candidates) || candidates < 0 || !Number.isInteger(inserted) || inserted < 0 || inserted > candidates
      || !Number.isInteger(skippedUnconfiguredMedicationCount) || skippedUnconfiguredMedicationCount < 0) {
    fail('INVALID_GENERATION_RESULT', 'Schedule generation returned an incomplete result. Refresh the page before retrying.')
  }
  return {
    startDate,
    endDate,
    timezone: data.timezone,
    candidates,
    inserted,
    skippedUnconfiguredMedicationCount,
    skipped: { as_needed: 0, needs_confirmation: 0 },
  }
}
