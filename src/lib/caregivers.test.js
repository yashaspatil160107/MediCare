import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createCaregiverInvitationWithClient,
  getCaregiverSharedDataWithClient,
  listCaregiverConnectionsWithClient,
  respondToCaregiverInvitationWithClient,
  revokeCaregiverConnectionWithClient,
} from './caregivers.js'

function mockClient({ userId = 'user-1', rpcData = {}, rpcError = null } = {}) {
  const calls = []
  return {
    calls,
    auth: { getUser: async () => ({ data: { user: userId ? { id: userId } : null }, error: null }) },
    rpc: async (name, args) => { calls.push({ name, args }); return { data: rpcData, error: rpcError } },
  }
}

test('caregiver invitation requires valid email and explicit information consent', async () => {
  const client = mockClient()
  await assert.rejects(createCaregiverInvitationWithClient(client, { email: 'bad', shareMedications: true }), /valid caregiver email/)
  await assert.rejects(createCaregiverInvitationWithClient(client, { email: 'care@example.com' }), /at least one information category/)
  assert.equal(client.calls.length, 0)
})

test('invitation sends only chosen sharing scopes through the authenticated RPC', async () => {
  const client = mockClient({ rpcData: { id: 'invite-1', status: 'pending' } })
  await createCaregiverInvitationWithClient(client, { email: ' Care@Example.com ', shareMedications: true, shareSchedules: false, shareDoseStatus: true })
  assert.deepEqual(client.calls[0], { name: 'create_caregiver_invitation', args: { p_invited_email: 'care@example.com', p_share_medications: true, p_share_schedules: false, p_share_dose_status: true } })
})

test('unauthenticated callers are rejected before caregiver RPCs', async () => {
  const client = mockClient({ userId: null })
  await assert.rejects(listCaregiverConnectionsWithClient(client), /Sign in/)
  assert.equal(client.calls.length, 0)
})

test('invitation responses and patient revocation use their secured RPC endpoints', async () => {
  const client = mockClient()
  await respondToCaregiverInvitationWithClient(client, 'id-1', 'accept')
  await respondToCaregiverInvitationWithClient(client, 'id-2', 'decline')
  await revokeCaregiverConnectionWithClient(client, 'id-3')
  assert.deepEqual(client.calls.map(({ name }) => name), ['respond_to_caregiver_invitation', 'respond_to_caregiver_invitation', 'revoke_caregiver_connection'])
})

test('caregiver shared-data reads require an accepted-connection RPC and finite date range', async () => {
  const client = mockClient({ rpcData: { medications: [], schedules: [], doses: [] } })
  await assert.rejects(getCaregiverSharedDataWithClient(client, 'rel-1', { startDate: '2026-01-01', endDate: '2027-12-31' }), /366/)
  await getCaregiverSharedDataWithClient(client, 'rel-1', { startDate: '2026-12-01', endDate: '2026-12-31' })
  assert.equal(client.calls[0].name, 'get_caregiver_shared_data')
})

test('database authorization errors are not exposed as raw database details', async () => {
  const client = mockClient({ rpcError: { code: '42501', message: 'private internal details' } })
  await assert.rejects(listCaregiverConnectionsWithClient(client), (error) => error.message.includes('Caregiver access could not') === false && error.message === 'The patient has not authorized access to this information.')
})

test('unverified invitation response errors explain that the invited email must be verified', async () => {
  const client = mockClient({ rpcError: { code: '28000', message: 'database detail not shown' } })
  await assert.rejects(respondToCaregiverInvitationWithClient(client, 'invite-1', 'accept'), /verified email address this invitation was sent to/)
})

test('verified invitation acceptance is sent only as the explicit accept decision', async () => {
  const client = mockClient({ rpcData: { id: 'invite-1', status: 'accepted' } })
  const result = await respondToCaregiverInvitationWithClient(client, 'invite-1', 'accept')
  assert.deepEqual(client.calls[0], { name: 'respond_to_caregiver_invitation', args: { p_invitation_id: 'invite-1', p_decision: 'accept' } })
  assert.equal(result.status, 'accepted')
})
