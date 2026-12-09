import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import AuthLayout from '../components/auth/AuthLayout.jsx'
import { FormMessage, PasswordField, SetupNotice } from '../components/auth/AuthFields.jsx'
import { friendlyAuthError, hasAuthRedirectError } from '../auth/authErrors.js'
import { useAuth } from '../auth/AuthContext.jsx'
import { signOutAfterPasswordReset } from '../lib/passwordResetFlow.js'

export default function ResetPasswordPage() {
  const { session, loading, isConfigured, updatePassword, signOut } = useAuth()
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [invalidLink, setInvalidLink] = useState(hasAuthRedirectError())

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    if (password.length < 8) {
      setError('Use a password with at least 8 characters.')
      return
    }
    if (password !== confirmPassword) {
      setError('The passwords do not match. Check both fields and try again.')
      return
    }
    setBusy(true)
    try {
      const { error: updateError } = await updatePassword(password)
      if (updateError) {
        setError(friendlyAuthError(updateError))
        return
      }
      await signOutAfterPasswordReset(signOut)
      navigate('/login', { replace: true, state: { notice: 'Your password has been updated. Log in with your new password.' } })
    } catch (authError) {
      setError(authError.code === 'PASSWORD_RESET_SIGNOUT_FAILED' ? authError.message : friendlyAuthError(authError))
    } finally {
      setBusy(false)
    }
  }

  if (!isConfigured) {
    return <AuthLayout eyebrow="Account recovery" title="Set a new password"><SetupNotice /></AuthLayout>
  }
  if (loading) {
    return <AuthLayout eyebrow="Account recovery" title="Checking your reset link"><p className="auth-loading-copy">Please wait while we check your secure link.</p></AuthLayout>
  }
  if (invalidLink || !session) {
    return (
      <AuthLayout eyebrow="Account recovery" title="This reset link can’t be used" description="The link may be missing, invalid or expired. Request a new password reset link to continue." footer={<>Return to <Link to="/login">log in</Link></>}>
        <FormMessage>For your security, password reset links can only be used once and within their validity period.</FormMessage>
        <Link className="auth-submit auth-submit-link" to="/forgot-password">Request a new reset link</Link>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout eyebrow="Account recovery" title="Choose a new password" description="Use a new password with at least 8 characters.">
      <FormMessage>{error}</FormMessage>
      <form className="auth-form" onSubmit={handleSubmit}>
        <PasswordField id="new-password" label="New password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" placeholder="At least 8 characters" />
        <PasswordField id="new-password-confirm" label="Confirm new password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" placeholder="Re-enter your password" />
        <button className="auth-submit" type="submit" disabled={busy}>{busy ? 'Updating password…' : 'Update password'}</button>
      </form>
    </AuthLayout>
  )
}
