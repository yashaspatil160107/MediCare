import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { getScheduleConfirmationKey, normalizeScheduleDefiningData, prepareConfirmedMedicationSubmission } from '../../lib/scheduleConfirmation.js'

const frequencyOptions = ['Once daily', 'Twice daily', 'Three times daily', 'Four times daily', 'As needed', 'Other']

function toFormValues(medication) {
  if (!medication) return { name: '', strength: '', dosage_instructions: '', dosage_form: '', frequency: '', start_date: '', end_date: '', scheduled_times: [], notes: '' }
  const knownFrequency = frequencyOptions.includes(medication.frequency)
  return {
    name: medication.name ?? '',
    strength: medication.strength ?? '',
    dosage_instructions: medication.dosage_instructions ?? '',
    dosage_form: medication.dosage_form ?? '',
    frequency: knownFrequency ? medication.frequency : medication.frequency ? 'Other' : '',
    start_date: medication.start_date ?? '',
    end_date: medication.end_date ?? '',
    scheduled_times: (medication.scheduled_times ?? []).map((time) => typeof time === 'string' ? time.slice(0, 5) : time),
    notes: medication.notes ?? '',
  }
}

export default function MedicationForm({ medication, onSubmit, onCancel }) {
  const [values, setValues] = useState(() => toFormValues(medication))
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [otherFrequency, setOtherFrequency] = useState(() => medication?.frequency && !frequencyOptions.includes(medication.frequency) ? medication.frequency : '')
  const [scheduleClassification, setScheduleClassification] = useState('')
  const [confirmedScheduleKey, setConfirmedScheduleKey] = useState(null)
  const [effectiveStartDate, setEffectiveStartDate] = useState(medication?.start_date ?? '')
  const [effectiveEndDate, setEffectiveEndDate] = useState('')

  let currentNormalizedSchedule = null
  let scheduleNormalizationError = null
  if (scheduleClassification) {
    try {
      if (values.frequency === 'Other' && scheduleClassification === 'recognized_schedule') {
        throw new Error('A free-text frequency needs confirmation before it can be treated as a recognized schedule.')
      }
      currentNormalizedSchedule = normalizeScheduleDefiningData({
        frequency: values.frequency === 'Other' ? otherFrequency : values.frequency,
        scheduledTimes: values.scheduled_times,
        classification: scheduleClassification,
        startDate: values.start_date,
        endDate: values.end_date,
        effectiveStartDate: effectiveStartDate || values.start_date,
        effectiveEndDate,
        dosageInstructions: values.dosage_instructions,
      })
    } catch (normalizationError) {
      scheduleNormalizationError = normalizationError
    }
  }
  const currentScheduleKey = currentNormalizedSchedule ? getScheduleConfirmationKey(currentNormalizedSchedule) : null
  const scheduleConfirmed = Boolean(currentScheduleKey && confirmedScheduleKey === currentScheduleKey)

  function setField(field, value) {
    setValues((current) => ({ ...current, [field]: value }))
    if (field === 'start_date') setEffectiveStartDate(value)
  }

  function setTime(index, value) {
    setValues((current) => ({ ...current, scheduled_times: current.scheduled_times.map((time, i) => i === index ? value : time) }))
  }

  function validate() {
    if (!values.name.trim() || !values.strength.trim() || !values.dosage_instructions.trim() || !values.frequency || !values.start_date) {
      return 'Complete all required fields to continue.'
    }
    if (values.frequency === 'Other' && !otherFrequency.trim()) return 'Enter the medication frequency.'
    if (values.end_date && values.end_date < values.start_date) return 'End date must be on or after the start date.'
    if (values.scheduled_times.some((time) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) return 'Enter a valid time for each scheduled time.'
    if (new Set(values.scheduled_times).size !== values.scheduled_times.length) return 'Scheduled times must be unique.'
    const frequencyValue = values.frequency === 'Other' ? otherFrequency.trim() : values.frequency
    const originalTimes = (medication?.scheduled_times ?? []).map((time) => typeof time === 'string' ? time.slice(0, 5) : time)
    const scheduleChanged = medication && (
      frequencyValue !== medication.frequency
      || JSON.stringify(values.scheduled_times) !== JSON.stringify(originalTimes)
      || values.start_date !== medication.start_date
      || (values.end_date || null) !== (medication.end_date || null)
    )
    if (!medication && !scheduleClassification) return 'Choose a schedule classification before adding this medication.'
    if (scheduleChanged && !scheduleClassification) return 'Choose how to classify the changed schedule before saving.'
    if (scheduleClassification) {
      if (scheduleNormalizationError) return scheduleNormalizationError.message
      if (!scheduleConfirmed) return 'Confirm the schedule classification and details before saving.'
    }
    return ''
  }

  async function handleSubmit(event) {
    event.preventDefault()
    const validationMessage = validate()
    if (validationMessage) { setError(validationMessage); return }
    setError('')
    setSaving(true)
    try {
      await onSubmit(prepareConfirmedMedicationSubmission({
        values,
        otherFrequency,
        scheduleClassification,
        effectiveStartDate: effectiveStartDate || values.start_date,
        effectiveEndDate,
        confirmedScheduleKey,
      }))
    } catch (submitError) {
      setError(submitError.message || 'We could not save this medication. Please try again.')
      setSaving(false)
    }
  }

  return (
    <form className="medication-form" onSubmit={handleSubmit} noValidate>
      {error && <p className="dashboard-error" role="alert">{error}</p>}
      <div className="medication-form-grid">
        <label className="medication-field medication-field-wide">Medication name *<input autoFocus required maxLength={120} value={values.name} onChange={(event) => setField('name', event.target.value)} placeholder="Name as shown on your medication" /></label>
        <label className="medication-field">Strength *<input required maxLength={80} value={values.strength} onChange={(event) => setField('strength', event.target.value)} placeholder="e.g. as prescribed" /></label>
        <label className="medication-field">Dosage form (optional)<select value={values.dosage_form} onChange={(event) => setField('dosage_form', event.target.value)}><option value="">Select a form</option><option>Tablet</option><option>Capsule</option><option>Liquid</option><option>Inhaler</option><option>Topical</option><option>Other</option></select></label>
        <label className="medication-field medication-field-wide">Dosage instructions *<input required maxLength={180} value={values.dosage_instructions} onChange={(event) => setField('dosage_instructions', event.target.value)} placeholder="Enter the instructions you were given" /></label>
        <label className="medication-field">Frequency *<select required value={values.frequency} onChange={(event) => setField('frequency', event.target.value)}><option value="">Select frequency</option>{frequencyOptions.map((option) => <option key={option}>{option}</option>)}</select></label>
        {values.frequency === 'Other' && <label className="medication-field">Frequency details *<input value={otherFrequency} onChange={(event) => setOtherFrequency(event.target.value)} maxLength={100} placeholder="Enter frequency" /></label>}
        <label className="medication-field">Start date *<input required type="date" value={values.start_date} onChange={(event) => setField('start_date', event.target.value)} /></label>
        <label className="medication-field">End date (optional)<input type="date" min={values.start_date || undefined} value={values.end_date} onChange={(event) => setField('end_date', event.target.value)} /></label>
      </div>
      <fieldset className="medication-times-fieldset">
        <legend>Scheduled times <span>(optional)</span></legend>
        {values.scheduled_times.length > 0 && <div className="medication-times-list">{values.scheduled_times.map((time, index) => <div className="medication-time-row" key={index}><label className="sr-only" htmlFor={`scheduled-time-${index}`}>Scheduled time {index + 1}</label><input id={`scheduled-time-${index}`} type="time" value={time} onChange={(event) => setTime(index, event.target.value)} /><button type="button" className="medication-icon-button danger-icon-button" aria-label={`Remove scheduled time ${index + 1}`} onClick={() => setValues((current) => ({ ...current, scheduled_times: current.scheduled_times.filter((_, i) => i !== index) }))}><Trash2 size={15} /></button></div>)}</div>}
        <button type="button" className="medication-add-time" onClick={() => setValues((current) => ({ ...current, scheduled_times: [...current.scheduled_times, ''] }))}><Plus size={15} /> Add a time</button>
      </fieldset>
      <fieldset className="medication-schedule-setup">
        <legend>Schedule version setup <span>{medication ? '(optional)' : '(required for new medications)'}</span></legend>
        <p>Medication frequency text is never converted into dose times. Add a version only after reviewing and confirming its classification.</p>
        <label className="medication-field">Schedule classification{!medication && ' *'}<select required={!medication} value={scheduleClassification} onChange={(event) => setScheduleClassification(event.target.value)}><option value="">{medication ? 'Do not create a schedule version yet' : 'Choose a classification before adding'}</option><option value="recognized_schedule">Confirmed scheduled routine</option><option value="as_needed">As needed</option><option value="needs_confirmation">Needs confirmation</option></select></label>
        {scheduleClassification && <>
          <div className="medication-form-grid schedule-effective-grid">
            <label className="medication-field">Effective start date *<input type="date" min={values.start_date || undefined} max={values.end_date || undefined} value={effectiveStartDate || values.start_date} onChange={(event) => setEffectiveStartDate(event.target.value)} /></label>
            <label className="medication-field">Effective end date (optional)<input type="date" min={effectiveStartDate || values.start_date || undefined} max={values.end_date || undefined} value={effectiveEndDate} onChange={(event) => setEffectiveEndDate(event.target.value)} /></label>
          </div>
          <label className="medication-schedule-confirm"><input type="checkbox" checked={scheduleConfirmed} disabled={!currentScheduleKey} onChange={(event) => setConfirmedScheduleKey(event.target.checked ? currentScheduleKey : null)} /> {scheduleClassification === 'recognized_schedule' ? 'I confirm the frequency and each scheduled time above match the instructions I was given.' : scheduleClassification === 'as_needed' ? 'I confirm this medication is classified as needed; no scheduled times will be saved for this version.' : 'I confirm this schedule needs clarification; no scheduled times will be saved for this version.'}</label>
        </>}
      </fieldset>
      <label className="medication-field">Notes (optional)<textarea rows="3" maxLength={1000} value={values.notes} onChange={(event) => setField('notes', event.target.value)} placeholder="Optional notes for your own reference" /></label>
      <p className="medication-form-note">Enter the medication details and instructions provided to you by your healthcare professional.</p>
      <div className="medication-form-actions"><button type="button" className="medication-secondary-button" onClick={onCancel} disabled={saving}>Cancel</button><button type="submit" className="medication-primary-button" disabled={saving}>{saving ? 'Saving…' : medication ? 'Save changes' : 'Add medication'}</button></div>
    </form>
  )
}
