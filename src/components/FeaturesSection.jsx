import { Bell, ChartNoAxesCombined, ScanLine, Users } from 'lucide-react'

const features = [
  {
    Icon: Bell,
    title: 'Smart Medication Reminders',
    description: 'Get timely reminders for scheduled medication doses and keep track of your daily routine.',
  },
  {
    Icon: ScanLine,
    title: 'Prescription Scanner',
    description: 'Upload a prescription and extract medication information using OCR, with the extracted details reviewed and confirmed by the user.',
  },
  {
    Icon: ChartNoAxesCombined,
    title: 'Adherence Tracking',
    description: 'Keep a record of taken and missed doses and view your medication history.',
  },
  {
    Icon: Users,
    title: 'Caregiver Support',
    description: 'Allow authorised caregivers to help monitor medication adherence and receive relevant alerts.',
  },
]

export default function FeaturesSection() {
  return (
    <section className="features-section" id="features" aria-labelledby="features-title">
      <div className="content-shell">
        <div className="section-heading section-heading-dark" data-reveal>
          <span className="section-eyebrow">Built around your routine</span>
          <h2 id="features-title">Everything You Need to Stay on Track</h2>
          <p>Simple tools that help you manage your medication routine with greater confidence.</p>
        </div>
        <div className="features-grid">
          {features.map(({ Icon, title, description }, index) => (
            <article className="feature-card" key={title} data-reveal>
              <div className="feature-card-top">
                <span className="feature-icon"><Icon size={21} strokeWidth={1.8} /></span>
                <span className="feature-card-meta">
                  <span className="feature-number">0{index + 1}</span>
                  <span className="feature-status">Coming soon</span>
                </span>
              </div>
              <h3>{title}</h3>
              <p>{description}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}
