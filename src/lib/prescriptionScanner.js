export const MAX_PRESCRIPTION_FILE_BYTES = 10 * 1024 * 1024
const ACCEPTED_TYPES_BY_EXTENSION = Object.freeze({
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  pdf: 'application/pdf',
})

export function validatePrescriptionFile(file) {
  if (!file) return 'Choose a prescription image or PDF to continue.'
  const extension = file.name?.split('.').pop()?.toLowerCase()
  if (!ACCEPTED_TYPES_BY_EXTENSION[extension] || ACCEPTED_TYPES_BY_EXTENSION[extension] !== file.type) return 'Choose a JPEG, PNG, WebP image, or PDF file.'
  if (!Number.isFinite(file.size) || file.size <= 0) return 'The selected file is empty or unreadable.'
  if (file.size > MAX_PRESCRIPTION_FILE_BYTES) return 'The selected file exceeds the 10 MB limit.'
  return null
}

export function prescriptionReviewMessage(extraction) {
  if (!extraction) return 'Text extraction is not configured in this prototype. Review the document preview and enter every medication detail manually.'
  if (extraction.error || !extraction.text?.trim()) return 'Text could not be extracted reliably. Review the original document and enter every medication detail manually.'
  return 'Review all extracted text against the original document before entering medication details.'
}
