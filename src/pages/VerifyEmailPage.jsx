import { useEffect, useRef, useState } from 'react'
import { Check, MailCheck } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import AuthLayout from '../components/auth/AuthLayout.jsx'
import { FormMessage, SetupNotice } from '../components/auth/AuthFields.jsx'
import { hasAuthRedirectError } from '../auth/authErrors.js'
import {
  finishEmailVerification,
  getEmailVerificationState,
  hasEmailVerificationCallback,
} from '../auth/emailVerificationFlow.js'
import { useAuth } from '../auth/AuthContext.jsx'

export default function VerifyEmailPage() {
  const { user, loading, isConfigured, signOut } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const invalidLink = hasAuthRedirectError()
  const [callbackDetected] = useState(() => hasEmailVerificationCallback(window.location))
  const [phase, setPhase] = useState('idle')
  const [verificationError, setVerificationError] = useState('')
  const [retryCount, setRetryCount] = useState(0)
  const signOutRef = useRef(signOut)
  const startedRef = useRef(false)
  const mountedRef = useRef(false)
  signOutRef.current = signOut

  const verificationState = getEmailVerificationState({
    isConfigured,
    loading,
    invalidLink,
    callbackDetected,
    user,
  })

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  useEffect(() => {
    if (verificationState !== 'verified' || startedRef.current) return
    startedRef.current = true
    setVerificationError('')
    setPhase('signing-out')

    finishEmailVerification(() => signOutRef.current())
      .then((destination) => {
        if (mountedRef.current) {
          navigate(destination.pathname, {
            replace: destination.replace,
            state: destination.state,
          })
        }
      })
      .catch((error) => {
        if (!mountedRef.current) return
        setVerificationError(error.message || 'Your email is verified, but this session could not be ended. You may still be signed in.')
        setPhase('signout-error')
      })
  }, [verificationState, navigate, retryCount])

  function retrySignOut() {
    startedRef.current = false
    setPhase('idle')
    setRetryCount((count) => count + 1)
  }

  if (!isConfigured) {
    return <AuthLayout eyebrow="Email verification" title="Confirm your email"><SetupNotice /></AuthLayout>
  }
  if (phase === 'signing-out' || verificationState === 'checking') {
    return <AuthLayout eyebrow="Email verification" title={phase === 'signing-out' ? 'Returning to log in' : 'Checking your email link'}><p className="auth-loading-copy" role="status">{phase === 'signing-out' ? 'Your email is verified. MediCare is ending this verification session before sending you to Login.' : 'Please wait while Supabase checks your confirmation.'}</p></AuthLayout>
  }
  if (verificationState === 'invalid-link') {
    return (
      <AuthLayout eyebrow="Email verification" title="This confirmation link can’t be used" description="The link may be missing, invalid or expired. You can create a new account or try logging in if you have already confirmed your email." footer={<>Need to start again? <Link to="/register">Create an account</Link></>}>
        <Link className="auth-submit auth-submit-link" to="/login">Go to log in</Link>
      </AuthLayout>
    )
  }
  if (phase === 'signout-error') {
    return (
      <AuthLayout eyebrow="Email verification" title="Email verified, session still active" description="MediCare could not end the verification session, so you may still be signed in. Retry before continuing to Login." footer={<>Return to <Link to="/">MediCare home</Link></>}>
        <FormMessage>{verificationError}</FormMessage>
        <button className="auth-submit" type="button" onClick={retrySignOut}>Retry sign out</button>
      </AuthLayout>
    )
  }
  if (verificationState === 'verification-failed' || verificationState === 'email-unconfirmed') {
    return (
      <AuthLayout eyebrow="Email verification" title="We couldn’t confirm this email" description={verificationState === 'email-unconfirmed' ? 'This account is not marked as email-confirmed. Open the latest confirmation link from your inbox, then return here.' : 'The confirmation link did not establish a verified session. It may be expired or already used; request a new confirmation email or try logging in if you already confirmed.'} footer={<>Need help? <Link to="/register">Return to registration</Link></>}>
        <Link className="auth-submit auth-submit-link" to="/login">Go to log in</Link>
      </AuthLayout>
    )
  }
  if (verificationState === 'already-confirmed') {
    return (
      <AuthLayout eyebrow="Email verification" title="Your email is already confirmed" description={location.state?.sessionCleanupError ? 'Your email is confirmed, but MediCare could not end the new session. You may still be signed in; please close the session before continuing.' : 'Please log in to continue.'} footer={<>Need help? <Link to="/">Back to MediCare</Link></>}>
        {location.state?.sessionCleanupError && <FormMessage>{location.state.sessionCleanupError}</FormMessage>}
        <div className="verification-icon verification-icon-success"><Check size={21} /></div>
        <Link className="auth-submit auth-submit-link" to="/login">Go to log in</Link>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout eyebrow="Email verification" title="Check your inbox" description="We’ve sent a confirmation link to the email address you registered with. Open it to finish setting up your MediCare account." footer={<>Already confirmed? <Link to="/login">Log in</Link></>}>
      {location.state?.sessionCleanupError && <FormMessage>{location.state.sessionCleanupError}</FormMessage>}
      <div className="verification-icon"><MailCheck size={22} /></div>
      <p className="verification-hint">If you don’t see the message, check your spam folder or try registering again.</p>
    </AuthLayout>
  )
}
