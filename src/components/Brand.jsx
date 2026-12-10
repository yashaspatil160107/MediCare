import { Link } from 'react-router-dom'
import MediCareLogo from './brand/MediCareLogo.jsx'

export default function Brand({ light = true, iconOnly = false, size = 33 }) {
  return (
    <Link className={`brand ${light ? 'brand-light' : ''}`} to="/" aria-label="MediCare home">
      <MediCareLogo iconOnly={iconOnly} size={size} />
    </Link>
  )
}
