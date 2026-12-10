export const DASHBOARD_DATA_CHANGED_EVENT = 'medicare:dashboard-data-changed'

export function notifyDashboardDataChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(DASHBOARD_DATA_CHANGED_EVENT))
}

export function subscribeToDashboardDataChanges(callback) {
  if (typeof window === 'undefined') return () => {}
  window.addEventListener(DASHBOARD_DATA_CHANGED_EVENT, callback)
  return () => window.removeEventListener(DASHBOARD_DATA_CHANGED_EVENT, callback)
}
