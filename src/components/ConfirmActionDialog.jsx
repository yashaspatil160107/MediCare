import { useEffect, useId } from 'react'
import { X } from 'lucide-react'

export default function ConfirmActionDialog({
  title,
  children,
  confirmLabel,
  onConfirm,
  onCancel,
  busy = false,
  danger = false,
}) {
  const titleId = useId()

  useEffect(() => {
    function onKeyDown(event) {
      if (event.key === 'Escape' && !busy) onCancel()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [busy, onCancel])

  return (
    <div
      className="medication-dialog-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel()
      }}
    >
      <section className="medication-dialog" role="alertdialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="medication-dialog-heading">
          <div><span className="panel-eyebrow">PLEASE CONFIRM</span><h2 id={titleId}>{title}</h2></div>
          <button type="button" className="medication-icon-button" aria-label="Close dialog" onClick={onCancel} disabled={busy}><X size={18} /></button>
        </header>
        <div className="medication-confirm-dialog-copy">{children}</div>
        <div className="medication-form-actions">
          <button className="medication-secondary-button" type="button" onClick={onCancel} disabled={busy}>Cancel</button>
          <button className={danger ? 'medication-danger-button' : 'medication-primary-button'} type="button" onClick={onConfirm} disabled={busy}>
            {busy ? 'Saving…' : confirmLabel}
          </button>
        </div>
      </section>
    </div>
  )
}
