import { friendlyAuthError } from './authErrors.js'

export const EMAIL_VERIFIED_NOTICE = 'Email verified successfully. Please log in.'

function callbackParams(locationLike = {}) {
  const search = new URLSearchParams(locationLike.search ?? '')
  const hash = new URLSearchParams(String(locationLike.hash ?? '').replace(/^#/, ''))
  return { search, hash }
}

export function parseEmailVerificationCallback(locationLike) {
  const { search, hash } = callbackParams(locationLike)
  const value = (key) => search.get(key) ?? hash.get(key)
  const error = value('error') || value('error_code') || value('error_description')
  if (error) return { kind: 'error' }

  const type = value('type')
  const tokenHash = value('token_hash')
  if (tokenHash && type === 'signup') return { kind: 'token_hash', tokenHash, type }

  const code = value('code')
  if (code) return { kind: 'pkce', code }

  const accessToken = value('access_token')
  const refreshToken = value('refresh_token')
  if (type === 'signup' && accessToken && refreshToken) return { kind: 'implicit', type }

  if (type === 'signup' || tokenHash || accessToken || refreshToken || value('type')) return { kind: 'malformed' }
  return null
}

export function hasEmailVerificationCallback(locationLike) {
  return parseEmailVerificationCallback(locationLike) !== null
}

export function getEmailVerificationState({
  isConfigured,
  loading,
  invalidLink,
  callbackInfo,
  callbackProcessed = false,
  otpVerificationError = null,
  authInitializationError = null,
  user,
}) {
  if (!isConfigured) return 'unconfigured'
  if (invalidLink || callbackInfo?.kind === 'error' || callbackInfo?.kind === 'malformed') return 'invalid-link'
  if (!callbackInfo) return loading ? 'checking' : 'pending'
  if (otpVerificationError) return 'invalid-link'
  if (loading) return 'checking'
  if (authInitializationError) return 'verification-failed'
  if (!callbackProcessed) return callbackInfo.kind === 'token_hash' ? 'checking' : 'verification-failed'
  if (!user) return 'verification-failed'
  if (!user.email_confirmed_at) return 'email-unconfirmed'
  return 'verified'
}

export async function prepareRegistrationVerification(data, signOut, email = '') {
  let sessionCleanupError
  if (data?.session && typeof signOut === 'function') {
    try {
      const { error } = await signOut()
      if (error) throw error
    } catch {
      sessionCleanupError = 'Your account was created, but this session could not be ended. You may still be signed in.'
    }
  }
  return {
    pathname: '/verify-email',
    replace: true,
    state: { pending: true, email, ...(sessionCleanupError ? { sessionCleanupError } : {}) },
  }
}

export async function finishEmailVerification(signOut) {
  try {
    const { error } = await signOut()
    if (error) throw error
  } catch (cause) {
    const error = new Error('Your email is verified, but MediCare could not end this session. You may still be signed in.')
    error.code = 'EMAIL_VERIFICATION_SIGNOUT_FAILED'
    error.cause = cause
    throw error
  }
  return { pathname: '/login', replace: true, state: { notice: EMAIL_VERIFIED_NOTICE } }
}

export function safeVerificationError(error) {
  return friendlyAuthError(error)
}

export function acquireResendSubmission(lock) {
  if (lock.current) return false
  lock.current = true
  return true
}

export function releaseResendSubmission(lock) {
  lock.current = false
}

export function preserveFriendlyAuthError(error) {
  const wrapped = new Error(friendlyAuthError(error))
  wrapped.name = 'AuthenticationRequestError'
  wrapped.cause = error
  return wrapped
}
