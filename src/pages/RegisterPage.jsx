import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import AuthLayout from '../components/auth/AuthLayout.jsx'
import { FormMessage, PasswordField, SetupNotice, TextField } from '../components/auth/AuthFields.jsx'
import { useAuth } from '../auth/AuthContext.jsx'
import { prepareRegistrationVerification } from '../auth/emailVerificationFlow.js'
import { acquireRegistrationSubmission, preserveRegistrationError, releaseRegistrationSubmission } from '../auth/registrationFlow.js'

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function RegisterPage() {
  const { signUp, signOut, isConfigured } = useAuth()
  const navigate = useNavigate()
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [registrationError, setRegistrationError] = useState(null)
  const [busy, setBusy] = useState(false)
  const submissionLock = useRef(false)

  async function handleSubmit(event) {
    event.preventDefault()
    setRegistrationError(null)

    const trimmedName = fullName.trim()
    const trimmedEmail = email.trim()
    if (!trimmedName || !trimmedEmail || !password || !confirmPassword) {
      setRegistrationError(new Error('Complete all fields to create your account.'))
      return
    }
    if (!emailPattern.test(trimmedEmail)) {
      setRegistrationError(new Error('Enter a valid email address.'))
      return
    }
    if (password.length < 8) {
      setRegistrationError(new Error('Use a password with at least 8 characters.'))
      return
    }
    if (password !== confirmPassword) {
      setRegistrationError(new Error('The passwords do not match. Check both fields and try again.'))
      return
    }
    if (!isConfigured) return
    if (!acquireRegistrationSubmission(submissionLock)) return

    setBusy(true)
    try {
      const { data, error: authError } = await signUp({ fullName: trimmedName, email: trimmedEmail, password })
      if (authError) {
        setRegistrationError(preserveRegistrationError(authError))
        return
      }
      const destination = await prepareRegistrationVerification(data, signOut, trimmedEmail)
      navigate(destination.pathname, { replace: true, state: destination.state })
    } catch (authError) {
      setRegistrationError(preserveRegistrationError(authError))
    } finally {
      releaseRegistrationSubmission(submissionLock)
      setBusy(false)
    }
  }

  return (
    <AuthLayout eyebrow="Create your account" title="Start with a simpler routine" description="Set up your personal MediCare account in just a few steps." footer={<>Already have an account? <Link to="/login">Log in</Link></>}>
      {!isConfigured && <SetupNotice />}
      <FormMessage>{registrationError?.message}</FormMessage>
      <form className="auth-form" onSubmit={handleSubmit}>
        <TextField id="register-name" label="Full name" value={fullName} onChange={(event) => setFullName(event.target.value)} autoComplete="name" placeholder="Your full name" />
        <TextField id="register-email" label="Email address" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" placeholder="you@example.com" />
        <PasswordField id="register-password" label="Password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" placeholder="At least 8 characters" />
        <PasswordField id="confirm-password" label="Confirm password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" placeholder="Re-enter your password" />
        <button className="auth-submit" type="submit" disabled={!isConfigured || busy}>
          {busy ? 'Creating account…' : 'Create account'}
        </button>
        <p className="auth-terms-note">By creating an account, you agree to use MediCare responsibly.</p>
      </form>
    </AuthLayout>
  )
}
