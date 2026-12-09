import { Eye, EyeOff } from 'lucide-react'
import { useState } from 'react'
import { supabaseConfigError } from '../../lib/supabase.js'

export function TextField({ id, label, type = 'text', value, onChange, autoComplete, required = true, placeholder }) {
  return (
    <div className="auth-field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        name={id}
        type={type}
        value={value}
        onChange={onChange}
        autoComplete={autoComplete}
        placeholder={placeholder}
        required={required}
      />
    </div>
  )
}

export function PasswordField({ id, label, value, onChange, autoComplete, required = true, placeholder }) {
  const [visible, setVisible] = useState(false)

  return (
    <div className="auth-field">
      <label htmlFor={id}>{label}</label>
      <div className="password-input-wrap">
        <input
          id={id}
          name={id}
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={onChange}
          autoComplete={autoComplete}
          placeholder={placeholder}
          required={required}
        />
        <button
          className="password-toggle"
          type="button"
          onClick={() => setVisible((current) => !current)}
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
        >
          {visible ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      </div>
    </div>
  )
}

export function SetupNotice() {
  return (
    <div className="auth-setup-notice" role="status">
      Authentication is not configured. {supabaseConfigError} Restart Vite after updating the values.
    </div>
  )
}

export function FormMessage({ children, kind = 'error' }) {
  if (!children) return null
  return <div className={`form-message form-message-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>{children}</div>
}
