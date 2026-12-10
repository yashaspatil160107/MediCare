import { useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import AuthLayout from '../components/auth/AuthLayout.jsx'
import { FormMessage, PasswordField, SetupNotice, TextField } from '../components/auth/AuthFields.jsx'
import { isEmailNotConfirmedError } from '../auth/authErrors.js'
import { acquireResendSubmission, preserveFriendlyAuthError, releaseResendSubmission } from '../auth/emailVerificationFlow.js'
import { useAuth } from '../auth/AuthContext.jsx'

export default function LoginPage() {
  const { signIn, resendSignupConfirmation, isConfigured } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(location.state?.notice ?? '')
  const [showResend, setShowResend] = useState(false)
  const [resendBusy, setResendBusy] = useState(false)
  const resendLock = useRef(false)

  async function handleSubmit(event) {
    event.preventDefault()
    setError(null)
    setNotice('')
    setShowResend(false)
    if (!isConfigured) return
    setBusy(true)
    try {
      const { error: authError } = await signIn(email.trim(), password)
      if (authError) {
        setError(preserveFriendlyAuthError(authError))
        setShowResend(isEmailNotConfirmedError(authError))
        return
      }
      const requestedPath = location.state?.from?.pathname
      const destination = requestedPath?.startsWith('/') && !requestedPath.startsWith('//')
        ? requestedPath
        : '/dashboard'
      navigate(destination, { replace: true })
    } catch (authError) {
      setError(preserveFriendlyAuthError(authError))
      setShowResend(isEmailNotConfirmedError(authError))
    } finally {
      setBusy(false)
    }
  }

  async function handleResendConfirmation() {
    if (!isConfigured || !acquireResendSubmission(resendLock)) return
    setResendBusy(true)
    setError(null)
    setNotice('')
    try {
      const { error: resendError } = await resendSignupConfirmation(email.trim())
      if (resendError) {
        setError(preserveFriendlyAuthError(resendError))
        return
      }
      setNotice('If this address has an unverified account, a confirmation email has been requested. Check your inbox and spam folder.')
      setShowResend(false)
    } catch (resendError) {
      setError(preserveFriendlyAuthError(resendError))
    } finally {
      releaseResendSubmission(resendLock)
      setResendBusy(false)
    }
  }

  return (
    <AuthLayout eyebrow="Welcome back" title="Log in to MediCare" description="Pick up where you left off and stay close to your routine." footer={<>New to MediCare? <Link to="/register">Create an account</Link></>}>
      {!isConfigured && <SetupNotice />}
      <FormMessage kind="success">{notice}</FormMessage>
      <FormMessage>{error?.message}</FormMessage>
      <form className="auth-form" onSubmit={handleSubmit}>
        <TextField id="login-email" label="Email address" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" placeholder="you@example.com" />
        <PasswordField id="login-password" label="Password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" placeholder="Enter your password" />
        <div className="login-options">
          <span className="session-note">Your session is remembered securely by Supabase.</span>
          <Link to="/forgot-password">Forgot password?</Link>
        </div>
        <button className="auth-submit" type="submit" disabled={!isConfigured || busy}>
          {busy ? 'Logging in…' : 'Log in'}
        </button>
        {showResend && <button className="auth-submit auth-submit-secondary" type="button" onClick={handleResendConfirmation} disabled={!isConfigured || busy || resendBusy || !email.trim()}>
          {resendBusy ? 'Requesting email…' : 'Resend verification email'}
        </button>}
      </form>
    </AuthLayout>
  )
}
