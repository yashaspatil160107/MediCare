import { friendlyAuthError } from './authErrors.js'

export function acquireRegistrationSubmission(lock) {
  if (lock.current) return false
  lock.current = true
  return true
}

export function releaseRegistrationSubmission(lock) {
  lock.current = false
}

export function preserveRegistrationError(error) {
  const friendlyError = new Error(friendlyAuthError(error))
  friendlyError.name = 'RegistrationRequestError'
  friendlyError.cause = error
  return friendlyError
}
