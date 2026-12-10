import assert from 'node:assert/strict'
import test from 'node:test'
import { friendlyAuthError } from './authErrors.js'
import { acquireRegistrationSubmission, preserveRegistrationError, releaseRegistrationSubmission } from './registrationFlow.js'

test('a registration submission lock allows one concurrent signup request', async () => {
  const lock = { current: false }
  let requests = 0
  let finishRequest
  const pendingRequest = new Promise((resolve) => { finishRequest = resolve })

  async function submitOnce() {
    if (!acquireRegistrationSubmission(lock)) return false
    try {
      requests += 1
      await pendingRequest
      return true
    } finally {
      releaseRegistrationSubmission(lock)
    }
  }

  const first = submitOnce()
  const duplicate = await submitOnce()
  assert.equal(duplicate, false)
  assert.equal(requests, 1)
  finishRequest()
  assert.equal(await first, true)
  assert.equal(acquireRegistrationSubmission(lock), true)
  releaseRegistrationSubmission(lock)
})

test('registration rate-limit errors get actionable copy and preserve the Supabase error', () => {
  const supabaseError = Object.assign(new Error('Too many attempts. Try again later'), { code: 'over_email_send_rate_limit' })
  const registrationError = preserveRegistrationError(supabaseError)

  assert.match(registrationError.message, /temporarily limiting authentication or email requests/i)
  assert.match(registrationError.message, /wait before trying again/i)
  assert.match(registrationError.message, /Supabase Auth rate limits and email sending settings/i)
  assert.equal(registrationError.cause, supabaseError)
  assert.equal(friendlyAuthError(supabaseError), registrationError.message)
})

test('registration errors show friendly copy while retaining their original error as cause', () => {
  const original = new Error('internal response detail')
  const wrapped = preserveRegistrationError(original)
  assert.equal(wrapped.cause, original)
  assert.doesNotMatch(wrapped.message, /internal response detail/)
})
