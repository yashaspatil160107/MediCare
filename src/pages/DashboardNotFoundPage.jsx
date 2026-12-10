import { ArrowLeft, CircleHelp } from 'lucide-react'
import { Link } from 'react-router-dom'

export default function DashboardNotFoundPage() {
  return (
    <section className="dashboard-not-found" aria-labelledby="dashboard-not-found-title">
      <span className="dashboard-not-found-icon" aria-hidden="true"><CircleHelp size={26} /></span>
      <span className="dashboard-eyebrow">DASHBOARD PAGE NOT FOUND</span>
      <h2 id="dashboard-not-found-title">This page isn’t available.</h2>
      <p>The dashboard address may be incorrect. Return to Overview to continue.</p>
      <Link className="return-overview-link" to="/dashboard"><ArrowLeft size={16} aria-hidden="true" /> Back to Overview</Link>
    </section>
  )
}
