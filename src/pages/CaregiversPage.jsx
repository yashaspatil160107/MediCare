import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { Check, Eye, Link2, LoaderCircle, RefreshCw, ShieldCheck, UserRound, X } from 'lucide-react'
import {
  createCaregiverInvitation,
  getCaregiverSharedData,
  listCaregiverConnections,
  respondToCaregiverInvitation,
  revokeCaregiverConnection,
} from '../lib/caregivers.js'
import { caregiverViewReducer, initialCaregiverViewState, loadAuthorizedCaregiverView } from '../lib/caregiverAccess.js'

const emptyScopes = { shareMedications: false, shareSchedules: false, shareDoseStatus: false }
const scopeLabels = [
  ['share_medications', 'Medication names and strengths'],
  ['share_schedules', 'Medication schedule details'],
  ['share_dose_status', 'Dose dates, times, and status'],
]

function dateToday() { return new Date().toISOString().slice(0, 10) }
function dateMinusSeven() {
  const date = new Date(`${dateToday()}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() - 6)
  return date.toISOString().slice(0, 10)
}

function ScopeList({ connection }) {
  return <ul className="caregiver-scope-list">{scopeLabels.filter(([field]) => connection[field]).map(([, label]) => <li key={label}><Check size={13} />{label}</li>)}</ul>
}

export default function CaregiversPage() {
  const [connections, setConnections] = useState({ patientConnections: [], caregiverInvitations: [] })
  const [email, setEmail] = useState('')
  const [scopes, setScopes] = useState(emptyScopes)
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [caregiverView, dispatchCaregiverView] = useReducer(caregiverViewReducer, initialCaregiverViewState)
  const [range, setRange] = useState({ startDate: dateMinusSeven(), endDate: dateToday() })
  const viewRequest = useRef(0)
  const listRequest = useRef(0)

  const clearCaregiverView = useCallback(() => {
    viewRequest.current += 1
    dispatchCaregiverView({ type: 'clear' })
  }, [])

  const refresh = useCallback(async () => {
    const request = ++listRequest.current
    clearCaregiverView()
    setLoading(true)
    setError('')
    try {
      const nextConnections = await listCaregiverConnections()
      if (request === listRequest.current) setConnections(nextConnections)
    } catch (loadError) {
      if (request === listRequest.current) setError(loadError.message || 'Caregiver connections could not be loaded.')
    } finally {
      if (request === listRequest.current) setLoading(false)
    }
  }, [clearCaregiverView])

  useEffect(() => { refresh() }, [refresh])

  async function invite(event) {
    event.preventDefault()
    setError('')
    setNotice('')
    setBusyId('new-invite')
    try {
      await createCaregiverInvitation({ email, ...scopes })
      setEmail('')
      setScopes(emptyScopes)
      setNotice('Invitation created. No email was sent; the invitee can sign in with this email to view and respond in MediCare.')
      await refresh()
    } catch (inviteError) { setError(inviteError.message || 'The invitation could not be created.') }
    finally { setBusyId('') }
  }

  async function respond(invitation, decision) {
    setError('')
    setNotice('')
    setBusyId(invitation.id)
    try {
      await respondToCaregiverInvitation(invitation.id, decision)
      setNotice(decision === 'accept' ? 'Invitation accepted. Patient information is available only within the scopes shown.' : 'Invitation declined.')
      await refresh()
    } catch (responseError) { setError(responseError.message || 'Your response could not be saved.') }
    finally { setBusyId('') }
  }

  async function revoke(connection) {
    setError('')
    setNotice('')
    setBusyId(connection.id)
    try {
      await revokeCaregiverConnection(connection.id)
      setNotice('Consent revoked. The caregiver can no longer access shared information.')
      await refresh()
    } catch (revokeError) { setError(revokeError.message || 'Consent could not be revoked.') }
    finally { setBusyId('') }
  }

  async function openCaregiverView(connection) {
    const request = ++viewRequest.current
    dispatchCaregiverView({ type: 'load-start', connection })
    setError('')
    try {
      const result = await loadAuthorizedCaregiverView({
        connectionId: connection.id,
        range,
        loadConnections: listCaregiverConnections,
        loadSharedData: getCaregiverSharedData,
      })
      if (request === viewRequest.current) dispatchCaregiverView({ type: 'load-success', ...result })
    } catch (viewError) {
      if (request === viewRequest.current) {
        dispatchCaregiverView({ type: 'load-error' })
        setError(viewError.message || 'This patient view is not available.')
      }
    }
  }

  const selectedConnection = caregiverView.connection
  const sharedData = caregiverView.data
  const sharedLoading = caregiverView.loading

  return (
    <div className="caregivers-page">
      <div className="medications-page-heading"><div><span className="dashboard-eyebrow">CONSENT AND SHARED ACCESS</span><h2>Caregiver connections</h2><p>Invite someone you trust and choose which information they can view.</p></div></div>
      <div className="caregiver-safety-note"><ShieldCheck size={18} /><p>Sharing is read-only. Caregivers cannot edit medication details, change schedules, or record doses. Revoking consent removes access on the next request.</p></div>
      {error && <p className="dashboard-error" role="alert">{error}</p>}
      {notice && <p className="scanner-notice" role="status">{notice}</p>}

      <section className="dashboard-panel caregiver-invite-panel"><div className="dashboard-panel-heading"><div><span className="panel-eyebrow">PATIENT ACCESS</span><h2>Invite a caregiver</h2></div><UserRound size={18} /></div>
        <form className="caregiver-invite-form" onSubmit={invite}>
          <label className="medication-field">Caregiver email<input type="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="caregiver@example.com" /></label>
          <fieldset className="caregiver-consent-fieldset"><legend>Choose what to share <span>At least one item is required</span></legend>
            <label><input type="checkbox" checked={scopes.shareMedications} onChange={(event) => setScopes((current) => ({ ...current, shareMedications: event.target.checked }))} />Medication names and strengths</label>
            <label><input type="checkbox" checked={scopes.shareSchedules} onChange={(event) => setScopes((current) => ({ ...current, shareSchedules: event.target.checked }))} />Schedule frequency, times, timezone, and effective dates</label>
            <label><input type="checkbox" checked={scopes.shareDoseStatus} onChange={(event) => setScopes((current) => ({ ...current, shareDoseStatus: event.target.checked }))} />Dose dates, times, and recorded status</label>
          </fieldset>
          <button className="medication-primary-button" type="submit" disabled={Boolean(busyId)}><Link2 size={15} />{busyId === 'new-invite' ? 'Creating…' : 'Create in-app invitation'}</button>
          <p className="caregiver-email-note">MediCare does not send email from this page. The invited person must have an account and sign in with the matching email address. Do not share access with someone without their knowledge.</p>
        </form>
      </section>

      <div className="caregiver-columns">
        <section className="dashboard-panel"><div className="dashboard-panel-heading"><div><span className="panel-eyebrow">YOUR CONSENT RECORDS</span><h2>Invitations and access</h2></div><button type="button" className="schedule-refresh-button" onClick={refresh} disabled={loading} aria-label="Refresh caregiver connections"><RefreshCw size={15} />{loading ? 'Refreshing…' : 'Refresh'}</button></div>
          {loading ? <div className="medications-loading"><LoaderCircle size={18} className="medications-spinner" />Loading connections…</div> : connections.patientConnections.length === 0 ? <div className="caregiver-empty"><UserRound size={20} /><h3>No caregiver access yet</h3><p>When you create an invitation, its status will appear here.</p></div> : <ul className="caregiver-connection-list">{connections.patientConnections.map((connection) => <li key={connection.id}><div className="caregiver-connection-heading"><div><strong>{connection.email}</strong><span className={`caregiver-status is-${connection.status}`}>{connection.status}</span></div>{['pending', 'accepted'].includes(connection.status) && <button type="button" className="caregiver-revoke-button" onClick={() => revoke(connection)} disabled={busyId === connection.id}>{busyId === connection.id ? 'Updating…' : 'Revoke'}</button>}</div><ScopeList connection={connection} /></li>)}</ul>}
        </section>

        <section className="dashboard-panel"><div className="dashboard-panel-heading"><div><span className="panel-eyebrow">INVITATIONS TO YOU</span><h2>Caregiver inbox</h2></div></div>
          {loading ? <div className="medications-loading"><LoaderCircle size={18} className="medications-spinner" />Loading invitations…</div> : connections.caregiverInvitations.filter((item) => item.status === 'pending').length === 0 ? <div className="caregiver-empty"><UserRound size={20} /><h3>No pending invitations</h3><p>Invitations sent to your signed-in email will appear here.</p></div> : <ul className="caregiver-connection-list">{connections.caregiverInvitations.filter((item) => item.status === 'pending').map((invitation) => <li key={invitation.id}><div className="caregiver-connection-heading"><strong>{invitation.patient_name} invited you</strong><span className="caregiver-status is-pending">Pending</span></div><ScopeList connection={invitation} /><div className="caregiver-response-actions"><button type="button" className="medication-primary-button" disabled={busyId === invitation.id} onClick={() => respond(invitation, 'accept')}><Check size={14} />Accept</button><button type="button" className="medication-secondary-button" disabled={busyId === invitation.id} onClick={() => respond(invitation, 'decline')}><X size={14} />Decline</button></div></li>)}</ul>}
          {connections.caregiverInvitations.some((item) => item.status === 'accepted') && <div className="caregiver-accepted-list"><h3>Accepted connections</h3>{connections.caregiverInvitations.filter((item) => item.status === 'accepted').map((connection) => <article key={connection.id}><strong>{connection.patient_name}</strong><ScopeList connection={connection} /><button type="button" className="caregiver-view-button" onClick={() => openCaregiverView(connection)}><Eye size={14} />Open read-only view</button></article>)}</div>}
        </section>
      </div>

      {selectedConnection && <section className="dashboard-panel caregiver-shared-panel"><div className="dashboard-panel-heading"><div><span className="panel-eyebrow">AUTHORIZED READ-ONLY VIEW</span><h2>{sharedData?.patient_name ?? 'Caregiver view'}</h2></div><span className="caregiver-status is-accepted">Accepted</span></div>
        <div className="caregiver-date-range"><label className="schedule-date-field">From<input type="date" value={range.startDate} onChange={(event) => setRange((current) => ({ ...current, startDate: event.target.value }))} /></label><label className="schedule-date-field">Through<input type="date" value={range.endDate} onChange={(event) => setRange((current) => ({ ...current, endDate: event.target.value }))} /></label><button className="schedule-refresh-button" type="button" onClick={() => openCaregiverView(selectedConnection)} disabled={sharedLoading}>Refresh</button></div>
        {sharedLoading ? <div className="medications-loading">Loading authorized information…</div> : sharedData && <div className="caregiver-data-grid">
          {selectedConnection.share_medications && <article><h3>Medications</h3>{sharedData.medications.length ? <ul>{sharedData.medications.map((item, index) => <li key={`${item.name}-${index}`}>{item.name}{item.strength ? ` · ${item.strength}` : ''}</li>)}</ul> : <p>No active medication information is available.</p>}</article>}
          {selectedConnection.share_schedules && <article><h3>Schedules</h3>{sharedData.schedules.length ? <ul>{sharedData.schedules.map((item, index) => <li key={`${item.medication_name}-${item.effective_start_date}-${index}`}><strong>{item.medication_name}</strong><span>{item.frequency} · {item.scheduled_times.length ? item.scheduled_times.join(', ') : 'No scheduled times'} · {item.timezone}</span><small>{item.effective_start_date}{item.effective_end_date ? ` – ${item.effective_end_date}` : ' onward'}</small></li>)}</ul> : <p>No schedule information is available.</p>}</article>}
          {selectedConnection.share_dose_status && <article><h3>Dose history</h3><p className="caregiver-data-caption">Showing {range.startDate} through {range.endDate}.</p>{sharedData.doses.length ? <ul>{sharedData.doses.map((item, index) => <li key={`${item.medication_name}-${item.scheduled_local_date}-${item.scheduled_local_time}-${index}`}><strong>{item.medication_name}</strong><span>{item.scheduled_local_date} · {item.scheduled_local_time} · {item.status}</span></li>)}</ul> : <p>No dose records in this range.</p>}</article>}
        </div>}
      </section>}
    </div>
  )
}
