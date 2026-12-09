import { ArrowLeft, Sparkles } from 'lucide-react'
import { Link } from 'react-router-dom'

export default function DashboardComingSoonPage({ title }) {
  return (
    <section className="dashboard-feature-placeholder">
      <span className="feature-placeholder-icon"><Sparkles size={23} /></span>
      <span className="dashboard-eyebrow">COMING SOON</span>
      <h2>{title}</h2>
      <p>This section is planned for a future MediCare update. It is not available yet.</p>
      <Link className="return-overview-link" to="/dashboard"><ArrowLeft size={15} /> Back to overview</Link>
    </section>
  )
}
