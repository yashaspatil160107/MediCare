import assert from 'node:assert/strict'
import test from 'node:test'
import { signOutAfterPasswordReset } from './passwordResetFlow.js'

test('password reset continues only after sign-out succeeds', async () => {
  let calls = 0
  await signOutAfterPasswordReset(async () => { calls += 1; return { error: null } })
  assert.equal(calls, 1)
})

test('password reset returns a useful error when sign-out fails', async () => {
  await assert.rejects(
    signOutAfterPasswordReset(async () => ({ error: new Error('private auth detail') })),
    (error) => {
      assert.equal(error.code, 'PASSWORD_RESET_SIGNOUT_FAILED')
      assert.match(error.message, /password was updated.*could not end this session/i)
      assert.doesNotMatch(error.message, /private auth detail/)
      return true
    },
  )
})
