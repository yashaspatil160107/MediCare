import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Menu, X } from 'lucide-react'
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
  const menuButtonRef = useRef(null)
  const mobileNavRef = useRef(null)

  useEffect(() => {
    if (!menuOpen) return undefined

    mobileNavRef.current?.querySelector('a')?.focus()
    function handleMenuKeyDown(event) {
      if (event.key !== 'Escape') return
      setMenuOpen(false)
      menuButtonRef.current?.focus()
    }

    document.addEventListener('keydown', handleMenuKeyDown)
    return () => document.removeEventListener('keydown', handleMenuKeyDown)
  }, [menuOpen])

  function closeMenu() {
    setMenuOpen(false)
    menuButtonRef.current?.focus()
  }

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
          ref={menuButtonRef}
          type="button"
          aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={menuOpen}
          aria-controls="navigation"
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? <X size={22} aria-hidden="true" /> : <Menu size={22} aria-hidden="true" />}
        </button>
      </nav>
      <div ref={mobileNavRef} className={`mobile-nav${menuOpen ? ' is-open' : ''}`} id="navigation" aria-hidden={!menuOpen}>
        {links.map(([label, href]) => <a key={label} href={href} onClick={closeMenu}>{label}</a>)}
        <Link to="/register" onClick={closeMenu}>Get Started</Link>
      </div>
    </header>
  )
}
