import { useEffect, useState } from 'react'
import { Activity, AlertCircle, CheckCircle2, Clock3, Pill, RotateCw } from 'lucide-react'
import { loadAdherenceReport } from '../lib/adherence.js'

function formatRange(range) {
  const format = (date) => new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', month: 'short', day: 'numeric' }).format(new Date(`${date}T00:00:00Z`))
  return `${format(range.startDate)} – ${format(range.endDate)}`
}

function dateList(startDate, endDate) {
  const days = []
  const [year, month, day] = startDate.split('-').map(Number)
  const current = new Date(0)
  current.setUTCHours(0, 0, 0, 0)
  current.setUTCFullYear(year, month - 1, day)
  const end = new Date(`${endDate}T00:00:00Z`)
  while (current <= end) {
    days.push(`${current.getUTCFullYear()}-${String(current.getUTCMonth() + 1).padStart(2, '0')}-${String(current.getUTCDate()).padStart(2, '0')}`)
    current.setUTCDate(current.getUTCDate() + 1)
  }
  return days
}

export default function AdherencePage() {
  const [period, setPeriod] = useState('week')
  const [report, setReport] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  async function load() {
    setLoading(true)
    setError('')
    try { setReport(await loadAdherenceReport(period)) }
    catch (loadError) { setReport(null); setError(loadError.message || 'Adherence records could not be loaded.') }
    finally { setLoading(false) }
  }

  useEffect(() => { load() }, [period])

  const dayByDate = new Map((report?.byDay ?? []).map((day) => [day.date, day]))
  const days = report ? dateList(report.range.startDate, report.range.endDate).map((date) => dayByDate.get(date) ?? { date, total: 0, taken: 0, pending: 0, missed: 0 }) : []

  return (
    <div className="adherence-page">
      <div className="medications-page-heading"><div><span className="dashboard-eyebrow">DOSE OUTCOME SUMMARY</span><h2>Medication adherence</h2><p>Adherence uses Taken doses and Missed doses. A still-Scheduled dose is counted as Missed after its scheduled time passes; future and not-yet-due doses remain pending.</p></div><button type="button" className="schedule-refresh-button" onClick={load} disabled={loading}><RotateCw size={15} /> Refresh</button></div>
      <div className="adherence-period-switch" role="group" aria-label="Adherence period">
        <button type="button" className={period === 'week' ? 'is-active' : ''} aria-pressed={period === 'week'} onClick={() => setPeriod('week')}>Last 7 days</button>
        <button type="button" className={period === 'month' ? 'is-active' : ''} aria-pressed={period === 'month'} onClick={() => setPeriod('month')}>This month</button>
      </div>
      {loading ? <div className="medications-loading" role="status"><span className="loading-spinner" />Loading your adherence history…</div> : error ? <div className="dashboard-error" role="alert"><AlertCircle size={16} /> {error}<button type="button" onClick={load}>Try again</button></div> : report && <>
        <p className="adherence-range-label">{formatRange(report.range)}</p>
        {report.total === 0 ? <section className="medications-empty-card adherence-empty"><span className="medications-empty-icon"><Activity size={22} /></span><h3>No dose history in this period</h3><p>Generate doses on your Schedule page to start recording your medication routine. No adherence rate is shown until there are recorded dose outcomes.</p></section> : <>
          <section className="adherence-summary-grid" aria-label="Adherence summary">
            <article className="summary-card"><span className="summary-icon tone-teal"><Pill size={18} /></span><p className="summary-label">Dose records</p><div className="summary-value">{report.total}</div><p className="summary-detail">Scheduled, taken, or missed records</p></article>
            <article className="summary-card"><span className="summary-icon tone-aqua"><CheckCircle2 size={18} /></span><p className="summary-label">Taken doses</p><div className="summary-value">{report.taken}</div><p className="summary-detail">Explicitly recorded as taken</p></article>
            <article className="summary-card"><span className="summary-icon tone-cyan"><Clock3 size={18} /></span><p className="summary-label">Pending doses</p><div className="summary-value">{report.pending}</div><p className="summary-detail">Not counted as completed or missed</p></article>
            <article className="summary-card"><span className="summary-icon tone-teal"><Activity size={18} /></span><p className="summary-label">Adherence rate</p><div className="summary-value">{report.adherenceRate === null ? '--' : `${report.adherenceRate}%`}</div><p className="summary-detail">{report.adherenceRate === null ? 'No Taken or Missed outcomes yet' : `${report.taken} taken ÷ ${report.taken + report.missed} outcomes`}</p></article>
          </section>
          {!report.hasDecidedHistory && <p className="adherence-caveat" role="status">No adherence rate is available because this period has no Taken doses or overdue Scheduled doses. Future and not-yet-due doses remain pending. Overdue status is derived for this report and is not written to dose history.</p>}
          {report.hasDecidedHistory && <p className="adherence-caveat">Rate = Taken ÷ (Taken + Missed). Missed includes previously recorded Missed doses and unmarked doses past their scheduled time. Future and not-yet-due doses are excluded. Derived overdue status is not saved to dose history. {report.missed === 0 ? 'There are no missed doses in this period.' : `${report.missed} missed dose${report.missed === 1 ? '' : 's'} (recorded or derived) in this period.`}</p>}
          <div className="adherence-panels">
            <section className="dashboard-panel adherence-chart-panel"><div className="dashboard-panel-heading"><div><span className="panel-eyebrow">{period === 'week' ? 'LAST 7 DAYS' : 'MONTH TO DATE'}</span><h2>Dose status by day</h2></div></div>
              <div className="adherence-chart" role="img" aria-label={`Daily taken, pending, and missed doses from ${report.range.startDate} through ${report.range.endDate}`}>
                {days.map((day) => <div className="adherence-chart-day" key={day.date}><div className="adherence-chart-bar" title={`${day.date}: ${day.taken} taken, ${day.pending} pending, ${day.missed} missed`}><span className="bar-taken" style={{ height: `${day.total ? day.taken / day.total * 100 : 0}%` }} /><span className="bar-pending" style={{ height: `${day.total ? day.pending / day.total * 100 : 0}%` }} /><span className="bar-missed" style={{ height: `${day.total ? day.missed / day.total * 100 : 0}%` }} /></div><span>{day.date.slice(5)}</span></div>)}
              </div>
              <div className="adherence-chart-legend"><span><i className="legend-taken" />Taken</span><span><i className="legend-pending" />Pending</span><span><i className="legend-missed" />Missed (recorded or overdue)</span></div>
            </section>
            <section className="dashboard-panel adherence-medications-panel"><div className="dashboard-panel-heading"><div><span className="panel-eyebrow">BY MEDICATION</span><h2>Dose outcomes</h2></div></div>
              {report.byMedication.length ? <ul className="adherence-medication-list">{report.byMedication.map((medication) => <li key={medication.id}><div><strong>{medication.name}</strong><small>{medication.strength || 'Strength not provided'}</small></div><span>{medication.taken} taken · {medication.pending} pending · {medication.missed} missed</span><span className="adherence-outcome-label">Adherence rate{medication.adherenceRate === null ? ': unavailable' : `: ${medication.adherenceRate}%`}</span>{medication.adherenceRate === null ? <p className="adherence-outcome-unavailable">No Taken or Missed outcomes yet</p> : <div className="adherence-progress" role="img" aria-label={`${medication.taken} of ${medication.taken + medication.missed} outcome doses taken`}><span style={{ width: `${medication.adherenceRate}%` }} /></div>}</li>)}</ul> : <p className="adherence-no-medications">No medication breakdown is available for these records.</p>}
            </section>
          </div>
        </>}
      </>}
    </div>
  )
}
