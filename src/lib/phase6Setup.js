export class Phase6SetupError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'Phase6SetupError'
    this.code = code
  }
}

export function setupError(code, message) {
  return new Phase6SetupError(code, message)
}

export function validateIanaTimezone(timezone) {
  if (typeof timezone !== 'string' || !timezone.trim() || (timezone !== 'UTC' && !timezone.includes('/'))) {
    throw setupError('INVALID_TIMEZONE', 'Enter a valid IANA timezone, such as America/New_York or Europe/London.')
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(0)
  } catch {
    throw setupError('INVALID_TIMEZONE', 'Enter a timezone supported by this browser.')
  }
  return timezone
}

export async function getAuthenticatedUserId(client) {
  if (!client?.auth?.getUser) throw setupError('SUPABASE_NOT_CONFIGURED', 'Supabase is not configured.')
  const { data, error } = await client.auth.getUser()
  if (error || !data?.user?.id) throw setupError('AUTHENTICATION_REQUIRED', 'Sign in to manage your medication schedule settings.')
  return data.user.id
}

export function assertQuerySucceeded(queryError, code, message) {
  if (queryError) throw setupError(code, message)
}

export function validateLocalDate(value, field) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw setupError('INVALID_EFFECTIVE_DATE', `${field} must be a valid YYYY-MM-DD date.`)
  }
  const [year, month, day] = value.split('-').map(Number)
  const parsed = new Date(0)
  parsed.setUTCHours(0, 0, 0, 0)
  parsed.setUTCFullYear(year, month - 1, day)
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) {
    throw setupError('INVALID_EFFECTIVE_DATE', `${field} must be a valid YYYY-MM-DD date.`)
  }
  return value
}

export function previousLocalDate(value) {
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(0)
  date.setUTCHours(0, 0, 0, 0)
  date.setUTCFullYear(year, month - 1, day - 1)
  return `${String(date.getUTCFullYear()).padStart(4, '0')}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
}
