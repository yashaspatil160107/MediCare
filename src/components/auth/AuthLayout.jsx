import { ArrowLeft, BellRing, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import Brand from '../Brand.jsx'

export default function AuthLayout({ eyebrow, title, description, children, footer }) {
  return (
    <main className="auth-page">
      <div className="auth-orb auth-orb-one" />
      <div className="auth-orb auth-orb-two" />
      <div className="auth-shell">
        <header className="auth-header">
          <Brand />
          <Link to="/" className="auth-home-link"><ArrowLeft size={15} /> Back to home</Link>
        </header>
        <div className="auth-layout-grid">
          <section className="auth-intro">
            <span className="auth-intro-kicker"><span /> YOUR PERSONAL MEDICATION COMPANION</span>
            <h1>Feel more in control of your daily routine.</h1>
            <p>Simple support for a more organised medication routine, built around your day.</p>
            <div className="auth-promise-card">
              <span className="auth-promise-icon"><BellRing size={19} /></span>
              <span><strong>A calmer routine starts here</strong><small>Your personal space for medication management.</small></span>
              <ShieldCheck className="auth-promise-shield" size={19} />
            </div>
          </section>
          <section className="auth-card" aria-labelledby="auth-title">
            <div className="auth-card-heading">
              <span className="auth-card-eyebrow">{eyebrow}</span>
              <h2 id="auth-title">{title}</h2>
              {description && <p>{description}</p>}
            </div>
            {children}
            {footer && <div className="auth-card-footer">{footer}</div>}
          </section>
        </div>
        <div className="auth-page-footnote">MediCare · Never Miss a Dose. Stay in Control.</div>
      </div>
    </main>
  )
}
