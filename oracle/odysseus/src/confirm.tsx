import { useEffect, useRef, type ReactNode } from 'react'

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
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby="decision"
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onCancel()
      }}
    >
      <h2 id="decision">{title}</h2>
      {children}
      {error && <p role="alert">{error.message}</p>}
      <div className="toolbar">
        <button disabled={busy} onClick={onCancel}>
          Cancel
        </button>
        <button
          className={danger ? 'danger' : 'primary'}
          disabled={busy || disabled}
          onClick={onConfirm}
        >
          {action}
        </button>
      </div>
    </dialog>
  )
}
