import assert from 'node:assert/strict'
import test from 'node:test'
import {
  archiveMedicationWithClient,
  listArchivedMedicationsWithClient,
  permanentlyDeleteArchivedMedicationWithClient,
  restoreMedicationWithClient,
  updateMedicationWithClient,
} from './medications.js'

function clientFor(result) {
  const calls = []
  let currentTable = ''
  const query = {
    from(table) { currentTable = table; calls.push(['from', table]); return this },
    update(values) { calls.push(['update', values]); return this },
    eq(column, value) { calls.push(['eq', column, value]); return this },
    is(column, value) { calls.push(['is', column, value]); return this },
    not(column, operator, value) { calls.push(['not', column, operator, value]); return this },
    in(column, value) { calls.push(['in', column, value]); return this },
    order(column, options) { calls.push(['order', column, options]); return this },
    select(columns, options) { calls.push(['select', columns, options]); return this },
    single() { calls.push(['single']); return Promise.resolve(result) },
    maybeSingle() { calls.push(['maybeSingle']); return Promise.resolve(result) },
    then(resolve, reject) {
      const response = currentTable === 'medication_doses'
        ? { count: result.doseCount ?? result.doseRows?.length ?? 0, data: result.doseRows ?? [], error: result.doseError ?? null }
        : result
      return Promise.resolve(response).then(resolve, reject)
    },
  }
  return {
    calls,
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }) },
    rpc: async (name, args) => { calls.push(['rpc', name, args]); return result.rpcResult ?? result },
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

test('archived medication list is user-scoped and includes only archived rows', async () => {
  const medication = { id: 'med-archived', archived_at: '2026-12-01T00:00:00Z' }
  const client = clientFor({ data: [medication], error: null })
  assert.deepEqual(await listArchivedMedicationsWithClient(client), [{ ...medication, dose_history_count: 0 }])
  assert.ok(client.calls.some((call) => call[0] === 'eq' && call[1] === 'user_id' && call[2] === 'user-1'))
  assert.ok(client.calls.some((call) => call[0] === 'not' && call[1] === 'archived_at' && call[2] === 'is' && call[3] === null))
  assert.ok(client.calls.some((call) => call[0] === 'from' && call[1] === 'medication_doses'))
})

test('archived dose-history counts are owner-scoped and identify records that cannot be deleted', async () => {
  const medication = { id: 'med-archived', archived_at: '2026-12-01T00:00:00Z' }
  const client = clientFor({ data: [medication], error: null, doseCount: 2 })
  const [archived] = await listArchivedMedicationsWithClient(client)
  assert.equal(archived.dose_history_count, 2)
  const doseFilters = client.calls.filter((call) => call[0] === 'eq' && call[1] === 'user_id')
  assert.ok(doseFilters.length >= 2)
  assert.ok(client.calls.some((call) => call[0] === 'eq' && call[1] === 'medication_id' && call[2] === 'med-archived'))
  assert.ok(client.calls.some((call) => call[0] === 'select' && call[1] === 'id' && call[2]?.count === 'exact'))
})

test("restore changes only the selected authenticated user's archived row", async () => {
  const client = clientFor({ data: { id: 'med-archived', archived_at: null }, error: null })
  await restoreMedicationWithClient(client, 'med-archived')
  assert.deepEqual(client.calls.find(([kind]) => kind === 'update'), ['update', { archived_at: null }])
  assert.ok(client.calls.some((call) => call[0] === 'eq' && call[1] === 'id' && call[2] === 'med-archived'))
  assert.ok(client.calls.some((call) => call[0] === 'eq' && call[1] === 'user_id' && call[2] === 'user-1'))
  assert.ok(client.calls.some((call) => call[0] === 'not' && call[1] === 'archived_at'))
  assert.equal(client.calls.some((call) => call[0] === 'from' && call[1] === 'medication_doses'), false)
})

test('restore does not claim success when no archived row was affected', async () => {
  const client = clientFor({ data: null, error: null })
  await assert.rejects(restoreMedicationWithClient(client, 'med-archived'), { code: 'MEDICATION_RESTORE_NOT_CONFIRMED' })
})

test('permanent deletion uses the owner-checked RPC and verifies its response', async () => {
  const client = clientFor({ rpcResult: { data: { id: 'med-archived', user_id: 'user-1', deleted: true }, error: null } })
  await permanentlyDeleteArchivedMedicationWithClient(client, 'med-archived')
  assert.deepEqual(client.calls.find(([kind]) => kind === 'rpc'), ['rpc', 'permanently_delete_archived_medication', { p_medication_id: 'med-archived' }])
})

test('permanent deletion remains blocked when the database reports dose history', async () => {
  const client = clientFor({ rpcResult: { data: null, error: { code: '23503', message: 'Medication has dose history' } } })
  await assert.rejects(permanentlyDeleteArchivedMedicationWithClient(client, 'med-archived'), {
    code: 'MEDICATION_HAS_DOSE_HISTORY',
    message: /dose history.*cannot be permanently deleted/i,
  })
})

test('permanent deletion does not report success for a foreign or malformed RPC result', async () => {
  const client = clientFor({ rpcResult: { data: { id: 'med-archived', user_id: 'user-2', deleted: true }, error: null } })
  await assert.rejects(permanentlyDeleteArchivedMedicationWithClient(client, 'med-archived'), { code: 'MEDICATION_DELETE_NOT_CONFIRMED' })
})
