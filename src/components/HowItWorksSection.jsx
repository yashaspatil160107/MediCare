const steps = [
  ['Add Your Medication', 'Add medication details manually or upload a prescription.'],
  ['Set Your Schedule', 'Define the prescribed dosage and timing.'],
  ['Get Timely Reminders', 'Receive reminders when a dose is due.'],
  ['Track Your Progress', 'Record completed doses and review adherence history.'],
]

export default function HowItWorksSection() {
  return (
    <section className="how-section" id="how-it-works" aria-labelledby="how-title">
      <div className="content-shell">
        <div className="section-heading section-heading-light" data-reveal>
          <span className="section-eyebrow">A routine that works for you</span>
          <h2 id="how-title">Better Medication Habits in Four Simple Steps</h2>
          <p className="section-availability-note">This overview includes planned capabilities. Reminder delivery, prescription uploads, caregiver support and full adherence reports are not available in this prototype.</p>
        </div>
        <ol className="steps-grid">
          {steps.map(([title, description], index) => (
            <li className="step-card" key={title} data-reveal>
              <span className="step-number" aria-label={`Step ${index + 1}`}>0{index + 1}</span>
              <h3>{title}</h3>
              <p>{description}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
