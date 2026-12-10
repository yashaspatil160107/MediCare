import { Globe2, Mail, Save, ShieldCheck, UserRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useAuth } from '../auth/AuthContext.jsx'
import { getBrowserTimezoneSuggestion, readUserTimezonePreference, saveUserTimezonePreference } from '../lib/userPreferences.js'
import { notifyDashboardDataChanged } from '../lib/dashboardData.js'

function formatCreatedAt(value) {
  if (!value) return 'Not available'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Not available' : new Intl.DateTimeFormat(undefined, { dateStyle: 'long' }).format(date)
}

export default function DashboardSettingsPage() {
  const { user } = useAuth()
  const fullName = user?.user_metadata?.full_name?.trim()
  const emailVerified = Boolean(user?.email_confirmed_at)
  const [timezone, setTimezone] = useState(() => getBrowserTimezoneSuggestion() ?? '')
  const [timezoneConfirmed, setTimezoneConfirmed] = useState(false)
  const [timezoneLoading, setTimezoneLoading] = useState(true)
  const [timezoneSaving, setTimezoneSaving] = useState(false)
  const [timezoneError, setTimezoneError] = useState('')
  const [timezoneNotice, setTimezoneNotice] = useState('')

  useEffect(() => {
    let active = true
    readUserTimezonePreference()
      .then((preference) => {
        if (!active || !preference) return
        setTimezone(preference.timezone)
        setTimezoneConfirmed(true)
      })
      .catch((error) => {
        if (active) setTimezoneError(error.message || 'Your timezone preference could not be loaded.')
      })
      .finally(() => { if (active) setTimezoneLoading(false) })
    return () => { active = false }
  }, [])

  async function handleTimezoneSave(event) {
    event.preventDefault()
    setTimezoneSaving(true)
    setTimezoneError('')
    setTimezoneNotice('')
    try {
      const saved = await saveUserTimezonePreference({ timezone: timezone.trim(), confirmed: timezoneConfirmed })
      notifyDashboardDataChanged()
      setTimezone(saved.timezone)
      setTimezoneConfirmed(true)
      setTimezoneNotice('Timezone preference saved.')
    } catch (error) {
      setTimezoneError(error.message || 'Your timezone preference could not be saved.')
    } finally {
      setTimezoneSaving(false)
    }
  }

  return (
    <section className="settings-page">
      <div className="settings-intro">
        <span className="dashboard-eyebrow">ACCOUNT SETTINGS</span>
        <h2>Your account</h2>
        <p>Review the information associated with your MediCare sign-in.</p>
      </div>
      <article className="settings-card">
        <div className="settings-card-heading"><span className="settings-icon"><UserRound size={19} /></span><div><h3>Profile information</h3><p>Details provided when you created your account.</p></div></div>
        <dl className="account-details">
          <div><dt>Full name</dt><dd>{fullName || 'Not provided'}</dd></div>
          <div><dt>Email address</dt><dd>{user?.email || 'Not available'}</dd></div>
          <div><dt>Email status</dt><dd><span className={`account-status ${emailVerified ? 'is-verified' : 'is-pending'}`}><Mail size={13} />{emailVerified ? 'Verified' : 'Pending verification'}</span></dd></div>
          <div><dt>Account created</dt><dd>{formatCreatedAt(user?.created_at)}</dd></div>
        </dl>
      </article>
      <article className="settings-card">
        <div className="settings-card-heading"><span className="settings-icon"><Globe2 size={19} /></span><div><h3>Timezone preference</h3><p>Used to interpret confirmed medication schedule times.</p></div></div>
        <form className="timezone-preference-form" onSubmit={handleTimezoneSave}>
          {timezoneError && <p className="dashboard-error" role="alert">{timezoneError}</p>}
          {timezoneNotice && <p className="timezone-success" role="status">{timezoneNotice}</p>}
          <label className="timezone-input-label" htmlFor="timezone-preference">IANA timezone</label>
          <input id="timezone-preference" list="iana-timezone-options" value={timezone} onChange={(event) => { setTimezone(event.target.value); setTimezoneConfirmed(false); setTimezoneNotice('') }} placeholder="e.g. America/New_York" autoComplete="off" disabled={timezoneLoading || timezoneSaving} />
          <datalist id="iana-timezone-options"><option value="UTC" /><option value="America/New_York" /><option value="America/Chicago" /><option value="America/Denver" /><option value="America/Los_Angeles" /><option value="Europe/London" /><option value="Europe/Paris" /><option value="Asia/Kolkata" /><option value="Asia/Tokyo" /><option value="Australia/Sydney" /></datalist>
          <p className="timezone-help">{getBrowserTimezoneSuggestion() ? `Browser suggestion: ${getBrowserTimezoneSuggestion()}. Review it or enter another IANA timezone.` : 'Enter your IANA timezone, for example America/New_York.'} The browser suggestion is not saved until you confirm it. Changing this preference does not rewrite existing schedule versions; create new confirmed versions for active medications after changing timezones.</p>
          <label className="timezone-confirm-label"><input type="checkbox" checked={timezoneConfirmed} onChange={(event) => setTimezoneConfirmed(event.target.checked)} disabled={timezoneLoading || timezoneSaving} /> I confirm this is the timezone to use for my medication schedule.</label>
          <button className="medication-primary-button timezone-save-button" type="submit" disabled={timezoneLoading || timezoneSaving || !timezoneConfirmed || !timezone.trim()}><Save size={15} />{timezoneLoading ? 'Loading…' : timezoneSaving ? 'Saving…' : 'Save timezone'}</button>
        </form>
      </article>
      <div className="settings-note"><ShieldCheck size={17} /><p>Medical profile fields and account editing are not available yet.</p></div>
    </section>
  )
}
