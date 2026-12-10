import assert from 'node:assert/strict'
import test from 'node:test'
import { applyOverviewDoseCorrection, applyOverviewDoseTaken, loadDashboardOverviewWithClient } from './dashboardOverview.js'
import { calculateAdherence } from './adherence.js'

function makeClient({ timezone = 'Asia/Kolkata', medications = [], doses = [], preferenceError = null, medicationError = null, doseError = null, userId = 'user-1' } = {}) {
  const queries = []
  const results = {
    user_preferences: { data: timezone ? { timezone } : null, error: preferenceError },
    medications: { data: medications, error: medicationError },
    medication_doses: { data: doses, error: doseError },
  }
  const client = {
    queries,
    auth: { getUser: async () => ({ data: { user: userId ? { id: userId } : null }, error: null }) },
    from(table) {
      const queryLog = { table, filters: [], orders: [] }
      queries.push(queryLog)
      const query = {
        select(columns) { queryLog.columns = columns; return query },
        eq(column, value) { queryLog.filters.push(['eq', column, value]); return query },
        gte(column, value) { queryLog.filters.push(['gte', column, value]); return query },
        lte(column, value) { queryLog.filters.push(['lte', column, value]); return query },
        order(column, options) { queryLog.orders.push([column, options]); return query },
        maybeSingle() { return Promise.resolve(results[table]) },
        then(resolve, reject) { return Promise.resolve(results[table]).then(resolve, reject) },
      }
      return query
    },
  }
  return client
}

const med = { id: 'med-1', name: 'Medicine A', strength: '10 mg', dosage_instructions: 'One tablet', archived_at: null, created_at: '2026-12-01T00:00:00Z' }
const archivedMed = { id: 'med-2', name: 'Archived medicine', strength: null, dosage_instructions: '', archived_at: '2026-12-05T00:00:00Z', created_at: '2026-11-01T00:00:00Z' }
const dose = (id, date, status, scheduledAt, markedAt = null, medicationId = 'med-1') => ({
  id, user_id: 'user-1', medication_id: medicationId, scheduled_local_date: date,
  scheduled_local_time: '08:30:00', scheduled_at: scheduledAt, status, marked_at: markedAt,
})

test('overview uses saved timezone, owner-scoped persisted data, and actual dose outcomes', async () => {
  const client = makeClient({
    medications: [med, archivedMed],
    doses: [
      dose('today-scheduled', '2026-12-10', 'scheduled', '2026-12-10T05:30:00Z'),
      dose('today-taken', '2026-12-10', 'taken', '2026-12-10T03:00:00Z', '2026-12-10T03:10:00Z'),
      dose('past-missed', '2026-12-02', 'missed', '2026-12-02T03:00:00Z', '2026-12-02T04:00:00Z'),
      dose('pending', '2026-12-03', 'scheduled', '2026-12-03T03:00:00Z'),
    ],
  })
  const overview = await loadDashboardOverviewWithClient(client, new Date('2026-12-10T04:00:00Z'))
  assert.equal(overview.today, '2026-12-10')
  assert.equal(overview.medicationCount, 1)
  assert.deepEqual(overview.medications.map(({ id }) => id), ['med-1'])
  assert.equal(overview.todayDoses.length, 2)
  assert.equal(overview.todayTaken, 1)
  assert.deepEqual(overview.upcomingDoses.map(({ id }) => id), ['today-scheduled'])
  assert.equal(overview.adherence.adherenceRate, 33)
  assert.equal(overview.adherence.taken, 1)
  assert.equal(overview.adherence.missed, 2)
  assert.equal(overview.adherence.pending, 1)
  assert.equal(overview.recentActivity.length, 2)
  const sharedCalculation = calculateAdherence([
    dose('today-scheduled', '2026-12-10', 'scheduled', '2026-12-10T05:30:00Z'),
    dose('today-taken', '2026-12-10', 'taken', '2026-12-10T03:00:00Z', '2026-12-10T03:10:00Z'),
    dose('past-missed', '2026-12-02', 'missed', '2026-12-02T03:00:00Z', '2026-12-02T04:00:00Z'),
    dose('pending', '2026-12-03', 'scheduled', '2026-12-03T03:00:00Z'),
  ], [med, archivedMed], { now: new Date('2026-12-10T04:00:00Z'), timezone: 'Asia/Kolkata', requireMedicationMatch: true })
  assert.equal(overview.adherence.adherenceRate, sharedCalculation.adherenceRate)
  assert.equal(overview.adherence.missed, sharedCalculation.missed)
  assert.ok(client.queries.every((query) => query.filters.some(([operator, field, value]) => operator === 'eq' && field === 'user_id' && value === 'user-1')))
  const doseQuery = client.queries.find(({ table }) => table === 'medication_doses')
  assert.ok(doseQuery.filters.some(([, field, value]) => field === 'scheduled_local_date' && value === '2026-11-29'))
  assert.ok(doseQuery.filters.some(([, field, value]) => field === 'scheduled_local_date' && value === '2026-12-12'))
})

test('missing timezone returns medication data but does not fetch or invent date-based dose data', async () => {
  const client = makeClient({ timezone: '', medications: [med] })
  const overview = await loadDashboardOverviewWithClient(client, new Date('2026-12-10T04:00:00Z'))
  assert.equal(overview.medicationCount, 1)
  assert.equal(overview.today, null)
  assert.equal(overview.timezone, '')
  assert.match(overview.timezoneError, /save your confirmed timezone/i)
  assert.deepEqual(overview.todayDoses, [])
  assert.equal(client.queries.some(({ table }) => table === 'medication_doses'), false)
})

test('invalid saved timezone is surfaced instead of falling back to browser timezone', async () => {
  const client = makeClient({ timezone: 'Not/A_Real_Zone', medications: [med] })
  await assert.rejects(loadDashboardOverviewWithClient(client), (error) => {
    assert.equal(error.code, 'OVERVIEW_TIMEZONE_INVALID')
    assert.match(error.message, /correct your saved timezone/i)
    return true
  })
  assert.equal(client.queries.some(({ table }) => table === 'medication_doses'), false)
})

test('failed dashboard queries return meaningful errors rather than an empty dashboard', async () => {
  const client = makeClient({ medications: [med], doseError: { code: 'network', message: 'backend detail' } })
  await assert.rejects(loadDashboardOverviewWithClient(client, new Date('2026-12-10T04:00:00Z')), (error) => {
    assert.equal(error.code, 'OVERVIEW_DOSES_READ_FAILED')
    assert.match(error.message, /could not be loaded/i)
    assert.doesNotMatch(error.message, /backend detail/)
    return true
  })
})

test('unauthenticated users cannot load overview data', async () => {
  const client = makeClient({ userId: null })
  await assert.rejects(loadDashboardOverviewWithClient(client), { code: 'AUTHENTICATION_REQUIRED' })
  assert.equal(client.queries.length, 0)
})

test('mark-taken view update preserves scheduled values and recalculates recorded outcomes only', () => {
  const scheduled = dose('today-scheduled', '2026-12-10', 'scheduled', '2026-12-10T05:30:00Z')
  scheduled.scheduled_local_time = '11:00:00'
  const model = {
    todayDoses: [scheduled],
    upcomingDoses: [scheduled],
    todayTaken: 0,
    adherence: {
      total: 2, taken: 1, missed: 0, pending: 1, adherenceRate: 100, hasDecidedHistory: true,
      byDay: [{ date: '2026-12-10', taken: 0, pending: 1, missed: 0, total: 1 }],
      byMedication: [{ id: 'med-1', taken: 1, pending: 1, missed: 0, total: 2, adherenceRate: 100 }],
    },
    recentActivity: [],
  }
  const marked = { id: scheduled.id, status: 'taken', marked_at: '2026-12-10T06:00:00Z' }
  const result = applyOverviewDoseTaken(model, scheduled.id, marked, new Date('2026-12-10T04:00:00Z'))
  assert.equal(result.todayDoses[0].scheduled_local_date, '2026-12-10')
  assert.equal(result.todayDoses[0].scheduled_local_time, '11:00:00')
  assert.equal(result.todayDoses[0].status, 'taken')
  assert.equal(result.upcomingDoses.length, 0)
  assert.equal(result.todayTaken, 1)
  assert.equal(result.adherence.pending, 0)
  assert.equal(result.adherence.taken, 2)
  assert.equal(result.adherence.adherenceRate, 100)
  assert.equal(result.adherence.byDay[0].pending, 0)
  assert.equal(result.adherence.byMedication[0].pending, 0)
  assert.equal(result.recentActivity[0].marked_at, '2026-12-10T06:00:00Z')
})

test('repeated or stale mark-taken result cannot increment Overview statistics twice', () => {
  const alreadyTaken = dose('dose-taken', '2026-12-10', 'taken', '2026-12-10T05:30:00Z', '2026-12-10T06:00:00Z')
  const model = {
    todayDoses: [alreadyTaken], upcomingDoses: [], todayTaken: 1,
    adherence: { total: 1, taken: 1, missed: 0, pending: 0, adherenceRate: 100, hasDecidedHistory: true, byDay: [], byMedication: [] },
    recentActivity: [],
  }
  assert.equal(applyOverviewDoseTaken(model, alreadyTaken.id, alreadyTaken), model)
  assert.equal(model.todayTaken, 1)
})

test('correcting a taken dose returns it to pending and recalculates Overview outcomes without changing schedule fields', () => {
  const taken = dose('taken-dose', '2026-12-10', 'taken', '2026-12-10T05:30:00Z', '2026-12-10T05:40:00Z')
  const model = {
    today: '2026-12-10',
    todayDoses: [taken],
    upcomingDoses: [],
    todayTaken: 1,
    adherence: {
      total: 1, taken: 1, missed: 0, pending: 0, adherenceRate: 100, hasDecidedHistory: true,
      byDay: [{ date: '2026-12-10', taken: 1, missed: 0, pending: 0, total: 1 }],
      byMedication: [{ id: 'med-1', taken: 1, missed: 0, pending: 0, total: 1, adherenceRate: 100 }],
    },
    recentActivity: [taken],
  }
  const corrected = { ...taken, status: 'scheduled', marked_at: null }
  const result = applyOverviewDoseCorrection(model, taken.id, corrected, new Date('2026-12-10T04:00:00Z'))
  assert.equal(result.todayDoses[0].status, 'scheduled')
  assert.equal(result.todayDoses[0].scheduled_at, taken.scheduled_at)
  assert.equal(result.todayTaken, 0)
  assert.equal(result.adherence.taken, 0)
  assert.equal(result.adherence.pending, 1)
  assert.equal(result.adherence.adherenceRate, null)
  assert.equal(result.adherence.hasDecidedHistory, false)
  assert.equal(result.adherence.byDay[0].pending, 1)
  assert.equal(result.adherence.byMedication[0].adherenceRate, null)
  assert.deepEqual(result.recentActivity, [])
})

test('stale or schedule-rewriting correction responses do not change Overview state', () => {
  const taken = dose('taken-dose', '2026-12-10', 'taken', '2026-12-10T05:30:00Z', '2026-12-10T05:40:00Z')
  const model = { today: '2026-12-10', todayDoses: [taken], upcomingDoses: [], todayTaken: 1, adherence: { taken: 1, missed: 0, pending: 0, byDay: [], byMedication: [] }, recentActivity: [] }
  assert.equal(applyOverviewDoseCorrection(model, taken.id, { ...taken, status: 'scheduled', scheduled_at: '2026-12-11T05:30:00Z' }), model)
  assert.equal(applyOverviewDoseCorrection(model, taken.id, { ...taken, status: 'taken' }), model)
})
