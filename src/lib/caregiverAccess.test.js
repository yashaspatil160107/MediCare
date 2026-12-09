import assert from 'node:assert/strict'
import test from 'node:test'
import {
  caregiverViewReducer,
  findAcceptedCaregiverConnection,
  initialCaregiverViewState,
  loadAuthorizedCaregiverView,
} from './caregiverAccess.js'

const connection = { id: 'connection-1', status: 'accepted', share_medications: true, share_schedules: false, share_dose_status: false }

test('changing the selected connection clears previously fetched data while loading', () => {
  const loaded = { connection, data: { patient_name: 'Patient', medications: [{ name: 'Example' }] }, loading: false }
  const next = caregiverViewReducer(loaded, { type: 'load-start', connection: { ...connection, id: 'connection-2' } })
  assert.equal(next.connection.id, 'connection-2')
  assert.equal(next.data, null)
  assert.equal(next.loading, true)
})

test('clearing or failing a caregiver view removes the connection and all shared data', () => {
  const loaded = { connection, data: { patient_name: 'Patient' }, loading: false }
  assert.deepEqual(caregiverViewReducer(loaded, { type: 'clear' }), initialCaregiverViewState)
  assert.deepEqual(caregiverViewReducer(loaded, { type: 'load-error' }), initialCaregiverViewState)
})

test('connection list refresh can invalidate a previously displayed caregiver view', () => {
  const loaded = { connection, data: { patient_name: 'Patient' }, loading: false }
  const refreshed = caregiverViewReducer(loaded, { type: 'clear' })
  assert.equal(refreshed.data, null)
  assert.equal(refreshed.connection, null)
})

test('only a freshly listed accepted connection with at least one sharing permission is eligible', () => {
  const connections = { caregiverInvitations: [
    { ...connection, status: 'revoked' },
    { ...connection, id: 'no-scopes', share_medications: false },
    { ...connection, id: 'valid' },
  ] }
  assert.equal(findAcceptedCaregiverConnection(connections, connection.id), null)
  assert.equal(findAcceptedCaregiverConnection(connections, 'no-scopes'), null)
  assert.deepEqual(findAcceptedCaregiverConnection(connections, 'valid'), { ...connection, id: 'valid' })
})

test('shared data is fetched only after the latest connection and scopes are revalidated', async () => {
  const calls = []
  const current = { ...connection, share_medications: false, share_schedules: true }
  const result = await loadAuthorizedCaregiverView({
    connectionId: connection.id,
    range: { startDate: '2026-12-01', endDate: '2026-12-09' },
    loadConnections: async () => { calls.push('connections'); return { patientConnections: [], caregiverInvitations: [current] } },
    loadSharedData: async (id, range) => { calls.push({ id, range }); return { schedules: [] } },
  })

  assert.deepEqual(calls.map((call) => call === 'connections' ? call : call.id), ['connections', connection.id])
  assert.equal(result.connection.share_medications, false)
  assert.equal(result.connection.share_schedules, true)
  assert.deepEqual(result.data, { schedules: [] })
})

test('a revoked or permissionless connection never triggers a shared-data request', async () => {
  let fetchCount = 0
  await assert.rejects(loadAuthorizedCaregiverView({
    connectionId: connection.id,
    range: { startDate: '2026-12-01', endDate: '2026-12-09' },
    loadConnections: async () => ({ patientConnections: [], caregiverInvitations: [{ ...connection, status: 'revoked' }] }),
    loadSharedData: async () => { fetchCount += 1 },
  }), /no longer available/)
  assert.equal(fetchCount, 0)
})
