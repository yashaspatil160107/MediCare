import assert from 'node:assert/strict'
import test from 'node:test'
import { archiveMedicationWithClient, updateMedicationWithClient } from './medications.js'

function clientFor(result) {
  const calls = []
  const query = {
    from(table) { calls.push(['from', table]); return this },
    update(values) { calls.push(['update', values]); return this },
    eq(column, value) { calls.push(['eq', column, value]); return this },
    is(column, value) { calls.push(['is', column, value]); return this },
    select(columns) { calls.push(['select', columns]); return this },
    single() { calls.push(['single']); return Promise.resolve(result) },
    maybeSingle() { calls.push(['maybeSingle']); return Promise.resolve(result) },
    then(resolve, reject) { return Promise.resolve(result).then(resolve, reject) },
  }
  return {
    calls,
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }) },
    from: query.from.bind(query),
  }
}

test('non-schedule medication edits remain owner-scoped and exclude schedule fields', async () => {
  const client = clientFor({ data: { id: 'med-1' }, error: null })
  await updateMedicationWithClient(client, 'med-1', { name: 'Updated', frequency: 'Once daily', notes: 'Note' })
  assert.deepEqual(client.calls.find(([kind]) => kind === 'update'), ['update', { name: 'Updated', notes: 'Note' }])
  assert.ok(client.calls.some((call) => call[0] === 'eq' && call[1] === 'user_id' && call[2] === 'user-1'))
  assert.ok(client.calls.some((call) => call[0] === 'is' && call[1] === 'archived_at' && call[2] === null))
})

test('archiving remains an owner-scoped update of archived_at only', async () => {
  const client = clientFor({ data: { id: 'med-1' }, error: null })
  await archiveMedicationWithClient(client, 'med-1', '2026-05-01T00:00:00.000Z')
  assert.deepEqual(client.calls.find(([kind]) => kind === 'update'), ['update', { archived_at: '2026-05-01T00:00:00.000Z' }])
  assert.ok(client.calls.some((call) => call[0] === 'eq' && call[1] === 'id' && call[2] === 'med-1'))
  assert.ok(client.calls.some((call) => call[0] === 'eq' && call[1] === 'user_id' && call[2] === 'user-1'))
  assert.ok(client.calls.some((call) => call[0] === 'is' && call[1] === 'archived_at' && call[2] === null))
  assert.ok(client.calls.some((call) => call[0] === 'select' && call[1] === 'id'))
})

test('archive reports failure when no row was updated', async () => {
  const client = clientFor({ data: null, error: null })
  await assert.rejects(archiveMedicationWithClient(client, 'med-1', '2026-05-01T00:00:00.000Z'), {
    code: 'MEDICATION_ARCHIVE_NOT_CONFIRMED',
  })
})
