import { Activity } from 'lucide-react'
import { Link } from 'react-router-dom'

export default function Brand({ light = true }) {
  return (
    <Link className={`brand ${light ? 'brand-light' : ''}`} to="/" aria-label="MediCare home">
      <span className="brand-mark"><Activity size={20} strokeWidth={2.4} /></span>
      <span>Medi<span>Care</span></span>
    </Link>
  )
}
