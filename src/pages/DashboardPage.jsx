import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarClock, ChartNoAxesCombined, LayoutDashboard, LogOut, Menu, Pill, ScanLine, Settings, Users, X } from 'lucide-react'
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import Brand from '../components/Brand.jsx'
import { useAuth } from '../auth/AuthContext.jsx'
import { friendlyAuthError } from '../auth/authErrors.js'

const dashboardNavigation = [
  { label: 'Overview', to: '/dashboard', Icon: LayoutDashboard, end: true },
  { label: 'My Medications', to: '/dashboard/medications', Icon: Pill },
  { label: 'Schedule', to: '/dashboard/schedule', Icon: CalendarClock },
  { label: 'Adherence', to: '/dashboard/adherence', Icon: ChartNoAxesCombined },
  { label: 'Prescription Scanner', to: '/dashboard/prescription-scanner', Icon: ScanLine },
  { label: 'Caregivers', to: '/dashboard/caregivers', Icon: Users },
  { label: 'Settings', to: '/dashboard/settings', Icon: Settings },
]

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth()
  const location = useLocation()

  if (loading) return <main className="dashboard-loading"><span className="loading-spinner" /> Checking your session…</main>
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />
  return children
}

function currentDateLabel() {
  return new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date())
}

export default function DashboardPage() {
  const { user, signOut } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [error, setError] = useState('')
  const [signingOut, setSigningOut] = useState(false)
  const sidebarRef = useRef(null)
  const menuButtonRef = useRef(null)
  const drawerCloseRef = useRef(null)
  const previousPathRef = useRef(location.pathname)
  const fullName = user?.user_metadata?.full_name?.trim()
  const profileName = fullName || user?.email || 'MediCare account'
  const profileInitials = useMemo(() => {
    if (fullName) return fullName.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()
    return user?.email?.[0]?.toUpperCase() || 'M'
  }, [fullName, user?.email])
  const currentPath = location.pathname.replace(/\/+$/, '') || '/'
  const currentPage = dashboardNavigation.find((item) => item.to === currentPath)?.label ?? 'Page not found'

  useEffect(() => {
    if (!mobileNavOpen) return undefined

    const previousBodyOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    drawerCloseRef.current?.focus()

    function handleDrawerKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setMobileNavOpen(false)
        menuButtonRef.current?.focus()
        return
      }

      if (event.key !== 'Tab' || !sidebarRef.current) return
      const focusableItems = sidebarRef.current.querySelectorAll(
        'a[href], button:not(:disabled), [tabindex]:not([tabindex="-1"])',
      )
      const firstItem = focusableItems[0]
      const lastItem = focusableItems[focusableItems.length - 1]

      if (!firstItem || !lastItem) return
      if (event.shiftKey && document.activeElement === firstItem) {
        event.preventDefault()
        lastItem.focus()
      } else if (!event.shiftKey && document.activeElement === lastItem) {
        event.preventDefault()
        firstItem.focus()
      }
    }

    document.addEventListener('keydown', handleDrawerKeyDown)
    return () => {
      document.body.style.overflow = previousBodyOverflow
      document.removeEventListener('keydown', handleDrawerKeyDown)
    }
  }, [mobileNavOpen])

  useEffect(() => {
    const routeChanged = previousPathRef.current !== location.pathname
    previousPathRef.current = location.pathname
    if (!routeChanged || !mobileNavOpen) return
    setMobileNavOpen(false)
    window.requestAnimationFrame(() => document.getElementById('dashboard-page-title')?.focus())
  }, [location.pathname, mobileNavOpen])

  function closeMobileNavigation({ focusPageTitle = false } = {}) {
    setMobileNavOpen(false)
    if (focusPageTitle) {
      window.requestAnimationFrame(() => document.getElementById('dashboard-page-title')?.focus())
    } else {
      menuButtonRef.current?.focus()
    }
  }

  async function handleSignOut() {
    if (signingOut) return
    setError('')
    setSigningOut(true)
    try {
      const { error: signOutError } = await signOut()
      if (signOutError) {
        setError(friendlyAuthError(signOutError))
        setSigningOut(false)
        return
      }
      navigate('/login', { replace: true })
    } catch (signOutError) {
      setError(friendlyAuthError(signOutError))
      setSigningOut(false)
    }
  }

  return (
    <ProtectedRoute>
      <div className="dashboard-app-shell">
        <aside
          ref={sidebarRef}
          className={`dashboard-sidebar${mobileNavOpen ? ' is-open' : ''}`}
          id="dashboard-sidebar"
          aria-label="Dashboard navigation"
          aria-modal={mobileNavOpen ? 'true' : undefined}
          role={mobileNavOpen ? 'dialog' : undefined}
        >
          <div className="dashboard-sidebar-brand">
            <Brand size={30} />
            <button ref={drawerCloseRef} className="dashboard-drawer-close" type="button" onClick={() => closeMobileNavigation()} aria-label="Close navigation"><X size={20} /></button>
          </div>
          <span className="sidebar-section-label">WORKSPACE</span>
          <nav className="dashboard-nav">
            {dashboardNavigation.map(({ label, to, Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                onClick={() => closeMobileNavigation({ focusPageTitle: true })}
                className={({ isActive }) => `dashboard-nav-link${isActive ? ' is-active' : ''}`}
              >
                <Icon size={18} strokeWidth={1.8} />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
          <div className="sidebar-bottom-note"><span className="sidebar-note-icon"><Pill size={15} /></span><span><strong>Your routine, simplified</strong><small>More tools are on the way.</small></span></div>
          <div className="sidebar-version">MediCare · Patient dashboard</div>
        </aside>

        {mobileNavOpen && <button className="dashboard-sidebar-scrim" type="button" onClick={() => closeMobileNavigation()} aria-label="Close navigation drawer" />}

        <main className="dashboard-main">
          <header className="dashboard-topbar">
            <button
              className="dashboard-menu-button"
              ref={menuButtonRef}
              type="button"
              aria-label={mobileNavOpen ? 'Close dashboard navigation' : 'Open dashboard navigation'}
              aria-expanded={mobileNavOpen}
              aria-controls="dashboard-sidebar"
              onClick={() => {
                if (mobileNavOpen) closeMobileNavigation()
                else setMobileNavOpen(true)
              }}
            >
              {mobileNavOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
            <div className="dashboard-title-block">
              <h1 id="dashboard-page-title" tabIndex={-1}>{currentPage}</h1>
              <p>{currentDateLabel()}</p>
            </div>
            <div className="dashboard-topbar-spacer" />
            <div className="dashboard-profile" aria-label="Authenticated user profile">
              <span className="dashboard-avatar" aria-hidden="true">{profileInitials}</span>
              <span className="dashboard-profile-copy"><strong>{profileName}</strong><small>{user?.email || 'Account profile'}</small></span>
            </div>
            <button className="dashboard-logout" type="button" onClick={handleSignOut} disabled={signingOut} aria-label="Log out of MediCare">
              <LogOut size={17} aria-hidden="true" /><span>{signingOut ? 'Logging out…' : 'Log out'}</span>
            </button>
          </header>

          <div className="dashboard-route-content">
            <Outlet />
            {error && <p className="dashboard-error" role="alert">{error}</p>}
            <footer className="dashboard-footer"><span>© {new Date().getFullYear()} MediCare</span><Link to="/">Back to MediCare home</Link></footer>
          </div>
        </main>
      </div>
    </ProtectedRoute>
  )
}
