import { HeartHandshake } from 'lucide-react'

export default function AboutSection() {
  return (
    <section className="about-section" id="about" aria-labelledby="about-title">
      <div className="about-content" data-reveal>
        <span className="about-icon"><HeartHandshake size={22} strokeWidth={1.8} /></span>
        <span className="section-eyebrow">About MediCare</span>
        <h2 id="about-title">Healthcare Routines Made Simpler</h2>
        <p className="about-description">MediCare is designed to make medication management easier and more organised. By bringing medication schedules, reminders, prescription assistance and adherence tracking together, MediCare aims to help individuals build consistent medication habits.</p>
        <div className="mission-note">
          <span>OUR MISSION</span>
          <p>Our mission is to make everyday medication management simpler, more accessible and easier to follow.</p>
        </div>
      </div>
    </section>
  )
}
