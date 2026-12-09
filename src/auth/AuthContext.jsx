import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { isSupabaseConfigured, supabase } from '../lib/supabase.js'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [authEvent, setAuthEvent] = useState(null)
  const [loading, setLoading] = useState(isSupabaseConfigured)

  useEffect(() => {
    if (!supabase) {
      setLoading(false)
      return undefined
    }

    let mounted = true
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return
      setSession(nextSession)
      setAuthEvent(event)
      setLoading(false)
    })

    supabase.auth.getSession()
      .then(({ data, error }) => {
        if (!mounted) return
        setSession(error ? null : data.session)
        setLoading(false)
      })
      .catch(() => {
        if (mounted) {
          setSession(null)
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
  }), [session, authEvent, loading])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside AuthProvider.')
  return context
}
