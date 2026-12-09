import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env?.VITE_SUPABASE_URL?.trim()
const supabaseAnonKey = import.meta.env?.VITE_SUPABASE_ANON_KEY?.trim()

let validUrl = false
if (supabaseUrl) {
  try {
    const parsedUrl = new URL(supabaseUrl)
    validUrl = ['https:', 'http:'].includes(parsedUrl.protocol)
      && Boolean(parsedUrl.host)
      && !parsedUrl.hostname.startsWith('your-project-ref')
  } catch {
    validUrl = false
  }
}
const usableKey = Boolean(supabaseAnonKey) && !/^(your-|replace-|placeholder)/i.test(supabaseAnonKey)

export const supabaseConfigError = !supabaseUrl || !supabaseAnonKey
  ? 'Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.local.'
  : !validUrl
    ? 'VITE_SUPABASE_URL must be a valid project URL.'
    : !usableKey
      ? 'Replace the placeholder with your Supabase publishable or legacy anon key.'
    : null

export const supabase = supabaseConfigError
  ? null
  : createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        autoRefreshToken: true,
        detectSessionInUrl: true,
        persistSession: true,
      },
    })

export const isSupabaseConfigured = Boolean(supabase)
