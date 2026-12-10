import { supabase } from './supabase.js'
import { saveMedicationWithScheduleWithClient } from './medicationSchedules.js'

const columns = 'id, user_id, name, strength, dosage_instructions, dosage_form, frequency, scheduled_times, start_date, end_date, notes, archived_at, created_at, updated_at'

async function getCurrentUserId(client = supabase) {
  if (!client) throw new Error('Medication storage is not configured. Check the Supabase environment settings.')
  const { data, error } = await client.auth.getUser()
  if (error || !data.user) throw new Error('Your session has expired. Please sign in again.')
  return data.user.id
}

function handleQueryError(error) {
  if (error?.code === '42P01' || error?.code === 'PGRST205' || /relation .*medications.* does not exist|could not find the table .*medications/i.test(error?.message ?? '')) {
    throw new Error('Medication storage is not set up yet. An administrator must run the SQL migration in supabase/migrations/001_create_medications.sql.')
  }
  if (error?.code === '42501' || error?.code === 'PGRST301') {
    throw new Error('You do not have access to this medication record. Refresh your session and try again.')
  }
  throw new Error('We could not save or load medications right now. Please try again.')
}

export async function listMedications() {
  const userId = await getCurrentUserId()
  const { data, error } = await supabase.from('medications').select(columns).eq('user_id', userId).is('archived_at', null).order('created_at', { ascending: false })
  if (error) handleQueryError(error)
  return data ?? []
}

export async function listArchivedMedications() {
  return listArchivedMedicationsWithClient(supabase)
}

export async function listArchivedMedicationsWithClient(client) {
  const userId = await getCurrentUserId(client)
  const { data, error } = await client.from('medications').select(columns)
    .eq('user_id', userId)
    .not('archived_at', 'is', null)
    .order('archived_at', { ascending: false })
  if (error) handleQueryError(error)
  const archivedRows = data ?? []
  if (archivedRows.length === 0) return []

  const archivedWithHistoryCounts = await Promise.all(archivedRows.map(async (medication) => {
    const { count, error: doseError } = await client.from('medication_doses')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('medication_id', medication.id)
    if (doseError) {
      const historyError = new Error('Archived medications could not be checked for dose history. Try again before managing permanent deletion.')
      historyError.code = 'ARCHIVED_DOSE_HISTORY_READ_FAILED'
      historyError.cause = doseError
      throw historyError
    }
    return { ...medication, dose_history_count: count ?? 0 }
  }))
  return archivedWithHistoryCounts
}

export async function countMedications() {
  const userId = await getCurrentUserId()
  const { count, error } = await supabase.from('medications').select('id', { count: 'exact', head: true }).eq('user_id', userId).is('archived_at', null)
  if (error) handleQueryError(error)
  return count ?? 0
}

export async function updateMedication(id, values) {
  return updateMedicationWithClient(supabase, id, values)
}

export async function updateMedicationWithClient(client, id, values) {
  const userId = await getCurrentUserId(client)
  const editableDetails = ['name', 'strength', 'dosage_instructions', 'dosage_form', 'notes']
  const safeValues = Object.fromEntries(editableDetails.filter((field) => Object.hasOwn(values, field)).map((field) => [field, values[field]]))
  if (Object.keys(safeValues).length === 0) throw new Error('No non-schedule medication details were provided.')
  const { data, error } = await client.from('medications').update(safeValues).eq('id', id).eq('user_id', userId).is('archived_at', null).select(columns).single()
  if (error) handleQueryError(error)
  return data
}

export async function saveMedicationWithSchedule(medicationId, medicationValues, scheduleSetup) {
  if (!supabase) throw new Error('Medication storage is not configured. Check the Supabase environment settings.')
  return saveMedicationWithScheduleWithClient(supabase, { medicationId, medicationValues, scheduleSetup })
}

export async function archiveMedication(id) {
  return archiveMedicationWithClient(supabase, id)
}

export async function archiveMedicationWithClient(client, id, archivedAt = new Date().toISOString()) {
  const userId = await getCurrentUserId(client)
  const { data, error } = await client.from('medications')
    .update({ archived_at: archivedAt })
    .eq('id', id)
    .eq('user_id', userId)
    .is('archived_at', null)
    .select('id')
    .maybeSingle()
  if (error) handleQueryError(error)
  if (!data?.id) {
    const archiveError = new Error('This medication was not archived. It may already be archived or unavailable. Refresh the list and try again.')
    archiveError.code = 'MEDICATION_ARCHIVE_NOT_CONFIRMED'
    throw archiveError
  }
  return data
}

export async function restoreMedication(id) {
  return restoreMedicationWithClient(supabase, id)
}

export async function restoreMedicationWithClient(client, id) {
  const userId = await getCurrentUserId(client)
  const { data, error } = await client.from('medications')
    .update({ archived_at: null })
    .eq('id', id)
    .eq('user_id', userId)
    .not('archived_at', 'is', null)
    .select(columns)
    .maybeSingle()
  if (error) handleQueryError(error)
  if (!data?.id) {
    const restoreError = new Error('This medication was not restored. It may already be active or unavailable. Refresh the list and try again.')
    restoreError.code = 'MEDICATION_RESTORE_NOT_CONFIRMED'
    throw restoreError
  }
  return data
}

export async function permanentlyDeleteArchivedMedication(id) {
  return permanentlyDeleteArchivedMedicationWithClient(supabase, id)
}

export async function permanentlyDeleteArchivedMedicationWithClient(client, id) {
  const userId = await getCurrentUserId(client)
  const { data, error } = await client.rpc('permanently_delete_archived_medication', { p_medication_id: id })
  if (error?.code === '23503' && /dose history/i.test(error.message ?? '')) {
    const historyError = new Error('This medication has dose history, so it cannot be permanently deleted. It remains archived to preserve your records.')
    historyError.code = 'MEDICATION_HAS_DOSE_HISTORY'
    historyError.cause = error
    throw historyError
  }
  if (error?.code === 'P0002') {
    const unavailableError = new Error('This archived medication is unavailable. Refresh the list and try again.')
    unavailableError.code = 'ARCHIVED_MEDICATION_NOT_FOUND'
    unavailableError.cause = error
    throw unavailableError
  }
  if (error) {
    const deleteError = new Error('This medication could not be permanently deleted. Please try again.')
    deleteError.code = 'MEDICATION_DELETE_FAILED'
    deleteError.cause = error
    throw deleteError
  }
  if (!data?.deleted || data.user_id !== userId || data.id !== id) {
    const deleteError = new Error('The database did not confirm deletion of this archived medication.')
    deleteError.code = 'MEDICATION_DELETE_NOT_CONFIRMED'
    throw deleteError
  }
  return data
}
