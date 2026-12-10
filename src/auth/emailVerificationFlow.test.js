import assert from 'node:assert/strict'
import test from 'node:test'
import {
  EMAIL_VERIFIED_NOTICE,
  finishEmailVerification,
  getEmailVerificationState,
  hasEmailVerificationCallback,
  prepareRegistrationVerification,
} from './emailVerificationFlow.js'

const configuredAndReady = {
  isConfigured: true,
  loading: false,
  invalidLink: false,
}

test('verification waits for auth loading and invalid links are surfaced first', () => {
  assert.equal(getEmailVerificationState({ ...configuredAndReady, loading: true, callbackDetected: true }), 'checking')
  assert.equal(getEmailVerificationState({ ...configuredAndReady, loading: true, invalidLink: true, callbackDetected: true }), 'invalid-link')
})

test('a callback requires a confirmed user, not merely an existing session', () => {
  assert.equal(getEmailVerificationState({ ...configuredAndReady, callbackDetected: true, user: { id: 'u1' } }), 'email-unconfirmed')
  assert.equal(getEmailVerificationState({ ...configuredAndReady, callbackDetected: true, user: null }), 'verification-failed')
  assert.equal(getEmailVerificationState({ ...configuredAndReady, callbackDetected: true, user: { id: 'u1', email_confirmed_at: '2026-12-10T10:00:00Z' } }), 'verified')
})

test('callback detection accepts signup callback parameters, including PKCE code', () => {
  assert.equal(hasEmailVerificationCallback({ search: '?type=signup', hash: '' }), true)
  assert.equal(hasEmailVerificationCallback({ search: '?code=one-time-code', hash: '' }), true)
  assert.equal(hasEmailVerificationCallback({ search: '', hash: '#access_token=token&type=signup' }), true)
  assert.equal(hasEmailVerificationCallback({ search: '', hash: '' }), false)
})

test('registration always routes to inbox instructions and clears an unexpected signup session', async () => {
  let signOutCalls = 0
  const destination = await prepareRegistrationVerification({ session: { access_token: 'test-only' } }, async () => {
    signOutCalls += 1
    return { error: null }
  })

  assert.equal(signOutCalls, 1)
  assert.equal(destination.pathname, '/verify-email')
  assert.equal(destination.state.pending, true)
  assert.equal(destination.state.sessionCleanupError, undefined)
})

test('registration still routes to verification when clearing a returned session fails and reports it', async () => {
  const destination = await prepareRegistrationVerification({ session: {} }, async () => ({ error: new Error('sensitive backend detail') }))
  assert.equal(destination.pathname, '/verify-email')
  assert.match(destination.state.sessionCleanupError, /may still be signed in/i)
  assert.doesNotMatch(destination.state.sessionCleanupError, /sensitive backend detail/)
})

test('registration without a session still routes to verification without signing out', async () => {
  let signOutCalls = 0
  const destination = await prepareRegistrationVerification({ session: null }, async () => { signOutCalls += 1 })
  assert.equal(destination.pathname, '/verify-email')
  assert.equal(signOutCalls, 0)
})

test('successful email verification signs out before returning Login navigation state', async () => {
  let signOutCalls = 0
  const destination = await finishEmailVerification(async () => { signOutCalls += 1; return { error: null } })
  assert.equal(signOutCalls, 1)
  assert.equal(destination.pathname, '/login')
  assert.equal(destination.replace, true)
  assert.equal(destination.state.notice, EMAIL_VERIFIED_NOTICE)
})

test('sign-out failure rejects verification completion with a safe message', async () => {
  await assert.rejects(
    finishEmailVerification(async () => ({ error: new Error('sensitive auth detail') })),
    (error) => {
      assert.equal(error.code, 'EMAIL_VERIFICATION_SIGNOUT_FAILED')
      assert.match(error.message, /may still be signed in/i)
      assert.doesNotMatch(error.message, /sensitive auth detail/)
      return true
    },
  )
})
