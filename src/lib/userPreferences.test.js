import assert from 'node:assert/strict'
import test from 'node:test'
import {
  getBrowserTimezoneSuggestion,
  readUserTimezonePreferenceWithClient,
  saveUserTimezonePreferenceWithClient,
} from './userPreferences.js'

function preferenceClient({ user = { id: 'user-1' }, preference = null, writeError = null } = {}) {
  const calls = []
  return {
    calls,
    auth: { getUser: async () => ({ data: { user }, error: null }) },
    from(table) {
      const call = { table, filters: [] }
      calls.push(call)
      const query = {
        select(columns) { call.columns = columns; return query },
        eq(column, value) { call.filters.push(['eq', column, value]); return query },
        maybeSingle: async () => ({ data: preference, error: null }),
        upsert(values, options) { call.values = values; call.options = options; return query },
        single: async () => ({ data: { ...call.values, created_at: 'now', updated_at: 'now' }, error: writeError }),
      }
      return query
    },
  }
}

test('browser timezone suggestion returns a valid suggestion without persisting it', () => {
  const suggestion = getBrowserTimezoneSuggestion()
  assert.equal(typeof suggestion, 'string')
  assert.doesNotThrow(() => new Intl.DateTimeFormat('en-US', { timeZone: suggestion }))
})

test('reading preferences is scoped to the authenticated user and missing rows are safe', async () => {
  const client = preferenceClient()
  assert.equal(await readUserTimezonePreferenceWithClient(client), null)
  assert.deepEqual(client.calls[0].filters, [['eq', 'user_id', 'user-1']])
})

test('saving requires explicit confirmation and upserts only the authenticated user timezone', async () => {
  const client = preferenceClient()
  await assert.rejects(saveUserTimezonePreferenceWithClient(client, { timezone: 'UTC', confirmed: false }), { code: 'TIMEZONE_CONFIRMATION_REQUIRED' })
  assert.equal(client.calls.length, 0)

  const saved = await saveUserTimezonePreferenceWithClient(client, { timezone: 'Asia/Kolkata', confirmed: true })
  assert.equal(saved.timezone, 'Asia/Kolkata')
  assert.deepEqual(client.calls[0].values, { user_id: 'user-1', timezone: 'Asia/Kolkata' })
  assert.deepEqual(client.calls[0].options, { onConflict: 'user_id' })
})

test('rejects invalid IANA timezone values before persistence', async () => {
  const client = preferenceClient()
  await assert.rejects(saveUserTimezonePreferenceWithClient(client, { timezone: 'EST', confirmed: true }), { code: 'INVALID_TIMEZONE' })
  assert.equal(client.calls.length, 0)
})

test('requires an authenticated user and reports database write errors clearly', async () => {
  const unauthenticated = preferenceClient({ user: null })
  await assert.rejects(readUserTimezonePreferenceWithClient(unauthenticated), { code: 'AUTHENTICATION_REQUIRED' })
  assert.equal(unauthenticated.calls.length, 0)

  const failing = preferenceClient({ writeError: { code: '42501' } })
  await assert.rejects(saveUserTimezonePreferenceWithClient(failing, { timezone: 'UTC', confirmed: true }), { code: 'PREFERENCES_SAVE_FAILED' })
})
