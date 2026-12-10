import assert from 'node:assert/strict'
import test from 'node:test'
import { calculateAdherence, calculateRecordedOutcomeRate, getAdherenceDateRange, getDoseDateInTimezone, getEffectiveDoseStatus, loadAdherenceReportWithClient } from './adherence.js'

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

const reportNow = new Date('2026-12-10T12:00:00.000Z')
const activeMedication = { id: 'm1', name: 'A', start_date: '2026-12-01', end_date: null, archived_at: null }
const scheduledDose = (id, at, status = 'scheduled', medicationId = 'm1', localDate = '2026-12-10') => ({
  id, medication_id: medicationId, scheduled_at: at, scheduled_local_date: localDate,
  scheduled_local_time: '08:00:00', status, marked_at: status === 'taken' ? at : null,
})

test("yesterday's unmarked scheduled occurrence counts as missed without changing its stored status", () => {
  const dose = scheduledDose('yesterday', '2026-12-09T08:00:00.000Z', 'scheduled', 'm1', '2026-12-09')
  const result = calculateAdherence([dose], [activeMedication], { now: reportNow, timezone: 'UTC', requireMedicationMatch: true })
  assert.equal(result.missed, 1)
  assert.equal(result.pending, 0)
  assert.equal(result.adherenceRate, 0)
  assert.equal(getEffectiveDoseStatus(dose, reportNow), 'missed')
  assert.equal(dose.status, 'scheduled')
})

test("yesterday's Taken occurrence remains Taken", () => {
  const result = calculateAdherence([
    scheduledDose('taken-yesterday', '2026-12-09T08:00:00.000Z', 'taken', 'm1', '2026-12-09'),
  ], [activeMedication], { now: reportNow, timezone: 'UTC', requireMedicationMatch: true })
  assert.equal(result.taken, 1)
  assert.equal(result.missed, 0)
  assert.equal(result.adherenceRate, 100)
})

test("today's future occurrence and tomorrow's occurrence remain pending", () => {
  const result = calculateAdherence([
    scheduledDose('later-today', '2026-12-10T13:00:00.000Z'),
    scheduledDose('tomorrow', '2026-12-11T08:00:00.000Z', 'scheduled', 'm1', '2026-12-11'),
  ], [activeMedication], { now: reportNow, timezone: 'UTC', requireMedicationMatch: true })
  assert.equal(result.pending, 2)
  assert.equal(result.missed, 0)
  assert.equal(result.adherenceRate, null)
})

test('adherence denominator includes derived overdue doses and excludes pending occurrences', () => {
  const result = calculateAdherence([
    scheduledDose('t1', '2026-12-09T08:00:00Z', 'taken', 'm1', '2026-12-09'),
    scheduledDose('t2', '2026-12-08T08:00:00Z', 'taken', 'm1', '2026-12-08'),
    scheduledDose('t3', '2026-12-07T08:00:00Z', 'taken', 'm1', '2026-12-07'),
    scheduledDose('missed-1', '2026-12-09T09:00:00Z', 'scheduled', 'm1', '2026-12-09'),
    scheduledDose('missed-2', '2026-12-09T10:00:00Z', 'missed', 'm1', '2026-12-09'),
    scheduledDose('future', '2026-12-10T13:00:00Z'),
  ], [activeMedication], { now: reportNow, timezone: 'UTC', requireMedicationMatch: true })
  assert.equal(result.taken, 3)
  assert.equal(result.missed, 2)
  assert.equal(result.pending, 1)
  assert.equal(result.adherenceRate, 60)
})

test('doses outside medication active dates and archived medications are excluded', () => {
  const result = calculateAdherence([
    scheduledDose('before-start', '2026-11-30T08:00:00Z', 'scheduled', 'm1', '2026-11-30'),
    scheduledDose('inside', '2026-12-05T08:00:00Z', 'taken', 'm1', '2026-12-05'),
    scheduledDose('after-end', '2026-12-21T08:00:00Z', 'scheduled', 'm1', '2026-12-21'),
    scheduledDose('archived-dose', '2026-12-05T08:00:00Z', 'scheduled', 'm2', '2026-12-05'),
  ], [
    { ...activeMedication, start_date: '2026-12-01', end_date: '2026-12-20' },
    { id: 'm2', name: 'Archived', start_date: '2026-12-01', end_date: null, archived_at: '2026-12-06T00:00:00Z' },
  ], { now: reportNow, timezone: 'UTC', requireMedicationMatch: true })
  assert.equal(result.total, 1)
  assert.equal(result.taken, 1)
  assert.equal(result.missed, 0)
})

test('reporting date follows the saved timezone across a calendar-day boundary', () => {
  const dose = scheduledDose('boundary', '2026-12-10T06:30:00.000Z', 'scheduled', 'm1', '2026-12-10')
  assert.equal(getDoseDateInTimezone(dose, 'Asia/Kolkata'), '2026-12-10')
  assert.equal(getDoseDateInTimezone(dose, 'America/Los_Angeles'), '2026-12-09')
  const result = calculateAdherence([dose], [activeMedication], {
    now: new Date('2026-12-10T07:00:00.000Z'), timezone: 'America/Los_Angeles', requireMedicationMatch: true,
  })
  assert.deepEqual(result.byDay.map(({ date, missed }) => ({ date, missed })), [{ date: '2026-12-09', missed: 1 }])
})

test('recalculating after a page refresh derives one missed result without writing or duplicating dose rows', async () => {
  const calls = []
  let writeCalls = 0
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: 'owner' } }, error: null }) },
    from(table) {
      const query = { table, filters: [] }; calls.push(query)
      return {
        select() { return this }, eq(key, value) { query.filters.push([key, value]); return this },
        maybeSingle: async () => ({ data: { timezone: 'UTC' }, error: null }),
        gte() { return this }, lte() { return this }, order() { return this }, in() { return this },
        insert() { writeCalls += 1; return this }, update() { writeCalls += 1; return this }, delete() { writeCalls += 1; return this },
        then(resolve) {
          const data = table === 'medication_doses'
            ? [scheduledDose('one-row', '2026-12-09T08:00:00Z', 'scheduled', 'm1', '2026-12-09')]
            : [{ id: 'm1', name: 'A', strength: '', start_date: '2026-12-01', end_date: null, archived_at: null }]
          return Promise.resolve({ data, error: null }).then(resolve)
        },
      }
    },
  }
  const first = await loadAdherenceReportWithClient(client, 'week', reportNow)
  const afterRefresh = await loadAdherenceReportWithClient(client, 'week', reportNow)
  assert.equal(first.missed, 1)
  assert.equal(afterRefresh.missed, 1)
  assert.equal(calls.length, 6)
  assert.equal(writeCalls, 0)
  assert.ok(calls.every((query) => query.filters.some(([key, value]) => key === 'user_id' && value === 'owner')))
})
