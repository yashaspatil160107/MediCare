import { ArrowUpRight, Check, Clock3, Pill, ShieldCheck } from 'lucide-react'

const benefits = [
  'Stay organised with medication schedules.',
  'Reduce the chance of forgetting scheduled doses.',
  'Keep medication information in one place.',
  'Review your adherence history.',
  'Enable authorised caregiver involvement.',
]

const routineItems = [
  ['08:00 AM', 'Morning reminder', 'Example'],
  ['01:00 PM', 'Afternoon reminder', 'Example'],
  ['08:00 PM', 'Evening reminder', 'Example'],
]

export default function BenefitsSection() {
  return (
    <section className="benefits-section" id="why-medicare" aria-labelledby="benefits-title">
      <div className="content-shell benefits-layout">
        <div className="benefits-copy" data-reveal>
          <span className="section-eyebrow">A little more peace of mind</span>
          <h2 id="benefits-title">Small Steps. Better Medication Habits.</h2>
          <ul className="benefits-list">
            {benefits.map((benefit) => (
              <li key={benefit}><span className="benefit-check"><Check size={14} strokeWidth={2.5} /></span>{benefit}</li>
            ))}
          </ul>
          <a className="benefits-link" href="#how-it-works">See how MediCare works <ArrowUpRight size={16} /></a>
        </div>

        <div className="dashboard-preview" aria-label="Illustrative MediCare dashboard preview" data-reveal>
          <div className="dashboard-topline">
            <span className="dashboard-brand"><span className="dashboard-brand-mark"><Pill size={14} /></span>MediCare</span>
            <span className="illustrative-badge"><span /> Illustrative preview</span>
          </div>
          <div className="dashboard-title-row">
            <div><span className="dashboard-kicker">YOUR ROUTINE</span><h3>Daily overview</h3></div>
            <span className="dashboard-date">Sample view</span>
          </div>
          <div className="routine-list">
            {routineItems.map(([time, title]) => (
              <div className="routine-row" key={title}>
                <span className="routine-row-icon"><Clock3 size={16} /></span>
                <span className="routine-row-copy"><strong>{title}</strong><small>{time}</small></span>
                <span className="routine-row-label">Example</span>
              </div>
            ))}
          </div>
          <div className="dashboard-disclaimer"><ShieldCheck size={14} /> Sample interface only · no real patient data</div>
        </div>
      </div>
    </section>
  )
}
