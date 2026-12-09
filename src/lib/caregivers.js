import { supabase } from './supabase.js'
import { getAuthenticatedUserId, setupError } from './phase6Setup.js'
import { validateGenerationRange } from './scheduleGeneration.js'

function mapCaregiverError(error) {
  if (error?.code === '28000') return setupError('CAREGIVER_AUTH_REQUIRED', 'Sign in with the verified email address this invitation was sent to.')
  if (error?.code === 'P0002') return setupError('CAREGIVER_RECORD_UNAVAILABLE', 'This invitation or connection is no longer available.')
  if (error?.code === '42501') return setupError('CAREGIVER_ACCESS_DENIED', 'The patient has not authorized access to this information.')
  if (error?.code === '23505') return setupError('CAREGIVER_DUPLICATE', 'An active invitation or caregiver connection already exists for this email.')
  if (error?.code === '22023') return setupError('CAREGIVER_INVALID_REQUEST', error.message || 'Review the caregiver information and try again.')
  return setupError('CAREGIVER_REQUEST_FAILED', 'Caregiver access could not be updated. Please try again.')
}

async function callAuthenticatedRpc(client, name, args = {}) {
  await getAuthenticatedUserId(client)
  const { data, error } = await client.rpc(name, args)
  if (error) throw mapCaregiverError(error)
  return data
}

export async function listCaregiverConnectionsWithClient(client) {
  const data = await callAuthenticatedRpc(client, 'list_caregiver_connections')
  return {
    patientConnections: Array.isArray(data?.patient_connections) ? data.patient_connections : [],
    caregiverInvitations: Array.isArray(data?.caregiver_invitations) ? data.caregiver_invitations : [],
  }
}

export async function createCaregiverInvitationWithClient(client, { email, shareMedications, shareSchedules, shareDoseStatus } = {}) {
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : ''
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) throw setupError('CAREGIVER_INVALID_EMAIL', 'Enter a valid caregiver email address.')
  if (!(shareMedications || shareSchedules || shareDoseStatus)) throw setupError('CAREGIVER_CONSENT_REQUIRED', 'Select at least one information category to share.')
  return callAuthenticatedRpc(client, 'create_caregiver_invitation', {
    p_invited_email: normalizedEmail,
    p_share_medications: Boolean(shareMedications),
    p_share_schedules: Boolean(shareSchedules),
    p_share_dose_status: Boolean(shareDoseStatus),
  })
}

export async function respondToCaregiverInvitationWithClient(client, invitationId, decision) {
  if (!invitationId || !['accept', 'decline'].includes(decision)) throw setupError('CAREGIVER_INVALID_DECISION', 'Choose whether to accept or decline this invitation.')
  return callAuthenticatedRpc(client, 'respond_to_caregiver_invitation', { p_invitation_id: invitationId, p_decision: decision })
}

export async function revokeCaregiverConnectionWithClient(client, connectionId) {
  if (!connectionId) throw setupError('CAREGIVER_INVALID_CONNECTION', 'Select an active caregiver connection.')
  return callAuthenticatedRpc(client, 'revoke_caregiver_connection', { p_connection_id: connectionId })
}

export async function getCaregiverSharedDataWithClient(client, connectionId, { startDate, endDate }) {
  if (!connectionId) throw setupError('CAREGIVER_INVALID_CONNECTION', 'Choose an accepted patient connection.')
  validateGenerationRange(startDate, endDate)
  return callAuthenticatedRpc(client, 'get_caregiver_shared_data', {
    p_connection_id: connectionId,
    p_start_date: startDate,
    p_end_date: endDate,
  })
}

function configuredClient() {
  if (!supabase) throw setupError('SUPABASE_NOT_CONFIGURED', 'Supabase is not configured.')
  return supabase
}

export const listCaregiverConnections = () => listCaregiverConnectionsWithClient(configuredClient())
export const createCaregiverInvitation = (values) => createCaregiverInvitationWithClient(configuredClient(), values)
export const respondToCaregiverInvitation = (id, decision) => respondToCaregiverInvitationWithClient(configuredClient(), id, decision)
export const revokeCaregiverConnection = (id) => revokeCaregiverConnectionWithClient(configuredClient(), id)
export const getCaregiverSharedData = (id, range) => getCaregiverSharedDataWithClient(configuredClient(), id, range)
