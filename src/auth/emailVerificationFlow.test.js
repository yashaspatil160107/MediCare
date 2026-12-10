import assert from 'node:assert/strict'
import test from 'node:test'
import { friendlyAuthError, isEmailNotConfirmedError } from './authErrors.js'
import {
  EMAIL_VERIFIED_NOTICE,
  acquireResendSubmission,
  finishEmailVerification,
  getEmailVerificationState,
  hasEmailVerificationCallback,
  parseEmailVerificationCallback,
  prepareRegistrationVerification,
  preserveFriendlyAuthError,
  releaseResendSubmission,
} from './emailVerificationFlow.js'

const ready = { isConfigured: true, loading: false, invalidLink: false }
const confirmedUser = { id: 'user-1', email_confirmed_at: '2026-12-10T10:00:00Z' }

test('stale confirmed AuthContext user without a callback remains on inbox instructions', () => {
  assert.equal(getEmailVerificationState({ ...ready, callbackInfo: null, user: confirmedUser }), 'pending')
})

test('callback processing must finish before a confirmed user is accepted', () => {
  const callbackInfo = { kind: 'pkce', code: 'one-time-code' }
  assert.equal(getEmailVerificationState({ ...ready, callbackInfo, callbackProcessed: false, user: confirmedUser }), 'verification-failed')
  assert.equal(getEmailVerificationState({ ...ready, callbackInfo, callbackProcessed: true, user: { id: 'u1' } }), 'email-unconfirmed')
  assert.equal(getEmailVerificationState({ ...ready, callbackInfo, callbackProcessed: true, user: confirmedUser }), 'verified')
  assert.equal(getEmailVerificationState({ ...ready, callbackInfo, callbackProcessed: true, user: null }), 'verification-failed')
})

test('callback waits for AuthContext processing and surfaces initialization failures', () => {
  const callbackInfo = { kind: 'pkce', code: 'abc' }
  assert.equal(getEmailVerificationState({ ...ready, loading: true, callbackInfo }), 'checking')
  assert.equal(getEmailVerificationState({ ...ready, callbackInfo, authInitializationError: new Error('private detail') }), 'verification-failed')
})

test('callback parser accepts supported signup callback forms and rejects incomplete ones', () => {
  assert.deepEqual(parseEmailVerificationCallback({ search: '?code=abc', hash: '' }), { kind: 'pkce', code: 'abc' })
  assert.deepEqual(parseEmailVerificationCallback({ search: '?token_hash=hash&type=signup', hash: '' }), { kind: 'token_hash', tokenHash: 'hash', type: 'signup' })
  assert.equal(parseEmailVerificationCallback({ search: '', hash: '#access_token=access&refresh_token=refresh&type=signup' }).kind, 'implicit')
  assert.equal(parseEmailVerificationCallback({ search: '?type=signup', hash: '' }).kind, 'malformed')
  assert.equal(parseEmailVerificationCallback({ search: '?error=access_denied&error_description=expired', hash: '' }).kind, 'error')
  assert.equal(hasEmailVerificationCallback({ search: '', hash: '' }), false)
})

test('a token-hash callback cannot be accepted until OTP verification succeeds', () => {
  const callbackInfo = { kind: 'token_hash', tokenHash: 'one-time-hash', type: 'signup' }
  assert.equal(getEmailVerificationState({ ...ready, callbackInfo, user: null }), 'checking')
  assert.equal(getEmailVerificationState({ ...ready, callbackInfo, otpVerificationError: new Error('expired'), user: null }), 'invalid-link')
  assert.equal(getEmailVerificationState({ ...ready, callbackInfo, callbackProcessed: true, user: confirmedUser }), 'verified')
})

test('invalid, expired, reused and malformed callback links never report success', () => {
  assert.equal(getEmailVerificationState({ ...ready, invalidLink: true, callbackInfo: { kind: 'pkce', code: 'x' }, user: confirmedUser }), 'invalid-link')
  assert.equal(getEmailVerificationState({ ...ready, callbackInfo: { kind: 'error' }, callbackProcessed: true, user: confirmedUser }), 'invalid-link')
  assert.equal(getEmailVerificationState({ ...ready, callbackInfo: { kind: 'malformed' }, callbackProcessed: true, user: confirmedUser }), 'invalid-link')
})

test('registration routes unconfirmed signup responses to instructions, not dashboard', async () => {
  let signOutCalls = 0
  const destination = await prepareRegistrationVerification({ user: { id: 'u1', email_confirmed_at: null }, session: null }, async () => { signOutCalls += 1 }, 'new@example.com')
  assert.equal(destination.pathname, '/verify-email')
  assert.equal(destination.state.pending, true)
  assert.equal(destination.state.email, 'new@example.com')
  assert.equal(signOutCalls, 0)
})

test('registration clears an unexpected signup session and does not claim verification', async () => {
  let signOutCalls = 0
  const destination = await prepareRegistrationVerification({ user: confirmedUser, session: { access_token: 'test-only' } }, async () => { signOutCalls += 1; return { error: null } })
  assert.equal(signOutCalls, 1)
  assert.equal(destination.pathname, '/verify-email')
  assert.equal(destination.state.pending, true)
})

test('registration sign-out errors are reported without exposing backend details', async () => {
  const destination = await prepareRegistrationVerification({ session: {} }, async () => ({ error: new Error('sensitive backend detail') }))
  assert.match(destination.state.sessionCleanupError, /may still be signed in/i)
  assert.doesNotMatch(destination.state.sessionCleanupError, /sensitive backend detail/)
})

test('verified callback signs out before routing to Login with a success notice', async () => {
  let calls = 0
  const destination = await finishEmailVerification(async () => { calls += 1; return { error: null } })
  assert.equal(calls, 1)
  assert.equal(destination.pathname, '/login')
  assert.equal(destination.state.notice, EMAIL_VERIFIED_NOTICE)
})

test('failed sign-out does not create a Login success destination', async () => {
  await assert.rejects(finishEmailVerification(async () => ({ error: new Error('private auth detail') })), (error) => {
    assert.equal(error.code, 'EMAIL_VERIFICATION_SIGNOUT_FAILED')
    assert.match(error.message, /may still be signed in/i)
    assert.doesNotMatch(error.message, /private auth detail/)
    assert.match(String(error.cause), /private auth detail/)
    return true
  })
})

test('unverified login errors receive the required explanation while verified login errors do not', () => {
  const error = Object.assign(new Error('Email not confirmed'), { code: 'email_not_confirmed' })
  assert.equal(isEmailNotConfirmedError(error), true)
  assert.equal(friendlyAuthError(error), 'Your email address has not been verified yet. Please check your inbox and click the confirmation link before logging in.')
  assert.equal(isEmailNotConfirmedError(new Error('Invalid login credentials')), false)
})

test('resend confirmation lock prevents duplicate requests and friendly errors retain cause', () => {
  const lock = { current: false }
  assert.equal(acquireResendSubmission(lock), true)
  assert.equal(acquireResendSubmission(lock), false)
  releaseResendSubmission(lock)
  assert.equal(acquireResendSubmission(lock), true)
  const raw = Object.assign(new Error('Too many attempts'), { code: 'over_email_send_rate_limit' })
  const friendly = preserveFriendlyAuthError(raw)
  assert.equal(friendly.cause, raw)
  assert.match(friendly.message, /temporarily limiting/i)
})
