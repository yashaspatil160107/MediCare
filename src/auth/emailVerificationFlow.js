export const EMAIL_VERIFIED_NOTICE = 'Email verified successfully. Please log in.'

export function hasEmailVerificationCallback(location = globalThis.location) {
  if (!location) return false
  const search = new URLSearchParams(location.search ?? '')
  const hash = new URLSearchParams((location.hash ?? '').replace(/^#/, ''))
  const callbackType = search.get('type') ?? hash.get('type')

  return callbackType === 'signup'
    || Boolean(search.get('code'))
    || Boolean(hash.get('code'))
}

export function getEmailVerificationState({
  isConfigured,
  loading,
  invalidLink,
  callbackDetected,
  user,
}) {
  if (!isConfigured) return 'not-configured'
  if (invalidLink) return 'invalid-link'
  if (loading) return 'checking'

  if (callbackDetected) {
    if (!user) return 'verification-failed'
    if (!user.email_confirmed_at) return 'email-unconfirmed'
    return 'verified'
  }

  return user?.email_confirmed_at ? 'already-confirmed' : 'pending'
}

export async function prepareRegistrationVerification(data, signOut) {
  let sessionCleanupError = ''

  // Supabase normally returns no session while email confirmation is enabled.
  // If project settings return one anyway, clear it before leaving registration.
  if (data?.session && typeof signOut === 'function') {
    try {
      const result = await signOut()
      if (result?.error) throw result.error
    } catch {
      sessionCleanupError = 'Your account was created, but MediCare could not end the new session. You may still be signed in; retry sign out before continuing.'
    }
  }

  return {
    pathname: '/verify-email',
    state: {
      pending: true,
      ...(sessionCleanupError ? { sessionCleanupError } : {}),
    },
  }
}

export async function finishEmailVerification(signOut) {
  try {
    const result = await signOut()
    if (result?.error) throw result.error
  } catch (cause) {
    const error = new Error('Your email is verified, but MediCare could not end the verification session. You may still be signed in. Try again before continuing.')
    error.name = 'EmailVerificationSignOutError'
    error.code = 'EMAIL_VERIFICATION_SIGNOUT_FAILED'
    error.cause = cause
    throw error
  }

  return {
    pathname: '/login',
    replace: true,
    state: { notice: EMAIL_VERIFIED_NOTICE },
  }
}
