import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import AuthLayout from '../components/auth/AuthLayout.jsx'
import { FormMessage, PasswordField, SetupNotice, TextField } from '../components/auth/AuthFields.jsx'
import { friendlyAuthError } from '../auth/authErrors.js'
import { useAuth } from '../auth/AuthContext.jsx'

export default function LoginPage() {
  const { signIn, isConfigured } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(location.state?.notice ?? '')

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setNotice('')
    if (!isConfigured) return
    setBusy(true)
    try {
      const { error: authError } = await signIn(email.trim(), password)
      if (authError) {
        setError(friendlyAuthError(authError))
        return
      }
      const requestedPath = location.state?.from?.pathname
      const destination = requestedPath?.startsWith('/') && !requestedPath.startsWith('//')
        ? requestedPath
        : '/dashboard'
      navigate(destination, { replace: true })
    } catch (authError) {
      setError(friendlyAuthError(authError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout eyebrow="Welcome back" title="Log in to MediCare" description="Pick up where you left off and stay close to your routine." footer={<>New to MediCare? <Link to="/register">Create an account</Link></>}>
      {!isConfigured && <SetupNotice />}
      <FormMessage kind="success">{notice}</FormMessage>
      <FormMessage>{error}</FormMessage>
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
      </form>
    </AuthLayout>
  )
}
