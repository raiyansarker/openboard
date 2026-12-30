import { type ReactNode } from 'react'
import { Dialog } from './dialog'

type Props = {
  title: string
  children: ReactNode
  action: string
  busy: boolean
  disabled?: boolean
  error: Error | null
  danger?: boolean
  onConfirm: () => void
  onCancel: () => void
}

export function Confirm({
  title,
  children,
  action,
  busy,
  disabled,
  error,
  danger,
  onConfirm,
  onCancel,
}: Props) {
  return (
    <Dialog title={title} onClose={onCancel} busy={busy}>
      {children}
      {error && <p role="alert">{error.message}</p>}
      <div className="toolbar">
        <button type="button" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className={danger ? 'danger' : 'primary'}
          disabled={busy || disabled}
          onClick={onConfirm}
        >
          {action}
        </button>
      </div>
    </Dialog>
  )
}
