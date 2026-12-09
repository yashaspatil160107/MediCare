export async function signOutAfterPasswordReset(signOut) {
  const { error } = await signOut()
  if (error) {
    const signOutError = new Error('Your password was updated, but MediCare could not end this session. Please log out manually, then sign in with your new password.')
    signOutError.name = 'PasswordResetSignOutError'
    signOutError.code = 'PASSWORD_RESET_SIGNOUT_FAILED'
    signOutError.cause = error
    throw signOutError
  }
}
