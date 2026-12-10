import assert from 'node:assert/strict'
import test from 'node:test'
import {
  getDefaultScheduleDateRange,
  isDoseEligibleToMarkTaken,
  correctMedicationDoseTakenWithClient,
  listMedicationDosesWithClient,
  markMedicationDoseTakenWithClient,
} from './doseTracking.js'

function createClient({ doses = [], medications = [], rpcResults = [] } = {}) {
  const log = []
  const rpcCalls = []
  const results = {
    medication_doses: { data: doses, error: null },
    medications: { data: medications, error: null },
  }
  return {
    log,
    rpcCalls,
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }) },
    async rpc(name, args) {
      rpcCalls.push({ name, args })
      return rpcResults.shift() ?? { data: null, error: null }
    },
    from(table) {
      const queryLog = { table, filters: [], orders: [], updates: [] }
      log.push(queryLog)
      const query = {
        select(columns) { queryLog.columns = columns; return query },
        eq(column, value) { queryLog.filters.push(['eq', column, value]); return query },
        gte(column, value) { queryLog.filters.push(['gte', column, value]); return query },
        lte(column, value) { queryLog.filters.push(['lte', column, value]); return query },
        in(column, value) { queryLog.filters.push(['in', column, value]); return query },
        order(column, options) { queryLog.orders.push([column, options]); return query },
        then(resolve, reject) { return Promise.resolve(results[table]).then(resolve, reject) },
      }
      return query
    },
  }
}

const dose = {
  id: 'dose-1', user_id: 'user-1', medication_id: 'med-1', schedule_version_id: 'version-1',
  scheduled_local_date: '2026-12-09', scheduled_local_time: '08:30:00', timezone: 'Asia/Kolkata',
  scheduled_at: '2026-12-09T03:00:00.000Z', status: 'scheduled', marked_at: null,
}

test('default schedule range is today through the next seven inclusive days in the supplied timezone', () => {
  const range = getDefaultScheduleDateRange('America/Los_Angeles', new Date('2026-12-09T02:00:00.000Z'))
  assert.deepEqual(range, { startDate: '2026-12-08', endDate: '2026-12-15' })
})

test('dose listing validates its finite date range and scopes dose and medication reads to the authenticated user', async () => {
  const client = createClient({ doses: [dose], medications: [{ id: 'med-1', name: 'Medication', strength: '10 mg' }] })
  const rows = await listMedicationDosesWithClient(client, { startDate: '2026-12-09', endDate: '2026-12-16' })
  assert.equal(rows[0].medication.name, 'Medication')
  assert.deepEqual(client.log[0].filters, [
    ['eq', 'user_id', 'user-1'],
    ['gte', 'scheduled_local_date', '2026-12-09'],
    ['lte', 'scheduled_local_date', '2026-12-16'],
  ])
  assert.deepEqual(client.log[1].filters, [['eq', 'user_id', 'user-1'], ['in', 'id', ['med-1']]])
  await assert.rejects(listMedicationDosesWithClient(client, { startDate: '2026-12-20', endDate: '2026-12-19' }), { code: 'INVALID_DATE_RANGE' })
})

test('dose listing sorts dates and times and preserves returned status/history values', async () => {
  const takenDose = { ...dose, id: 'dose-taken', status: 'taken', marked_at: '2026-12-09T04:00:00.000Z' }
  const client = createClient({ doses: [takenDose], medications: [{ id: 'med-1', name: 'Medication', strength: null }] })
  const rows = await listMedicationDosesWithClient(client, { startDate: '2026-12-09', endDate: '2026-12-16' })
  assert.equal(rows[0].status, 'taken')
  assert.equal(rows[0].marked_at, takenDose.marked_at)
  assert.deepEqual(client.log[0].orders.map(([column]) => column), ['scheduled_local_date', 'scheduled_local_time'])
})

test('marking taken updates only the selected scheduled dose for the authenticated owner', async () => {
  const updated = { ...dose, status: 'taken', marked_at: '2026-12-09T04:00:00.000Z' }
  const client = createClient({ rpcResults: [{ data: updated, error: null }] })
  const result = await markMedicationDoseTakenWithClient(client, 'dose-1')
  assert.equal(result.status, 'taken')
  assert.deepEqual(client.rpcCalls, [{ name: 'mark_medication_dose_taken', args: { p_dose_id: 'dose-1' } }])
})

test('dose eligibility uses its stored timezone and actual scheduled instant at timezone boundaries', () => {
  const kolkataDose = { ...dose, scheduled_at: '2026-12-09T03:00:00.000Z', timezone: 'Asia/Kolkata' }
  assert.equal(isDoseEligibleToMarkTaken(kolkataDose, new Date('2026-12-09T02:59:59.999Z')), false)
  assert.equal(isDoseEligibleToMarkTaken(kolkataDose, new Date('2026-12-09T03:00:00.000Z')), true)
  assert.equal(isDoseEligibleToMarkTaken({ ...kolkataDose, timezone: 'Not/A_Zone' }, new Date('2026-12-09T04:00:00Z')), false)
})

test('future dose stays blocked in UI logic and a direct service attempt relies on database rejection', async () => {
  const futureDose = { ...dose, scheduled_at: '2026-12-10T03:00:00.000Z' }
  assert.equal(isDoseEligibleToMarkTaken(futureDose, new Date('2026-12-09T03:00:00Z')), false)
  const client = createClient({ rpcResults: [{ data: null, error: { code: '22023', message: 'This dose is not yet due; wait until its scheduled time.' } }] })
  await assert.rejects(markMedicationDoseTakenWithClient(client, futureDose.id), {
    code: 'DOSE_NOT_DUE',
    message: /not due yet/i,
  })
  assert.deepEqual(client.rpcCalls, [{ name: 'mark_medication_dose_taken', args: { p_dose_id: futureDose.id } }])
})

test('taken-dose correction uses its owner-checked RPC and returns it to scheduled', async () => {
  const corrected = { ...dose, status: 'scheduled', marked_at: null }
  const client = createClient({ rpcResults: [{ data: corrected, error: null }] })
  assert.equal((await correctMedicationDoseTakenWithClient(client, 'dose-1')).status, 'scheduled')
  assert.deepEqual(client.rpcCalls, [{ name: 'correct_medication_dose_taken', args: { p_dose_id: 'dose-1' } }])
})

test('repeated or unauthorized taken-dose corrections fail safely', async () => {
  const client = createClient({ rpcResults: [{ data: null, error: { code: 'P0002' } }] })
  await assert.rejects(correctMedicationDoseTakenWithClient(client, 'dose-1'), { code: 'DOSE_NOT_CORRECTABLE' })
  assert.equal(client.rpcCalls.length, 1)
})

test('already-taken, missing, or unauthorized dose updates do not report success', async () => {
  const client = createClient({ rpcResults: [{ data: { ...dose, status: 'taken', marked_at: '2026-12-09T03:10:00Z' }, error: null }, { data: null, error: { code: 'P0002' } }] })
  assert.equal((await markMedicationDoseTakenWithClient(client, 'dose-1')).status, 'taken')
  await assert.rejects(markMedicationDoseTakenWithClient(client, 'dose-1'), { code: 'DOSE_NOT_SCHEDULED' })
  assert.equal(client.rpcCalls.length, 2)
})

test('unauthenticated dose updates are rejected before any database write', async () => {
  let fromCalls = 0
  const client = {
    auth: { getUser: async () => ({ data: { user: null }, error: { code: 'AUTH' } }) },
    async rpc() { fromCalls += 1; throw new Error('RPC should not be reached') },
  }
  await assert.rejects(markMedicationDoseTakenWithClient(client, 'dose-1'), { code: 'AUTHENTICATION_REQUIRED' })
  assert.equal(fromCalls, 0)
})

test('dose RPC errors are surfaced without exposing database details', async () => {
  const client = createClient({ rpcResults: [{ data: null, error: { code: '42501', message: 'private database detail' } }] })
  await assert.rejects(markMedicationDoseTakenWithClient(client, 'dose-1'), (error) => {
    assert.equal(error.code, 'DOSE_UPDATE_FAILED')
    assert.doesNotMatch(error.message, /private database detail/)
    return true
  })
  assert.deepEqual(client.rpcCalls, [{ name: 'mark_medication_dose_taken', args: { p_dose_id: 'dose-1' } }])
})
