import { useEffect, useState } from 'react'
import { FileText, ShieldCheck, UploadCloud } from 'lucide-react'
import { Link } from 'react-router-dom'
import MedicationForm from '../components/medications/MedicationForm.jsx'
import { saveMedicationWithSchedule } from '../lib/medications.js'
import { persistMedicationChanges } from '../lib/medicationSaveFlow.js'
import { prescriptionReviewMessage, validatePrescriptionFile } from '../lib/prescriptionScanner.js'
import { notifyDashboardDataChanged } from '../lib/dashboardData.js'

export default function PrescriptionScannerPage() {
  const [file, setFile] = useState(null)
  const [fileError, setFileError] = useState('')
  const [previewUrl, setPreviewUrl] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    if (!file) { setPreviewUrl(''); return undefined }
    const url = URL.createObjectURL(file)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  function chooseFile(nextFile) {
    setNotice('')
    const message = validatePrescriptionFile(nextFile)
    if (message) { setFile(null); setFileError(message); return }
    setFileError('')
    setFile(nextFile)
  }

  async function saveReviewedMedication(values) {
    const { scheduleSetup, ...medicationValues } = values
    await persistMedicationChanges({
      medicationId: null,
      medicationValues,
      scheduleSetup,
      saveWithSchedule: saveMedicationWithSchedule,
      updateDetails: async () => { throw new Error('A new medication must use the confirmed schedule save flow.') },
    })
    notifyDashboardDataChanged()
    setNotice('Medication saved after your review and schedule confirmation. The uploaded file was not sent to storage.')
    setFile(null)
  }

  return (
    <div className="scanner-page">
      <div className="medications-page-heading">
        <div><span className="dashboard-eyebrow">PRIVATE DOCUMENT REVIEW</span><h2>Prescription scanner</h2><p>Review a local document, then enter and confirm the details yourself.</p></div>
        <Link className="medication-secondary-button" to="/dashboard/medications">My medications</Link>
      </div>
      {notice && <p className="scanner-notice" role="status">{notice}</p>}
      <section className="scanner-privacy-note"><ShieldCheck size={18} /><p><strong>Your file stays in this browser.</strong> MediCare does not upload or store it. The file remains in browser memory for preview until you leave or clear this page. OCR is not configured, so no text is extracted automatically.</p></section>
      <section className="scanner-upload-card" aria-labelledby="scanner-upload-title">
        <div className="scanner-upload-copy"><span className="scanner-icon"><UploadCloud size={20} /></span><div><h3 id="scanner-upload-title">Choose a prescription</h3><p>JPEG, PNG, WebP, or PDF · up to 10 MB</p></div></div>
        <label className="scanner-file-button">Browse files<input aria-label="Prescription image or PDF" type="file" accept="image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf" onChange={(event) => { chooseFile(event.target.files?.[0] ?? null); event.currentTarget.value = '' }} /></label>
        {fileError && <p className="dashboard-error" role="alert">{fileError}</p>}
      </section>
      {file && <>
        <section className="scanner-review-grid">
          <article className="dashboard-panel scanner-preview-panel"><div className="dashboard-panel-heading"><div><span className="panel-eyebrow">LOCAL PREVIEW</span><h2>{file.name}</h2></div><FileText size={18} /></div>
            {file.type === 'application/pdf' ? <iframe className="scanner-pdf-preview" src={previewUrl} title={`Preview of ${file.name}`} /> : <img className="scanner-image-preview" src={previewUrl} alt={`Local preview of ${file.name}`} />}
          </article>
          <aside className="scanner-review-note"><span className="dashboard-eyebrow">MANUAL REVIEW REQUIRED</span><p>{prescriptionReviewMessage()}</p><p>Compare each field with the original prescription. If a frequency or time is unclear, do not guess; ask your pharmacist or prescriber.</p><p className="scanner-disclaimer">OCR is an assistance tool, not a medical authority. This prototype does not perform OCR. Verify every detail against the original and consult a pharmacist or prescriber when uncertain.</p></aside>
        </section>
        <section className="dashboard-panel scanner-form-panel"><div className="dashboard-panel-heading"><div><span className="panel-eyebrow">REVIEW BEFORE SAVING</span><h2>Enter medication details</h2></div></div><MedicationForm onSubmit={saveReviewedMedication} onCancel={() => setFile(null)} /></section>
      </>}
    </div>
  )
}
