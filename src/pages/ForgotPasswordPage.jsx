import { useState } from 'react'
import { Link } from 'react-router-dom'
import AuthLayout from '../components/auth/AuthLayout.jsx'
import { FormMessage, SetupNotice, TextField } from '../components/auth/AuthFields.jsx'
import { friendlyAuthError } from '../auth/authErrors.js'
import { useAuth } from '../auth/AuthContext.jsx'

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function ForgotPasswordPage() {
  const { requestPasswordReset, isConfigured } = useAuth()
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setSent(false)
    if (!emailPattern.test(email.trim())) {
      setError('Enter a valid email address.')
      return
    }
    if (!isConfigured) return
    setBusy(true)
    try {
      const { error: authError } = await requestPasswordReset(email.trim())
      if (authError) setError(friendlyAuthError(authError))
      else setSent(true)
    } catch (authError) {
      setError(friendlyAuthError(authError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout eyebrow="Account recovery" title="Reset your password" description="Enter the email address associated with your account and we’ll send you a reset link." footer={<>Remembered your password? <Link to="/login">Back to log in</Link></>}>
      {!isConfigured && <SetupNotice />}
      <FormMessage>{error}</FormMessage>
      <FormMessage kind="success">{sent ? 'If an account exists for that email, a password reset link has been sent.' : ''}</FormMessage>
      <form className="auth-form" onSubmit={handleSubmit}>
        <TextField id="recovery-email" label="Email address" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" placeholder="you@example.com" />
        <button className="auth-submit" type="submit" disabled={!isConfigured || busy}>
          {busy ? 'Sending link…' : 'Send reset link'}
        </button>
      </form>
    </AuthLayout>
  )
}
