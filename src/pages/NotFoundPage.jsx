import { Activity, ArrowLeft, HeartPulse, Pill } from 'lucide-react'
import { Link } from 'react-router-dom'
import Brand from '../components/Brand.jsx'

export default function NotFoundPage() {
  return (
    <main className="not-found-page">
      <section className="not-found-card" aria-labelledby="not-found-title">
        <header className="not-found-header"><Brand light={false} /><span className="not-found-eyebrow"><Activity size={15} /> MEDICARE CARE</span></header>
        <div className="not-found-illustration" aria-hidden="true">
          <span className="not-found-orbit not-found-orbit-one" />
          <span className="not-found-orbit not-found-orbit-two" />
          <span className="not-found-pill"><Pill size={31} /></span>
          <span className="not-found-heart"><HeartPulse size={44} /></span>
          <span className="not-found-number-art">404</span>
        </div>
        <div className="not-found-copy">
          <span className="not-found-kicker">A little detour</span>
          <h1>404</h1>
          <h2 id="not-found-title">Oops! Page not found.</h2>
          <p>The page you're looking for doesn't exist or may have been moved.</p>
          <nav className="not-found-actions" aria-label="Helpful pages">
            <Link className="not-found-primary" to="/"><ArrowLeft size={17} />Back to Home</Link>
            <Link className="not-found-secondary" to="/login">Go to Login</Link>
          </nav>
        </div>
      </section>
      <p className="not-found-footer">MediCare · Your routine, simplified</p>
    </main>
  )
}
