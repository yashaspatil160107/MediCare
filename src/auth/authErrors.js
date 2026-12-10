export function friendlyAuthError(error) {
  const message = String(error?.message ?? '').toLowerCase()

  if (message.includes('invalid login credentials') || message.includes('invalid credentials')) {
    return 'The email or password is incorrect. Check your details and try again.'
  }
  if (message.includes('email not confirmed')) {
    return 'Please confirm your email address before logging in.'
  }
  if (message.includes('already registered') || message.includes('user already exists')) {
    return 'An account may already exist for this email. Try logging in instead.'
  }
  if (message.includes('weak password') || message.includes('password should')) {
    return 'Choose a stronger password and try again.'
  }
  if (/rate.?limit|too many|over_email_send_rate_limit/.test(message)) {
    return 'Supabase is temporarily limiting authentication or email requests. Please wait before trying again. If this continues, check the Supabase Auth rate limits and email sending settings.'
  }
  if (message.includes('fetch') || message.includes('network')) {
    return 'We could not reach the authentication service. Check your connection and try again.'
  }
  return 'We could not complete that request. Please try again.'
}

export function hasAuthRedirectError() {
  const params = new URLSearchParams(window.location.search)
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  return Boolean(params.get('error') || params.get('error_code') || hashParams.get('error') || hashParams.get('error_code'))
}
