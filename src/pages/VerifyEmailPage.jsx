import { Check, MailCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import AuthLayout from '../components/auth/AuthLayout.jsx'
import { SetupNotice } from '../components/auth/AuthFields.jsx'
import { hasAuthRedirectError } from '../auth/authErrors.js'
import { useAuth } from '../auth/AuthContext.jsx'

export default function VerifyEmailPage() {
  const { user, loading, isConfigured } = useAuth()
  const invalidLink = hasAuthRedirectError()

  if (!isConfigured) {
    return <AuthLayout eyebrow="Email verification" title="Confirm your email"><SetupNotice /></AuthLayout>
  }
  if (loading) {
    return <AuthLayout eyebrow="Email verification" title="Checking your email link"><p className="auth-loading-copy">Please wait while we check your confirmation.</p></AuthLayout>
  }
  if (invalidLink) {
    return (
      <AuthLayout eyebrow="Email verification" title="This confirmation link can’t be used" description="The link may be missing, invalid or expired. You can create a new account or try logging in if you have already confirmed your email." footer={<>Need to start again? <Link to="/register">Create an account</Link></>}>
        <Link className="auth-submit auth-submit-link" to="/login">Go to log in</Link>
      </AuthLayout>
    )
  }
  if (user) {
    return (
      <AuthLayout eyebrow="Email verification" title="Your email is confirmed" description="Your MediCare account is ready. You can continue to your dashboard." footer={<>Need help? <Link to="/">Back to MediCare</Link></>}>
        <div className="verification-icon verification-icon-success"><Check size={21} /></div>
        <Link className="auth-submit auth-submit-link" to="/dashboard">Continue to dashboard</Link>
      </AuthLayout>
    )
  }
  return (
    <AuthLayout eyebrow="Email verification" title="Check your inbox" description="We’ve sent a confirmation link to the email address you registered with. Open it to finish setting up your MediCare account." footer={<>Already confirmed? <Link to="/login">Log in</Link></>}>
      <div className="verification-icon"><MailCheck size={22} /></div>
      <p className="verification-hint">If you don’t see the message, check your spam folder or try registering again.</p>
    </AuthLayout>
  )
}
