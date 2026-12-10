import { ArrowRight, MoveDownRight, ShieldCheck } from 'lucide-react'
import Navigation from './components/Navigation.jsx'
import ReminderCard from './components/ReminderCard.jsx'
import EditorialColumnShowcase from './components/ui/editorial-column-showcase.jsx'
import HowItWorksSection from './components/HowItWorksSection.jsx'
import BenefitsSection from './components/BenefitsSection.jsx'
import AboutSection from './components/AboutSection.jsx'
import Footer from './components/Footer.jsx'
import NoiseOverlay from './components/NoiseOverlay.jsx'
import RevealObserver from './components/RevealObserver.jsx'
import { Link, Route, Routes } from 'react-router-dom'
import LoginPage from './pages/LoginPage.jsx'
import RegisterPage from './pages/RegisterPage.jsx'
import ForgotPasswordPage from './pages/ForgotPasswordPage.jsx'
import ResetPasswordPage from './pages/ResetPasswordPage.jsx'
import VerifyEmailPage from './pages/VerifyEmailPage.jsx'
import DashboardPage from './pages/DashboardPage.jsx'
import DashboardOverview from './pages/DashboardOverview.jsx'
import DashboardComingSoonPage from './pages/DashboardComingSoonPage.jsx'
import DashboardSettingsPage from './pages/DashboardSettingsPage.jsx'
import MedicationsPage from './pages/MedicationsPage.jsx'
import SchedulePage from './pages/SchedulePage.jsx'
import AdherencePage from './pages/AdherencePage.jsx'
import PrescriptionScannerPage from './pages/PrescriptionScannerPage.jsx'
import CaregiversPage from './pages/CaregiversPage.jsx'
import NotFoundPage from './pages/NotFoundPage.jsx'

function Hero() {
  return (
    <section className="hero" id="home" aria-labelledby="hero-title">
      <div className="hero-copy" data-reveal>
        <div className="eyebrow"><span className="eyebrow-dot" /> Your personal medication companion</div>
        <h1 id="hero-title">Never Miss a Dose.<br /><span>Stay in Control.</span></h1>
        <p className="hero-description">Your personal medication companion for smarter reminders, safer routines, and better medication adherence.</p>
        <div className="hero-actions">
          <Link className="button button-primary" to="/register">Get Started <ArrowRight size={17} /></Link>
          <a className="button button-secondary" href="#how-it-works"><span className="play-icon">▶</span> See How It Works</a>
        </div>
        <div className="trust-note"><ShieldCheck size={17} /> A little more confidence in every day</div>
      </div>

      <div className="hero-visual" data-reveal>
        <div className="visual-glow" />
        <div className="image-frame">
          <img src="/images/doctor-hero.webp" alt="Doctor in blue gloves holding a stethoscope" />
          <div className="image-tint" />
          <div className="image-caption"><span className="caption-dot" /> Care that keeps you moving forward</div>
        </div>
        <ReminderCard />
        <div className="visual-index"><span>01</span><i /> PERSONAL CARE</div>
      </div>
      <a className="scroll-cue" href="#features"><span>Scroll to explore</span><MoveDownRight size={15} /></a>
    </section>
  )
}

function LandingPage() {
  return (
    <main className="font-body">
      <div className="hero-stage">
        <div className="ambient ambient-one" />
        <div className="ambient ambient-two" />
        <Navigation />
        <Hero />
        <div className="stage-footer"><span>PERSONALIZED CARE, MADE SIMPLE</span><span>01 <i /> 04</span></div>
      </div>
      <EditorialColumnShowcase />
      <HowItWorksSection />
      <BenefitsSection />
      <AboutSection />
      <section className="launch-section" id="coming-soon" aria-labelledby="launch-title" data-reveal>
        <div className="launch-copy">
          <span className="section-eyebrow">Coming soon</span>
          <h2 id="launch-title">MediCare is getting ready for you.</h2>
          <p>Create an account to access the current dashboard and medication tools.</p>
        </div>
        <span className="launch-mark"><ShieldCheck size={21} /></span>
      </section>
      <Footer />
    </main>
  )
}

export default function App() {
  return (
    <>
      <NoiseOverlay />
      <RevealObserver />
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/verify-email" element={<VerifyEmailPage />} />
        <Route path="/dashboard" element={<DashboardPage />}>
          <Route index element={<DashboardOverview />} />
          <Route path="medications" element={<MedicationsPage />} />
          <Route path="schedule" element={<SchedulePage />} />
          <Route path="adherence" element={<AdherencePage />} />
          <Route path="prescription-scanner" element={<PrescriptionScannerPage />} />
          <Route path="caregivers" element={<CaregiversPage />} />
          <Route path="settings" element={<DashboardSettingsPage />} />
          <Route path="*" element={<DashboardComingSoonPage title="Dashboard section" />} />
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </>
  )
}
