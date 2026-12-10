import { Archive, ArrowLeft, CalendarDays, Clock3, FileText, LoaderCircle, Pencil, Pill, Plus, RotateCcw, X } from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import MedicationForm from '../components/medications/MedicationForm.jsx'
import { archiveMedication, listArchivedMedications, listMedications, restoreMedication, saveMedicationWithSchedule, updateMedication } from '../lib/medications.js'
import { persistMedicationChanges } from '../lib/medicationSaveFlow.js'
import { notifyDashboardDataChanged } from '../lib/dashboardData.js'

function MedicationDialog({ title, onClose, children, wide = false }) {
  const titleId = useId()
  const dialogRef = useRef(null)
  const closeButtonRef = useRef(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    const previousFocus = document.activeElement
    const previousBodyOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeButtonRef.current?.focus()

    function onKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        onCloseRef.current()
        return
      }
      if (event.key !== 'Tab' || !dialogRef.current) return

      const focusableItems = dialogRef.current.querySelectorAll(
        'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
      )
      const firstItem = focusableItems[0]
      const lastItem = focusableItems[focusableItems.length - 1]
      if (!firstItem || !lastItem) {
        event.preventDefault()
        dialogRef.current.focus()
      } else if (event.shiftKey && document.activeElement === firstItem) {
        event.preventDefault()
        lastItem.focus()
      } else if (!event.shiftKey && document.activeElement === lastItem) {
        event.preventDefault()
        firstItem.focus()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousBodyOverflow
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus()
    }
  }, [])
  return <div className="medication-dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><section ref={dialogRef} tabIndex={-1} className={`medication-dialog${wide ? ' medication-dialog-wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={titleId}><header className="medication-dialog-heading"><div><span className="panel-eyebrow">MY MEDICATIONS</span><h2 id={titleId}>{title}</h2></div><button ref={closeButtonRef} type="button" className="medication-icon-button" aria-label="Close dialog" onClick={onClose}><X size={18} /></button></header>{children}</section></div>
}

function MedicationDetails({ medication }) {
  const details = [
    ['Strength', medication.strength],
    ['Dosage instructions', medication.dosage_instructions],
    ['Dosage form', medication.dosage_form || 'Not provided'],
    ['Frequency', medication.frequency],
    ['Start date', medication.start_date],
    ['End date', medication.end_date || 'No end date provided'],
    ['Scheduled times', medication.scheduled_times?.length ? medication.scheduled_times.join(', ') : 'No times provided'],
    ['Notes', medication.notes || 'No notes'],
  ]
  return <dl className="medication-detail-list">{details.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
}

export default function MedicationsPage() {
  const [medications, setMedications] = useState([])
  const [archivedMedications, setArchivedMedications] = useState([])
  const [view, setView] = useState('active')
  const [loading, setLoading] = useState(true)
  const [pageError, setPageError] = useState('')
  const [notice, setNotice] = useState('')
  const [dialog, setDialog] = useState(null)
  const [busyMedicationId, setBusyMedicationId] = useState('')
  const medicationActionLock = useRef(false)

  const refresh = useCallback(async () => {
    setLoading(true)
    setPageError('')
    try {
      const [activeRows, archivedRows] = await Promise.all([listMedications(), listArchivedMedications()])
      setMedications(activeRows)
      setArchivedMedications(archivedRows)
    }
    catch (error) { setPageError(error.message || 'We could not load medications. Please try again.') }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { refresh() }, [refresh])

  async function saveMedication(values) {
    const { scheduleSetup, ...medicationValues } = values
    const isEditing = dialog.type === 'edit'
    const result = await persistMedicationChanges({
      medicationId: isEditing ? dialog.medication.id : null,
      medicationValues,
      scheduleSetup,
      saveWithSchedule: saveMedicationWithSchedule,
      updateDetails: updateMedication,
    })
    notifyDashboardDataChanged()
    if (result.savedWithSchedule) {
      setNotice(`${dialog.type === 'edit' ? 'Medication details updated.' : 'Medication added.'} Confirmed schedule version saved.`)
    } else {
      setNotice('Medication details updated.')
    }
    setDialog(null)
    await refresh()
  }

  async function archiveActiveMedication(medication) {
    if (medicationActionLock.current) return
    medicationActionLock.current = true
    setBusyMedicationId(medication.id)
    setDialog(null)
    setPageError('')
    try {
      await archiveMedication(medication.id)
      notifyDashboardDataChanged()
      setNotice('Medication archived. You can restore it from Archived Medications.')
      await refresh()
    } catch (error) {
      setPageError(error.message || 'This medication could not be archived.')
    } finally {
      medicationActionLock.current = false
      setBusyMedicationId('')
    }
  }

  async function restoreArchivedMedication(medication) {
    if (medicationActionLock.current) return
    medicationActionLock.current = true
    setBusyMedicationId(medication.id)
    setPageError('')
    setNotice('')
    try {
      await restoreMedication(medication.id)
      notifyDashboardDataChanged()
      setNotice('Medication restored to Active Medications. Review its saved schedule and timezone before generating any new doses.')
      await refresh()
    } catch (error) {
      setPageError(error.message || 'This medication could not be restored.')
    } finally {
      medicationActionLock.current = false
      setBusyMedicationId('')
    }
  }

  return (
    <div className="medications-page">
      <div className="medications-page-heading"><div><span className="dashboard-eyebrow">YOUR MEDICATION LIST</span><h2>My Medications</h2><p>Keep the medication details you choose to save together in one place.</p></div>{view === 'active' && <button className="medication-primary-button add-medication-button" type="button" onClick={() => { setNotice(''); setDialog({ type: 'add' }) }}><Plus size={16} /> Add medication</button>}</div>
      <div className="medication-list-tabs" role="group" aria-label="Medication list">
        <button type="button" className={view === 'active' ? 'is-active' : ''} aria-pressed={view === 'active'} onClick={() => { setView('active'); setNotice(''); setPageError('') }}><Pill size={16} />Active Medications <span>{medications.length}</span></button>
        <button type="button" className={view === 'archived' ? 'is-active' : ''} aria-pressed={view === 'archived'} onClick={() => { setView('archived'); setNotice(''); setPageError('') }}><Archive size={16} />Archived Medications <span>{archivedMedications.length}</span></button>
      </div>
      {view === 'archived' && <p className="medication-restore-note" role="note">Permanent deletion is temporarily unavailable. Archived medication details and dose history remain saved.</p>}
      {pageError && <div className="dashboard-error" role="alert">{pageError}<button type="button" onClick={refresh}>Try again</button></div>}
      {notice && <p className="medication-notice" role="status">{notice}<button className="medication-notice-close" aria-label="Dismiss message" type="button" onClick={() => setNotice('')}><X size={14} /></button></p>}
      {loading ? <div className="medications-loading" role="status"><LoaderCircle size={20} className="medications-spinner" /> Loading your medications…</div> : view === 'active' ? medications.length === 0 ? (
        <section className="medications-empty-card"><span className="medications-empty-icon"><Pill size={25} /></span><h3>No medications added yet</h3><p>Medication details you add will be listed here. Only you can access the records saved to your account.</p><button className="medication-primary-button" type="button" onClick={() => { setNotice(''); setDialog({ type: 'add' }) }}><Plus size={16} /> Add medication</button></section>
      ) : (
        <section className="medication-list" aria-label="Active medications">{medications.map((medication) => <article className="medication-card" key={medication.id}><div className="medication-card-main"><span className="medication-card-icon"><Pill size={20} /></span><div className="medication-card-copy"><h3>{medication.name}</h3><p className="medication-strength">{medication.strength}{medication.dosage_form ? ` · ${medication.dosage_form}` : ''}</p><p className="medication-instructions">{medication.dosage_instructions}</p><div className="medication-meta"><span><Clock3 size={14} />{medication.frequency}</span><span><CalendarDays size={14} />From {medication.start_date}{medication.end_date ? ` · until ${medication.end_date}` : ''}</span>{medication.scheduled_times?.length > 0 && <span><Clock3 size={14} />{medication.scheduled_times.join(', ')}</span>}</div></div></div><div className="medication-card-actions"><button type="button" onClick={() => setDialog({ type: 'details', medication })}><FileText size={15} /> Details</button><button type="button" onClick={() => setDialog({ type: 'edit', medication })}><Pencil size={15} /> Edit</button><button className="medication-delete-action" type="button" onClick={() => setDialog({ type: 'archive', medication })}><Archive size={15} /> Archive</button></div></article>)}</section>
      ) : archivedMedications.length === 0 ? (
        <section className="medications-empty-card"><span className="medications-empty-icon"><Archive size={25} /></span><h3>No archived medications</h3><p>Medications you archive will stay available here. Restoring one will not generate doses automatically.</p></section>
      ) : (
        <section className="medication-list" aria-label="Archived medications">{archivedMedications.map((medication) => <article className="medication-card is-archived" key={medication.id}><div className="medication-card-main"><span className="medication-card-icon"><Archive size={20} /></span><div className="medication-card-copy"><div className="medication-archived-title"><h3>{medication.name}</h3><span className="medication-archived-badge">Archived</span></div><p className="medication-strength">{medication.strength}{medication.dosage_form ? ` · ${medication.dosage_form}` : ''}</p><p className="medication-instructions">{medication.dosage_instructions}</p><div className="medication-meta"><span><Clock3 size={14} />{medication.frequency}</span><span><CalendarDays size={14} />From {medication.start_date}{medication.end_date ? ` · until ${medication.end_date}` : ''}</span><span>Archived {medication.archived_at ? new Date(medication.archived_at).toLocaleDateString() : 'date unavailable'}</span></div><p className="medication-restore-note">Dose history remains attached. Restoring does not reactivate old schedules or generate doses.</p></div></div><div className="medication-card-actions"><button type="button" onClick={() => restoreArchivedMedication(medication)} disabled={Boolean(busyMedicationId)}><RotateCcw size={15} />{busyMedicationId === medication.id ? 'Restoring…' : 'Restore'}</button></div></article>)}</section>
      )}
      <Link className="medications-back-link" to="/dashboard"><ArrowLeft size={14} /> Back to overview</Link>
      {dialog?.type === 'add' && <MedicationDialog title="Add medication" onClose={() => setDialog(null)} wide><MedicationForm onSubmit={saveMedication} onCancel={() => setDialog(null)} /></MedicationDialog>}
      {dialog?.type === 'edit' && <MedicationDialog title="Edit medication" onClose={() => setDialog(null)} wide><MedicationForm medication={dialog.medication} onSubmit={saveMedication} onCancel={() => setDialog(null)} /></MedicationDialog>}
      {dialog?.type === 'details' && <MedicationDialog title={dialog.medication.name} onClose={() => setDialog(null)}><MedicationDetails medication={dialog.medication} /></MedicationDialog>}
      {dialog?.type === 'archive' && <MedicationDialog title="Archive medication?" onClose={() => setDialog(null)}><div className="medication-delete-confirm"><p><strong>{dialog.medication.name}</strong> will leave your active list but remain available in Archived Medications. Its details and dose history stay saved.</p><div className="medication-form-actions"><button className="medication-secondary-button" type="button" onClick={() => setDialog(null)}>Cancel</button><button className="medication-danger-button" type="button" onClick={() => archiveActiveMedication(dialog.medication)}>Archive medication</button></div></div></MedicationDialog>}
    </div>
  )
}
