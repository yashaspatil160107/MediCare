import { ArrowUpRight } from 'lucide-react'
import Brand from './Brand.jsx'

const quickLinks = [
  ['Home', '#home'],
  ['Features', '#features'],
  ['How It Works', '#how-it-works'],
  ['About', '#about'],
]

export default function Footer() {
  return (
    <footer className="site-footer">
      <div className="content-shell">
        <div className="footer-main">
          <div className="footer-brand-column">
            <Brand />
            <p>Your personal medication companion for smarter reminders, safer routines, and better medication adherence.</p>
          </div>
          <div className="footer-links-column">
            <h2>Quick links</h2>
            <nav aria-label="Footer navigation">
              {quickLinks.map(([label, href]) => <a href={href} key={label}>{label}</a>)}
            </nav>
          </div>
          <div className="footer-contact-column" id="contact">
            <h2>Stay connected</h2>
            <p>Contact details coming soon.</p>
            <a href="#contact">Contact <ArrowUpRight size={15} /></a>
          </div>
        </div>
        <div className="footer-bottom">
          <span>© {new Date().getFullYear()} MediCare. All rights reserved.</span>
          <a href="#home">Back to top ↑</a>
        </div>
      </div>
    </footer>
  )
}
