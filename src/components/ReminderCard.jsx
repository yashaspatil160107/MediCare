import { Bell, Check } from 'lucide-react'

export default function ReminderCard() {
  return (
    <aside className="reminder-card" aria-label="Illustrative medication reminder">
      <span className="reminder-icon"><Bell size={19} /></span>
      <span className="reminder-copy">
        <span className="reminder-time">Next dose <i /> 1:00 PM</span>
        <strong>Aspirin 75 mg</strong>
      </span>
      <span className="reminder-check"><Check size={15} strokeWidth={2.5} /></span>
    </aside>
  )
}
