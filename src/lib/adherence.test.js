import assert from 'node:assert/strict'
import test from 'node:test'
import { calculateAdherence, calculateRecordedOutcomeRate, getAdherenceDateRange, loadAdherenceReportWithClient } from './adherence.js'

test('adherence counts only actual dose statuses and excludes pending doses from rate', () => {
  const result = calculateAdherence([
    { medication_id: 'm1', scheduled_local_date: '2026-12-08', status: 'taken' },
    { medication_id: 'm1', scheduled_local_date: '2026-12-08', status: 'scheduled' },
    { medication_id: 'm2', scheduled_local_date: '2026-12-09', status: 'missed' },
  ], [{ id: 'm1', name: 'Alpha', strength: '10 mg' }, { id: 'm2', name: 'Beta', strength: '5 mg' }])
  assert.deepEqual({ total: result.total, taken: result.taken, pending: result.pending, missed: result.missed, adherenceRate: result.adherenceRate }, { total: 3, taken: 1, pending: 1, missed: 1, adherenceRate: 50 })
  assert.equal(result.hasDecidedHistory, true)
  assert.deepEqual(result.byDay.map(({ date, total, taken, pending, missed }) => ({ date, total, taken, pending, missed })), [
    { date: '2026-12-08', total: 2, taken: 1, pending: 1, missed: 0 },
    { date: '2026-12-09', total: 1, taken: 0, pending: 0, missed: 1 },
  ])
  assert.equal(result.byMedication[0].name, 'Alpha')
})

test('empty history has no adherence rate or fabricated outcomes', () => {
  const result = calculateAdherence([])
  assert.equal(result.total, 0)
  assert.equal(result.taken, 0)
  assert.equal(result.pending, 0)
  assert.equal(result.missed, 0)
  assert.equal(result.adherenceRate, null)
  assert.equal(result.hasDecidedHistory, false)
})

test('pending-only history is insufficient for a rate and is never treated as missed', () => {
  const result = calculateAdherence([
    { medication_id: 'm1', scheduled_local_date: '2026-12-09', status: 'scheduled' },
    { medication_id: 'm1', scheduled_local_date: '2026-12-09', status: 'scheduled' },
  ])
  assert.equal(result.total, 2)
  assert.equal(result.taken, 0)
  assert.equal(result.pending, 2)
  assert.equal(result.missed, 0)
  assert.equal(result.adherenceRate, null)
  assert.equal(result.hasDecidedHistory, false)
  assert.deepEqual(result.byDay, [{ date: '2026-12-09', total: 2, taken: 0, pending: 2, missed: 0 }])
})

test('pending outcomes do not change a rate calculated from explicit taken and missed records', () => {
  const decidedOnly = calculateAdherence([
    { medication_id: 'm1', scheduled_local_date: '2026-12-09', status: 'taken' },
    { medication_id: 'm1', scheduled_local_date: '2026-12-09', status: 'missed' },
  ])
  const withPending = calculateAdherence([
    { medication_id: 'm1', scheduled_local_date: '2026-12-09', status: 'taken' },
    { medication_id: 'm1', scheduled_local_date: '2026-12-09', status: 'missed' },
    { medication_id: 'm1', scheduled_local_date: '2026-12-09', status: 'scheduled' },
    { medication_id: 'm1', scheduled_local_date: '2026-12-09', status: 'scheduled' },
  ])
  assert.equal(withPending.adherenceRate, decidedOnly.adherenceRate)
  assert.equal(withPending.adherenceRate, 50)
  assert.equal(withPending.pending, 2)
  assert.equal(withPending.missed, 1)
})

test('per-medication rate uses taken and missed outcomes and excludes pending doses', () => {
  const result = calculateAdherence([
    { medication_id: 'm1', scheduled_local_date: '2026-12-09', status: 'taken' },
    { medication_id: 'm1', scheduled_local_date: '2026-12-09', status: 'taken' },
    { medication_id: 'm1', scheduled_local_date: '2026-12-09', status: 'missed' },
    ...Array.from({ length: 7 }, () => ({ medication_id: 'm1', scheduled_local_date: '2026-12-09', status: 'scheduled' })),
  ])

  assert.equal(result.byMedication[0].total, 10)
  assert.equal(result.byMedication[0].pending, 7)
  assert.equal(result.byMedication[0].adherenceRate, 67)
})

test('recorded-outcome rate is unavailable when no taken or missed outcomes exist', () => {
  assert.equal(calculateRecordedOutcomeRate(0, 0), null)
  const result = calculateAdherence([
    { medication_id: 'm1', scheduled_local_date: '2026-12-09', status: 'scheduled' },
  ])
  assert.equal(result.byMedication[0].adherenceRate, null)
})

test('weekly and monthly periods use the saved timezone local date', () => {
  const now = new Date('2026-12-09T02:00:00.000Z')
  assert.deepEqual(getAdherenceDateRange('week', 'Asia/Calcutta', now), { startDate: '2026-12-03', endDate: '2026-12-09' })
  assert.deepEqual(getAdherenceDateRange('month', 'Asia/Calcutta', now), { startDate: '2026-12-01', endDate: '2026-12-09' })
})

test('adherence reads scope doses and medications to the authenticated user', async () => {
  const calls = []
  const resultSet = (data) => ({ data, error: null })
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: 'owner' } }, error: null }) },
    from(table) {
      const call = { table, filters: [] }; calls.push(call)
      const chain = {
        select(value) { call.select = value; return chain },
        eq(key, value) { call.filters.push([key, value]); return chain },
        maybeSingle: async () => resultSet({ timezone: 'UTC' }),
        gte(key, value) { call.filters.push([key, value]); return chain },
        lte(key, value) { call.filters.push([key, value]); return chain },
        order() { return chain },
        in(key, value) { call.filters.push([key, value]); return chain },
        then(resolve) { return Promise.resolve(resultSet(table === 'medication_doses' ? [{ id: 'd', medication_id: 'm', scheduled_local_date: '2026-12-09', status: 'taken' }] : [{ id: 'm', name: 'A', strength: '1 mg' }])).then(resolve) },
      }
      return chain
    },
  }
  const report = await loadAdherenceReportWithClient(client, 'week', new Date('2026-12-09T12:00:00Z'))
  assert.equal(report.taken, 1)
  assert.ok(calls.every(({ filters }) => filters.some(([key, value]) => key === 'user_id' && value === 'owner')))
})
