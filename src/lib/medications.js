import { supabase } from './supabase.js'
import { saveMedicationWithScheduleWithClient } from './medicationSchedules.js'

const columns = 'id, name, strength, dosage_instructions, dosage_form, frequency, scheduled_times, start_date, end_date, notes, created_at, updated_at'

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
