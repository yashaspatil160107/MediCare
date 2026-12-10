import { useCallback, useEffect, useRef, useState } from 'react'
import { CalendarClock, Check, CircleAlert, Clock3, Pill, RotateCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import { getEffectiveDoseStatus } from '../lib/adherence.js'
import { generateDoseOccurrences } from '../lib/doseGeneration.js'
import { getDefaultScheduleDateRange, isDoseEligibleToMarkTaken, listMedicationDoses, markMedicationDoseTaken } from '../lib/doseTracking.js'
import { getBrowserTimezoneSuggestion, readUserTimezonePreference } from '../lib/userPreferences.js'
import { validateGenerationRange } from '../lib/scheduleGeneration.js'
import { generationSummary } from '../lib/scheduleGenerationSummary.js'
import { notifyDashboardDataChanged } from '../lib/dashboardData.js'

function formatScheduledDate(value) {
  const date = new Date(`${value}T00:00:00Z`)
  return new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(date)
}

function formatScheduledTime(value) {
  return value.replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '').replace(/:00$/, '')
}

export default function SchedulePage() {
  const [range, setRange] = useState(() => getDefaultScheduleDateRange(getBrowserTimezoneSuggestion() ?? 'UTC'))
  const [timezone, setTimezone] = useState('')
  const [timezoneLoading, setTimezoneLoading] = useState(true)
  const rangeTouched = useRef(false)
  const doseActionLock = useRef(new Set())
  const [doses, setDoses] = useState([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [busyDoseId, setBusyDoseId] = useState('')
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadDoses = useCallback(async ({ initial = false } = {}) => {
    if (initial) setLoading(true)
    else setRefreshing(true)
    setError('')
    try {
      validateGenerationRange(range.startDate, range.endDate)
      const rows = await listMedicationDoses(range)
      setDoses(rows)
    } catch (loadError) {
      setDoses([])
      setError(loadError.message || 'Your medication schedule could not be loaded.')
      return false
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
    return true
  }, [range])

  useEffect(() => {
    let active = true
    readUserTimezonePreference()
      .then((preference) => {
        if (!active) return
        const savedTimezone = preference?.timezone ?? ''
        setTimezone(savedTimezone)
        if (savedTimezone && !rangeTouched.current) setRange(getDefaultScheduleDateRange(savedTimezone))
      })
      .catch((preferenceError) => { if (active) setError(preferenceError.message || 'Your saved timezone could not be loaded.') })
      .finally(() => { if (active) setTimezoneLoading(false) })
    return () => { active = false }
  }, [])

  useEffect(() => { loadDoses({ initial: true }) }, [loadDoses])

  function updateRange(field, value) {
    rangeTouched.current = true
    setNotice('')
    setRange((current) => ({ ...current, [field]: value }))
  }

  async function handleGenerate() {
    setError('')
    setNotice('')
    try {
      validateGenerationRange(range.startDate, range.endDate)
      if (!timezone) throw new Error('Save your timezone in Dashboard Settings before generating your schedule.')
      setGenerating(true)
      const result = await generateDoseOccurrences(range)
      notifyDashboardDataChanged()
      setNotice(generationSummary(result))
      await loadDoses()
    } catch (generationError) {
      setError(generationError.message || 'Schedule generation failed. Please try again.')
    } finally {
      setGenerating(false)
    }
  }

  async function handleMarkTaken(dose) {
    if (dose.status !== 'scheduled' || !isDoseEligibleToMarkTaken(dose) || doseActionLock.current.has(dose.id)) return
    setError('')
    setNotice('')
    doseActionLock.current.add(dose.id)
    setBusyDoseId(dose.id)
    try {
      await markMedicationDoseTaken(dose.id)
      notifyDashboardDataChanged()
      const refreshed = await loadDoses()
      setNotice(refreshed ? 'Dose marked as taken.' : 'Dose was recorded, but the schedule could not be refreshed.')
    } catch (updateError) {
      setError(updateError.message || 'This dose could not be marked as taken.')
    } finally {
      doseActionLock.current.delete(dose.id)
      setBusyDoseId('')
    }
  }

  let rangeError = ''
  try { validateGenerationRange(range.startDate, range.endDate) } catch (validationError) { rangeError = validationError.message }

  return (
    <section className="schedule-page" aria-labelledby="schedule-page-title">
      <div className="medications-page-heading schedule-page-heading">
        <div>
          <span className="dashboard-eyebrow">MEDICATION ROUTINE</span>
          <h2 id="schedule-page-title">Your schedule</h2>
          <p>Review scheduled doses and record a dose when you have taken it.</p>
        </div>
        <button className="medication-primary-button" type="button" onClick={handleGenerate} disabled={generating || timezoneLoading || !timezone || Boolean(rangeError)}>
          <CalendarClock size={15} />{generating ? 'Generating…' : 'Generate Schedule'}
        </button>
      </div>

      <div className="schedule-range-card">
        <div className="schedule-range-copy"><strong>Date range</strong><span>Choose a finite range to view or generate. Generation never runs automatically.</span></div>
        <label className="schedule-date-field">From<input aria-label="Schedule start date" type="date" value={range.startDate} onChange={(event) => updateRange('startDate', event.target.value)} /></label>
        <label className="schedule-date-field">Through<input aria-label="Schedule end date" type="date" value={range.endDate} onChange={(event) => updateRange('endDate', event.target.value)} /></label>
        <button className="schedule-refresh-button" type="button" onClick={() => loadDoses()} disabled={loading || refreshing || Boolean(rangeError)} aria-label="Refresh schedule"><RotateCw size={15} />{refreshing ? 'Refreshing…' : 'Refresh'}</button>
      </div>

      {rangeError && <p className="dashboard-error" role="alert">{rangeError}</p>}
      {!timezoneLoading && !timezone && <p className="schedule-timezone-note" role="status">Save a confirmed timezone before generating doses. <Link to="/dashboard/settings">Open Dashboard Settings</Link></p>}
      {error && <p className="dashboard-error" role="alert">{error}</p>}
      {notice && <p className="schedule-success" role="status">{notice}</p>}

      <article className="dashboard-panel schedule-list-panel">
        <div className="dashboard-panel-heading">
          <div><span className="panel-eyebrow">{range.startDate && range.endDate ? `${formatScheduledDate(range.startDate)} — ${formatScheduledDate(range.endDate)}` : 'SELECT A DATE RANGE'}</span><h2>Scheduled doses</h2></div>
          <span className="panel-heading-icon"><Pill size={17} /></span>
        </div>

        {loading ? <div className="medications-loading"><span className="loading-spinner" />Loading your schedule…</div> : doses.length === 0 ? (
          <div className="schedule-empty-state">
            <span className="empty-state-icon"><CalendarClock size={20} /></span>
            <h3>No doses in this date range</h3>
            <p>Generate a schedule for confirmed medication schedules, or adjust the date range to review another period.</p>
          </div>
        ) : (
          <div className="schedule-dose-list">
            {doses.map((dose) => (
              <article className="schedule-dose-row" key={dose.id}>
                <span className={`schedule-dose-icon${dose.status === 'taken' ? ' is-taken' : getEffectiveDoseStatus(dose) === 'missed' ? ' is-missed' : ''}`}>{dose.status === 'taken' ? <Check size={18} /> : getEffectiveDoseStatus(dose) === 'missed' ? <CircleAlert size={18} /> : <Clock3 size={18} />}</span>
                <div className="schedule-dose-copy">
                  <h3>{dose.medication?.name || 'Medication details unavailable'}</h3>
                  <p>{dose.medication?.strength || 'Strength not provided'} <span aria-hidden="true">·</span> {formatScheduledDate(dose.scheduled_local_date)} <span aria-hidden="true">·</span> {formatScheduledTime(dose.scheduled_local_time)} {dose.timezone ? `(${dose.timezone})` : ''}</p>
                </div>
                <div className="schedule-dose-controls">
                  <span className={`schedule-dose-status ${getEffectiveDoseStatus(dose) === 'taken' ? 'is-taken' : getEffectiveDoseStatus(dose) === 'missed' ? 'is-missed' : isDoseEligibleToMarkTaken(dose) ? 'is-scheduled' : 'is-future'}`}>{dose.status === 'taken' ? 'Taken' : dose.status === 'scheduled' ? getEffectiveDoseStatus(dose) === 'missed' ? 'Missed · derived' : 'Not yet due' : 'Missed'}</span>
                  {dose.status === 'scheduled' && <>
                    {!isDoseEligibleToMarkTaken(dose) && <span className="dose-not-due-note" role="note">Available at the scheduled time ({dose.timezone}).</span>}
                    <button className="schedule-taken-button" type="button" onClick={() => handleMarkTaken(dose)} disabled={Boolean(busyDoseId) || !isDoseEligibleToMarkTaken(dose)}><Check size={14} />{busyDoseId === dose.id ? 'Saving…' : isDoseEligibleToMarkTaken(dose) ? 'Mark as Taken' : 'Available at scheduled time'}</button>
                  </>}
                </div>
              </article>
            ))}
          </div>
        )}
      </article>
      <p className="schedule-safety-note"><CircleAlert size={14} />Overdue unmarked doses are shown as Missed for adherence reporting; this derived state does not change the saved dose record. Mark a dose as Taken if you took it late.</p>
    </section>
  )
}
