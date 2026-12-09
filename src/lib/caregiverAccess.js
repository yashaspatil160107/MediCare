export const initialCaregiverViewState = Object.freeze({
  connection: null,
  data: null,
  loading: false,
})

export function caregiverViewReducer(state, action) {
  switch (action.type) {
    case 'clear':
      return initialCaregiverViewState
    case 'load-start':
      return { connection: action.connection, data: null, loading: true }
    case 'load-success':
      return { connection: action.connection, data: action.data, loading: false }
    case 'load-error':
      return initialCaregiverViewState
    default:
      return state
  }
}

export function findAcceptedCaregiverConnection(connections, connectionId) {
  if (!connectionId || !Array.isArray(connections?.caregiverInvitations)) return null
  return connections.caregiverInvitations.find((connection) =>
    connection.id === connectionId
    && connection.status === 'accepted'
    && (connection.share_medications === true
      || connection.share_schedules === true
      || connection.share_dose_status === true),
  ) ?? null
}

export async function loadAuthorizedCaregiverView({ connectionId, range, loadConnections, loadSharedData }) {
  const connections = await loadConnections()
  const connection = findAcceptedCaregiverConnection(connections, connectionId)
  if (!connection) {
    throw new Error('This accepted connection or its sharing permissions are no longer available. Reload your connections and try again.')
  }

  const data = await loadSharedData(connection.id, range)
  return { connection, data }
}
