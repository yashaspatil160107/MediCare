import { CalendarDays, CalendarPlus, ChartNoAxesCombined, CheckCircle2, Clock3, History, Pill } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext.jsx'
import { countMedications } from '../lib/medications.js'

const otherSummaryCards = [
  { label: "Today's Doses", value: '--', detail: 'Schedule not configured', Icon: CalendarDays, tone: 'cyan' },
  { label: 'Doses Taken', value: '--', detail: 'Tracking not available yet', Icon: CheckCircle2, tone: 'aqua' },
  { label: 'Adherence Rate', value: '--', detail: 'Available after tracking begins', Icon: ChartNoAxesCombined, tone: 'teal' },
]

export default function DashboardOverview() {
  const { user } = useAuth()
  const [medicationCount, setMedicationCount] = useState(null)
  const [countError, setCountError] = useState(false)
  const displayName = user?.user_metadata?.full_name?.trim() || user?.email?.split('@')[0] || 'there'

  useEffect(() => {
    let active = true
    countMedications()
      .then((count) => { if (active) setMedicationCount(count) })
      .catch(() => { if (active) setCountError(true) })
    return () => { active = false }
  }, [])

  const summaryCards = [
    { label: 'Total Medications', value: medicationCount === null ? '--' : String(medicationCount), detail: countError ? 'Unable to load medication count' : medicationCount === null ? 'Loading saved medications' : medicationCount === 0 ? 'No medications added yet' : `${medicationCount} saved medication${medicationCount === 1 ? '' : 's'}`, Icon: Pill, tone: 'teal', available: !countError && medicationCount !== null },
    ...otherSummaryCards,
  ]

  return (
    <div className="dashboard-overview">
      <section className="dashboard-welcome" aria-labelledby="welcome-title">
        <div>
          <span className="dashboard-eyebrow">YOUR MEDICARE SPACE</span>
          <h2 id="welcome-title">Good to see you, {displayName}</h2>
          <p>Here's an overview of your medication routine.</p>
        </div>
        <span className="welcome-mark"><Pill size={22} /></span>
      </section>

      <section className="dashboard-summary-grid" aria-label="Medication overview">
        {summaryCards.map(({ label, value, detail, Icon, tone, available }) => (
          <article className="summary-card" key={label}>
            <div className="summary-card-top">
              <span className={`summary-icon tone-${tone}`}><Icon size={18} strokeWidth={1.9} /></span>
              {available || countError || label !== 'Total Medications' ? <span className="summary-unavailable">{available ? 'Current' : 'Unavailable'}</span> : null}
            </div>
            <p className="summary-label">{label}</p>
            <div className="summary-value">{value}</div>
            <p className="summary-detail">{detail}</p>
          </article>
        ))}
      </section>

      <section className="dashboard-content-grid">
        <article className="dashboard-panel schedule-panel">
          <div className="dashboard-panel-heading">
            <div><span className="panel-eyebrow">YOUR ROUTINE</span><h2>Today's Medication Schedule</h2></div>
            <span className="panel-heading-icon"><CalendarDays size={18} /></span>
          </div>
          <div className="dashboard-empty-state schedule-empty">
            <span className="empty-state-icon"><CalendarPlus size={23} /></span>
            <h3>No medications scheduled yet.</h3>
            <p>Your medication schedule will appear here once you add your medications.</p>
            <Link className="future-action-button" to="/dashboard/medications">Manage medications</Link>
          </div>
        </article>

        <article className="dashboard-panel upcoming-panel">
          <div className="dashboard-panel-heading">
            <div><span className="panel-eyebrow">NEXT IN YOUR DAY</span><h2>Upcoming Doses</h2></div>
            <span className="panel-heading-icon"><Clock3 size={18} /></span>
          </div>
          <div className="dashboard-empty-state compact-empty">
            <span className="empty-state-icon"><Clock3 size={22} /></span>
            <h3>Nothing scheduled yet.</h3>
            <p>Upcoming doses will appear here after medication schedules are configured.</p>
          </div>
        </article>

        <article className="dashboard-panel adherence-panel">
          <div className="dashboard-panel-heading">
            <div><span className="panel-eyebrow">YOUR PROGRESS</span><h2>Adherence Overview</h2></div>
            <span className="panel-heading-icon"><ChartNoAxesCombined size={18} /></span>
          </div>
          <div className="adherence-rate-row">
            <div><span className="adherence-label">Adherence rate</span><strong>--</strong></div>
            <span className="data-unavailable-chip">Data unavailable</span>
          </div>
          <div className="adherence-track" role="img" aria-label="Adherence progress is unavailable until medication tracking is implemented"><span /></div>
          <div className="adherence-counts">
            <div><span className="count-marker taken-marker" /><span>Taken doses</span><strong>--</strong></div>
            <div><span className="count-marker missed-marker" /><span>Missed doses</span><strong>--</strong></div>
          </div>
          <p className="adherence-footnote">Adherence information will be available after medication tracking is implemented.</p>
        </article>

        <article className="dashboard-panel activity-panel">
          <div className="dashboard-panel-heading">
            <div><span className="panel-eyebrow">YOUR ACCOUNT</span><h2>Recent Activity</h2></div>
            <span className="panel-heading-icon"><History size={18} /></span>
          </div>
          <div className="dashboard-empty-state activity-empty">
            <span className="empty-state-icon"><History size={22} /></span>
            <h3>No recent medication activity.</h3>
            <p>Medication activity will appear here when tracking is available.</p>
          </div>
        </article>
      </section>
    </div>
  )
}
