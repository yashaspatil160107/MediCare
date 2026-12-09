import { supabase } from './supabase.js'
import { assertQuerySucceeded, getAuthenticatedUserId, setupError, validateIanaTimezone } from './phase6Setup.js'

export function getBrowserTimezoneSuggestion() {
  try {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
    return timezone ? validateIanaTimezone(timezone) : null
  } catch {
    return null
  }
}

export async function readUserTimezonePreferenceWithClient(client) {
  const userId = await getAuthenticatedUserId(client)
  const { data, error } = await client
    .from('user_preferences')
    .select('user_id, timezone, created_at, updated_at')
    .eq('user_id', userId)
    .maybeSingle()
  assertQuerySucceeded(error, 'PREFERENCES_READ_FAILED', 'Your timezone preference could not be loaded. Try again.')
  return data ?? null
}

export async function saveUserTimezonePreferenceWithClient(client, { timezone, confirmed } = {}) {
  if (confirmed !== true) {
    throw setupError('TIMEZONE_CONFIRMATION_REQUIRED', 'Confirm the timezone before saving it.')
  }
  const validatedTimezone = validateIanaTimezone(timezone)
  const userId = await getAuthenticatedUserId(client)
  const { data, error } = await client
    .from('user_preferences')
    .upsert({ user_id: userId, timezone: validatedTimezone }, { onConflict: 'user_id' })
    .select('user_id, timezone, created_at, updated_at')
    .single()
  assertQuerySucceeded(error, 'PREFERENCES_SAVE_FAILED', 'Your timezone preference could not be saved. Try again.')
  return data
}

export async function readUserTimezonePreference() {
  if (!supabase) throw setupError('SUPABASE_NOT_CONFIGURED', 'Supabase is not configured.')
  return readUserTimezonePreferenceWithClient(supabase)
}

export async function saveUserTimezonePreference(values) {
  if (!supabase) throw setupError('SUPABASE_NOT_CONFIGURED', 'Supabase is not configured.')
  return saveUserTimezonePreferenceWithClient(supabase, values)
}
