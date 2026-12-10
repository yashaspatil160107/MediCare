import { Activity, CalendarDays, CalendarPlus, ChartNoAxesCombined, Check, CheckCircle2, Clock3, History, Pill, RotateCw, Settings, TriangleAlert } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext.jsx'
import { getEffectiveDoseStatus } from '../lib/adherence.js'
import { applyOverviewDoseTaken, loadDashboardOverview } from '../lib/dashboardOverview.js'
import { notifyDashboardDataChanged, subscribeToDashboardDataChanges } from '../lib/dashboardData.js'
import { isDoseEligibleToMarkTaken, markMedicationDoseTaken } from '../lib/doseTracking.js'

function formatDate(value, options = { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) {
  if (!value) return 'Set your timezone to view local dates'
  return new Intl.DateTimeFormat(undefined, { ...options, timeZone: 'UTC' }).format(new Date(value + 'T12:00:00Z'))
}

function formatTime(value) {
  const match = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?$/.exec(value || '')
  if (!match) return value || 'Time unavailable'
  const date = new Date(Date.UTC(2000, 0, 1, Number(match[1]), Number(match[2]), Number(match[3] || 0)))
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(date)
}

function DoseRow({ dose, onMarkTaken, busy }) {
  const canMarkTaken = isDoseEligibleToMarkTaken(dose)
  const effectiveStatus = getEffectiveDoseStatus(dose)
  const status = dose.status === 'taken' ? 'Taken' : dose.status === 'missed' ? 'Missed · recorded' : effectiveStatus === 'missed' ? 'Missed · derived' : 'Not yet due'
  const iconClass = 'overview-dose-icon' + (effectiveStatus === 'taken' ? ' is-taken' : effectiveStatus === 'missed' ? ' is-missed' : '')
  return (
    <li className="overview-dose-row">
      <span className={iconClass} aria-hidden="true">{effectiveStatus === 'taken' ? <Check size={17} /> : effectiveStatus === 'missed' ? <TriangleAlert size={17} /> : <Clock3 size={17} />}</span>
      <div className="overview-dose-main">
        <strong>{dose.medication?.name || 'Medication details unavailable'}</strong>
        <span>{[dose.medication?.strength, dose.medication?.dosage_instructions].filter(Boolean).join(' · ') || 'Dose instructions not provided'}</span>
      </div>
      <span className="overview-dose-time">{formatTime(dose.scheduled_local_time)}</span>
      <span className={'overview-dose-status is-' + dose.status}>{status}</span>
      {dose.status === 'scheduled' && <>
        {!canMarkTaken && <span className="dose-not-due-note" role="note">Available at {formatTime(dose.scheduled_local_time)} ({dose.timezone}).</span>}
        <button className="schedule-taken-button" type="button" onClick={() => onMarkTaken(dose)} disabled={busy || !canMarkTaken}>{busy ? 'Saving…' : canMarkTaken ? <><Check size={14} /> Mark as Taken</> : 'Available at scheduled time'}</button>
      </>}
    </li>
  )
}

export default function DashboardOverview() {
  const { user } = useAuth()
  const [overview, setOverview] = useState(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busyDoseId, setBusyDoseId] = useState('')
  const doseActionLock = useRef(new Set())
  const requestInFlight = useRef(false)
  const refreshQueued = useRef(false)
  const mounted = useRef(false)
  const userIdRef = useRef(user?.id)
  const previousUserIdRef = useRef(user?.id)
  userIdRef.current = user?.id
  const displayName = user?.user_metadata?.full_name?.trim() || user?.email?.split('@')[0] || 'there'

  const refresh = useCallback(async ({ initial = false, afterMutation = false } = {}) => {
    if (requestInFlight.current) {
      if (afterMutation) refreshQueued.current = true
      return
    }
    requestInFlight.current = true
    const requestUserId = userIdRef.current
    if (initial) setLoading(true)
    else setRefreshing(true)
    setError('')
    try {
      const nextOverview = await loadDashboardOverview()
      if (mounted.current && requestUserId === userIdRef.current && nextOverview.userId === requestUserId) setOverview(nextOverview)
    } catch (loadError) {
      if (mounted.current && requestUserId === userIdRef.current) {
        setOverview(null)
        setError(loadError.message || 'Your overview could not be loaded. Please try again.')
      }
    } finally {
      requestInFlight.current = false
      if (mounted.current && requestUserId === userIdRef.current) {
        setLoading(false)
        setRefreshing(false)
      }
      if (refreshQueued.current) {
        refreshQueued.current = false
        void refresh({ afterMutation: true })
      }
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    const identityChanged = previousUserIdRef.current !== user?.id
    previousUserIdRef.current = user?.id
    if (identityChanged) {
      setOverview(null)
      setLoading(true)
      if (requestInFlight.current) refreshQueued.current = true
    }
    const onFocus = () => { void refresh() }
    const onVisibilityChange = () => { if (document.visibilityState === 'visible') void refresh() }
    const unsubscribe = subscribeToDashboardDataChanges(() => { void refresh({ afterMutation: true }) })
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisibilityChange)
    void refresh({ initial: true, afterMutation: identityChanged })
    return () => {
      mounted.current = false
      unsubscribe()
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [refresh, user?.id])

  async function handleMarkTaken(dose) {
    if (!dose || dose.status !== 'scheduled' || !isDoseEligibleToMarkTaken(dose) || doseActionLock.current.has(dose.id)) return
    doseActionLock.current.add(dose.id)
    setBusyDoseId(dose.id)
    setError('')
    setNotice('')
    try {
      const updatedDose = await markMedicationDoseTaken(dose.id)
      notifyDashboardDataChanged()
      if (mounted.current) {
        setOverview((current) => applyOverviewDoseTaken(current, dose.id, updatedDose, new Date()))
        setNotice('Dose marked as taken. Your recorded progress has been updated.')
      }
    } catch (updateError) {
      if (mounted.current) setError(updateError.message || 'This dose could not be marked as taken.')
    } finally {
      doseActionLock.current.delete(dose.id)
      if (mounted.current) setBusyDoseId('')
    }
  }

  const summaryCards = [
    { label: 'Active medications', value: overview ? String(overview.medicationCount) : '--', detail: overview ? overview.medicationCount + ' active medication' + (overview.medicationCount === 1 ? '' : 's') : loading ? 'Loading your medication list' : 'Unavailable', Icon: Pill, tone: 'teal' },
    { label: "Today's scheduled doses", value: overview?.timezone ? String(overview.todayDoses.length) : '--', detail: overview?.timezone ? overview.todayDoses.length ? 'Generated dose occurrences for today' : 'No doses generated for today' : 'Timezone setup required', Icon: CalendarDays, tone: 'cyan' },
    { label: 'Taken today', value: overview?.timezone ? String(overview.todayTaken) : '--', detail: overview?.timezone ? 'Of ' + overview.todayDoses.length + ' recorded dose occurrence' + (overview.todayDoses.length === 1 ? '' : 's') : 'Timezone setup required', Icon: CheckCircle2, tone: 'aqua' },
    { label: 'Adherence this month', value: overview?.adherence.adherenceRate == null ? '--' : overview.adherence.adherenceRate + '%', detail: overview?.adherence.hasDecidedHistory ? overview.adherence.taken + ' taken of ' + (overview.adherence.taken + overview.adherence.missed) + ' outcomes' : 'Available when doses are taken or become overdue', Icon: ChartNoAxesCombined, tone: 'teal' },
  ]

  return (
    <div className="dashboard-overview">
      <section className="dashboard-welcome" aria-labelledby="welcome-title">
        <div><span className="dashboard-eyebrow">YOUR MEDICARE SPACE</span><h2 id="welcome-title">Good to see you, {displayName}</h2><p>Here's an overview of your medication routine.</p></div>
        <div className="overview-welcome-actions"><span className="overview-today-label"><CalendarDays size={16} />{overview ? formatDate(overview.today) : loading ? 'Loading your local date…' : error ? 'Date unavailable' : 'Set timezone to view local date'}</span><button className="overview-refresh-button" type="button" onClick={() => refresh()} disabled={loading || refreshing} aria-label="Refresh overview"><RotateCw size={15} />{refreshing ? 'Refreshing…' : 'Refresh'}</button><Link to="/dashboard/settings" className="overview-profile-link"><Settings size={15} /> Account settings</Link></div>
      </section>

      {error && <div className="dashboard-error overview-error" role="alert"><span>{error}</span><button type="button" onClick={() => refresh({ initial: true })}>Try again</button></div>}
      {notice && <p className="schedule-success" role="status">{notice}</p>}
      {overview?.timezoneError && <p className="overview-timezone-note" role="status"><TriangleAlert size={17} />{overview.timezoneError}<Link to="/dashboard/settings">Open Settings</Link></p>}

      <section className="dashboard-summary-grid" aria-label="Medication overview" aria-busy={loading}>
        {summaryCards.map(({ label, value, detail, Icon, tone }, index) => <article className="summary-card overview-summary-card" key={label} style={{ '--overview-stagger': (index * 65) + 'ms' }}><div className="summary-card-top"><span className={'summary-icon tone-' + tone}><Icon size={19} strokeWidth={1.9} /></span><span className="summary-unavailable">{loading && !overview ? 'Loading' : error ? 'Unavailable' : 'Live data'}</span></div><p className="summary-label">{label}</p><div className="summary-value" aria-live="polite">{value}</div><p className="summary-detail">{detail}</p></article>)}
      </section>

      <section className="dashboard-content-grid overview-primary-grid">
        <article className="dashboard-panel schedule-panel overview-today-panel">
          <div className="dashboard-panel-heading"><div><span className="panel-eyebrow">YOUR ROUTINE{overview?.today ? ' · ' + formatDate(overview.today, { month: 'short', day: 'numeric' }) + ' · ' + overview.timezone : ''}</span><h2>Today's Medication Schedule</h2></div><Link className="panel-heading-icon overview-icon-link" to="/dashboard/schedule" aria-label="Open full schedule"><CalendarDays size={18} /></Link></div>
          {loading && !overview ? <div className="overview-loading-state" role="status">Loading today's schedule…</div> : error && !overview ? <p className="overview-loading-state">Schedule information is unavailable until this error is resolved.</p> : !overview?.timezone ? <div className="dashboard-empty-state schedule-empty"><span className="empty-state-icon"><CalendarPlus size={23} /></span><h3>Set your timezone to view your schedule</h3><p>MediCare uses your saved timezone to identify today's doses.</p><Link className="future-action-button" to="/dashboard/settings">Set timezone</Link></div> : overview.todayDoses.length === 0 ? <div className="dashboard-empty-state schedule-empty"><span className="empty-state-icon"><CalendarPlus size={23} /></span><h3>{overview.medicationCount ? 'No doses generated for today' : 'No active medications yet'}</h3><p>{overview.medicationCount ? 'Generate dose occurrences for confirmed medication schedules on the Schedule page.' : 'Add your medication details to start organizing your routine.'}</p><Link className="future-action-button" to={overview.medicationCount ? '/dashboard/schedule' : '/dashboard/medications'}>{overview.medicationCount ? 'Open Schedule' : 'Add medication'}</Link></div> : <><ul className="overview-dose-list">{overview.todayDoses.map((dose) => <DoseRow key={dose.id} dose={dose} onMarkTaken={handleMarkTaken} busy={busyDoseId === dose.id} />)}</ul><Link className="overview-text-link" to="/dashboard/schedule">View full schedule <span aria-hidden="true">→</span></Link></>}
        </article>

        <article className="dashboard-panel upcoming-panel overview-upcoming-panel">
          <div className="dashboard-panel-heading"><div><span className="panel-eyebrow">NEXT IN YOUR DAY</span><h2>Upcoming Doses</h2></div><span className="panel-heading-icon"><Clock3 size={18} /></span></div>
          {loading && !overview ? <div className="overview-loading-state" role="status">Loading upcoming doses…</div> : error && !overview ? <p className="overview-loading-state">Upcoming doses are unavailable until this error is resolved.</p> : !overview?.timezone ? <div className="dashboard-empty-state compact-empty"><span className="empty-state-icon"><Clock3 size={22} /></span><h3>Timezone setup needed</h3><p>Save your timezone to see upcoming doses by local time.</p></div> : overview.upcomingDoses.length ? <ul className="overview-upcoming-list">{overview.upcomingDoses.slice(0, 4).map((dose) => <li key={dose.id}><span><Clock3 size={15} /></span><div><strong>{dose.medication?.name || 'Medication details unavailable'}</strong><small>{formatTime(dose.scheduled_local_time)} · Scheduled</small></div></li>)}</ul> : <div className="dashboard-empty-state compact-empty"><span className="empty-state-icon"><Clock3 size={22} /></span><h3>Nothing upcoming today</h3><p>Future scheduled doses will appear here. Past unrecorded doses remain in their saved Scheduled status.</p></div>}
          <Link className="overview-text-link" to="/dashboard/schedule">View Schedule <span aria-hidden="true">→</span></Link>
        </article>
      </section>

      <section className="dashboard-content-grid overview-secondary-grid">
        <article className="dashboard-panel adherence-panel overview-adherence-panel">
          <div className="dashboard-panel-heading"><div><span className="panel-eyebrow">MONTH TO DATE</span><h2>Adherence Overview</h2></div><Link className="panel-heading-icon overview-icon-link" to="/dashboard/adherence" aria-label="Open adherence reports"><ChartNoAxesCombined size={18} /></Link></div>
          <div className="adherence-rate-row"><div><span className="adherence-label">Dose outcome rate</span><strong>{overview?.adherence.adherenceRate == null ? '--' : overview.adherence.adherenceRate + '%'}</strong></div><span className="data-unavailable-chip">{overview?.adherence.hasDecidedHistory ? 'Dose outcomes' : 'Not available yet'}</span></div>
          <div className={'adherence-track' + (overview?.adherence.adherenceRate == null ? ' is-unavailable' : '')} role="img" aria-label={overview?.adherence.adherenceRate == null ? 'Adherence rate unavailable until a dose is taken or becomes overdue' : overview.adherence.adherenceRate + '% of dose outcomes were taken'}><span style={{ width: (overview?.adherence.adherenceRate ?? 0) + '%' }} /></div>
          <div className="adherence-counts"><div><span className="count-marker taken-marker" /><span>Taken</span><strong>{overview?.adherence.taken ?? '--'}</strong></div><div><span className="count-marker missed-marker" /><span>Missed · recorded or overdue</span><strong>{overview?.adherence.missed ?? '--'}</strong></div></div>
          <p className="adherence-footnote">Taken ÷ (Taken + Missed). Overdue unmarked doses count as Missed in this summary but their saved status stays Scheduled. Future doses remain pending.</p><Link className="overview-text-link" to="/dashboard/adherence">View adherence report <span aria-hidden="true">→</span></Link>
        </article>

        <article className="dashboard-panel overview-medications-panel">
          <div className="dashboard-panel-heading"><div><span className="panel-eyebrow">YOUR ACTIVE LIST</span><h2>Medication Overview</h2></div><Link className="panel-heading-icon overview-icon-link" to="/dashboard/medications" aria-label="Manage medications"><Pill size={18} /></Link></div>
          {loading && !overview ? <div className="overview-loading-state" role="status">Loading medications…</div> : error && !overview ? <p className="overview-loading-state">Medication information is unavailable until this error is resolved.</p> : overview?.medications.length ? <ul className="overview-medication-list">{overview.medications.slice(0, 4).map((medication) => <li key={medication.id}><span className="overview-medication-icon"><Pill size={17} /></span><div><strong>{medication.name}</strong><small>{[medication.strength, medication.dosage_instructions].filter(Boolean).join(' · ') || 'Details saved in My Medications'}</small></div></li>)}</ul> : <div className="dashboard-empty-state compact-empty"><span className="empty-state-icon"><Pill size={21} /></span><h3>No active medications</h3><p>Medication details you add will appear here.</p></div>}
          <Link className="overview-text-link" to="/dashboard/medications">Manage medications <span aria-hidden="true">→</span></Link>
        </article>

        <article className="dashboard-panel activity-panel overview-activity-panel">
          <div className="dashboard-panel-heading"><div><span className="panel-eyebrow">RECORDED DOSE EVENTS</span><h2>Recent Activity</h2></div><span className="panel-heading-icon"><History size={18} /></span></div>
          {loading && !overview ? <div className="overview-loading-state" role="status">Loading recent activity…</div> : error && !overview ? <p className="overview-loading-state">Recent activity is unavailable until this error is resolved.</p> : overview?.recentActivity.length ? <ul className="overview-activity-list">{overview.recentActivity.map((dose) => <li key={dose.id}><span className={'overview-activity-icon is-' + dose.status}>{dose.status === 'taken' ? <CheckCircle2 size={17} /> : <Activity size={17} />}</span><div><strong>{dose.medication?.name || 'Medication details unavailable'} · {dose.status === 'taken' ? 'Taken' : 'Missed · recorded'}</strong><small>{formatDate(dose.scheduled_local_date, { month: 'short', day: 'numeric' })} at {formatTime(dose.scheduled_local_time)}</small></div></li>)}</ul> : <div className="dashboard-empty-state compact-empty"><span className="empty-state-icon"><History size={21} /></span><h3>No recent medication activity</h3><p>Only recorded taken or missed dose outcomes appear here.</p></div>}
          <Link className="overview-text-link" to="/dashboard/schedule">Review schedule <span aria-hidden="true">→</span></Link>
        </article>
      </section>

      <section className="overview-quick-actions" aria-labelledby="overview-actions-title"><div><span className="panel-eyebrow">YOUR TOOLS</span><h2 id="overview-actions-title">Quick actions</h2></div><div className="overview-action-links"><Link to="/dashboard/medications"><Pill size={17} />Add or manage medications</Link><Link to="/dashboard/schedule"><CalendarDays size={17} />View schedule</Link><Link to="/dashboard/adherence"><ChartNoAxesCombined size={17} />View adherence</Link><Link to="/dashboard/settings"><Settings size={17} />Account settings</Link></div></section>
    </div>
  )
}
