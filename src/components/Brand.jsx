import { Link } from 'react-router-dom'
import MediCareLogo from './brand/MediCareLogo.jsx'

export default function Brand({ light = true }) {
  return (
    <Link className={`brand ${light ? 'brand-light' : ''}`} to="/" aria-label="MediCare home">
      <MediCareLogo size={38} />
    </Link>
  )
}
