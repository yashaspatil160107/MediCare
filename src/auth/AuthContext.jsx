import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { isSupabaseConfigured, supabase } from '../lib/supabase.js'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [authEvent, setAuthEvent] = useState(null)
  const [authEventVersion, setAuthEventVersion] = useState(0)
  const [signupVerificationCallbackProcessed, setSignupVerificationCallbackProcessed] = useState(false)
  const [authInitializationError, setAuthInitializationError] = useState(null)
  const [loading, setLoading] = useState(isSupabaseConfigured)

  useEffect(() => {
    if (!supabase) {
      setLoading(false)
      return undefined
    }

    let mounted = true
    let authStateEventObserved = false
    let signInEventObserved = false
    const urlParams = new URLSearchParams(window.location.search)
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''))
    const hasSignupCallback = window.location.pathname === '/verify-email' && Boolean(
      urlParams.get('code') || hashParams.get('code')
      || (urlParams.get('type') === 'signup' && (urlParams.get('token_hash') || urlParams.get('access_token')))
      || (hashParams.get('type') === 'signup' && (hashParams.get('token_hash') || hashParams.get('access_token'))),
    )
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return
      authStateEventObserved = true
      if (event === 'SIGNED_IN') {
        signInEventObserved = true
        setAuthInitializationError(null)
        if (hasSignupCallback) setSignupVerificationCallbackProcessed(true)
      }
      if (event === 'SIGNED_OUT') {
        setAuthInitializationError(null)
        setSignupVerificationCallbackProcessed(false)
      }
      setSession(nextSession)
      setAuthEvent(event)
      setAuthEventVersion((version) => version + 1)
      setLoading(false)
    })

    supabase.auth.getSession()
      .then(({ data, error }) => {
        if (!mounted) return
        if (error && !signInEventObserved) setAuthInitializationError(error)
        if (!authStateEventObserved) setSession(error ? null : data.session)
        setLoading(false)
      })
      .catch(() => {
        if (mounted) {
          if (!authStateEventObserved) setSession(null)
          setAuthInitializationError(new Error('The saved authentication session could not be loaded.'))
          setLoading(false)
        }
      })

    return () => {
      mounted = false
      subscription.unsubscribe()
    }
  }, [])

  const value = useMemo(() => ({
    session,
    user: session?.user ?? null,
    authEvent,
    authEventVersion,
    signupVerificationCallbackProcessed,
    authInitializationError,
    loading,
    isConfigured: isSupabaseConfigured,
    async signIn(email, password) {
      if (!supabase) throw new Error('Supabase is not configured.')
      return supabase.auth.signInWithPassword({ email, password })
    },
    async signUp({ fullName, email, password }) {
      if (!supabase) throw new Error('Supabase is not configured.')
      return supabase.auth.signUp({
        email,
        password,
        options: {
          data: { full_name: fullName },
          emailRedirectTo: `${window.location.origin}/verify-email`,
        },
      })
    },
    async resendSignupConfirmation(email) {
      if (!supabase) throw new Error('Supabase is not configured.')
      return supabase.auth.resend({
        type: 'signup',
        email,
        options: { emailRedirectTo: `${window.location.origin}/verify-email` },
      })
    },
    async verifySignupEmailOtp(tokenHash) {
      if (!supabase) throw new Error('Supabase is not configured.')
      return supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'signup' })
    },
    async signOut() {
      if (!supabase) throw new Error('Supabase is not configured.')
      return supabase.auth.signOut({ scope: 'local' })
    },
    async requestPasswordReset(email) {
      if (!supabase) throw new Error('Supabase is not configured.')
      return supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`,
      })
    },
    async updatePassword(password) {
      if (!supabase) throw new Error('Supabase is not configured.')
      return supabase.auth.updateUser({ password })
    },
  }), [session, authEvent, authEventVersion, signupVerificationCallbackProcessed, authInitializationError, loading])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside AuthProvider.')
  return context
}
