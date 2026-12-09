import { useState } from 'react'
import { ArrowUpRight, Menu } from 'lucide-react'
import { Link } from 'react-router-dom'
import Brand from './Brand.jsx'

const links = [
  ['Home', '#home'],
  ['Features', '#features'],
  ['How It Works', '#how-it-works'],
  ['About', '#about'],
]

export default function Navigation() {
  const [menuOpen, setMenuOpen] = useState(false)

  return (
    <header className="site-header">
      <nav className="nav-shell" aria-label="Main navigation">
        <Brand />
        <div className="nav-links">
          {links.map(([label, href]) => <a key={label} href={href}>{label}</a>)}
        </div>
        <Link className="nav-cta" to="/register">Get Started <ArrowUpRight size={16} /></Link>
        <button
          className="mobile-menu"
          type="button"
          aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={menuOpen}
          aria-controls="navigation"
          onClick={() => setMenuOpen((open) => !open)}
        >
          <Menu size={23} />
        </button>
      </nav>
      <div className={`mobile-nav${menuOpen ? ' is-open' : ''}`} id="navigation" aria-hidden={!menuOpen}>
        {links.map(([label, href]) => <a key={label} href={href} onClick={() => setMenuOpen(false)}>{label}</a>)}
        <Link to="/register" onClick={() => setMenuOpen(false)}>Get Started</Link>
      </div>
    </header>
  )
}
