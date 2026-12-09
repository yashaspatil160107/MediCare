import assert from 'node:assert/strict'
import test from 'node:test'
import { MAX_PRESCRIPTION_FILE_BYTES, prescriptionReviewMessage, validatePrescriptionFile } from './prescriptionScanner.js'

test('prescription file validation permits supported image and PDF types within the limit', () => {
  assert.equal(validatePrescriptionFile({ name: 'label.png', type: 'image/png', size: 1024 }), null)
  assert.equal(validatePrescriptionFile({ name: 'label.pdf', type: 'application/pdf', size: MAX_PRESCRIPTION_FILE_BYTES }), null)
})

test('prescription file validation rejects unsupported, mismatched, empty, and oversized files', () => {
  assert.match(validatePrescriptionFile({ name: 'file.exe', type: 'application/pdf', size: 12 }), /JPEG, PNG/)
  assert.match(validatePrescriptionFile({ name: 'file.png', type: 'application/pdf', size: 12 }), /JPEG, PNG/)
  assert.match(validatePrescriptionFile({ name: 'file.png', type: 'image/png', size: 0 }), /empty/)
  assert.match(validatePrescriptionFile({ name: 'file.png', type: 'image/png', size: MAX_PRESCRIPTION_FILE_BYTES + 1 }), /10 MB/)
})

test('scanner fallback never claims extraction and directs manual verification', () => {
  assert.match(prescriptionReviewMessage(), /not configured/)
  assert.match(prescriptionReviewMessage({ error: new Error('decode') }), /could not be extracted reliably/)
  assert.match(prescriptionReviewMessage({ text: 'Medication: example' }), /against the original/)
})
