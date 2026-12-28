import { Check, type LucideIcon, X } from 'lucide-react'
import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { twMerge } from 'tailwind-merge'
import { errorText } from '../client/api'
import { type Color, colors, type Label } from '../domain/model'
import { Button } from './ui'

export function Modal({
  title,
  icon: Icon,
  children,
  onDismiss,
  wide = false,
}: {
  title: string
  icon?: LucideIcon
  children: ReactNode
  onDismiss: () => void
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    dialog.showModal()
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      dialog.animate(
        [
          { opacity: 0, transform: 'translateY(8px) scale(.985)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 170, easing: 'cubic-bezier(.2,.82,.2,1)' },
      )
    }
    dialog.querySelector<HTMLElement>('[data-focus]')?.focus()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={twMerge(
        'm-auto max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-[27rem] overflow-x-hidden overflow-y-auto overscroll-contain rounded-[22px] bg-white text-ink shadow-panel ring-1 ring-ink/5 backdrop:bg-ink/25 backdrop:backdrop-blur-[2px]',
        wide &&
          'relative h-[min(46rem,94dvh)] max-w-[64rem] overflow-hidden md:h-[min(43rem,89dvh)] md:w-[calc(100%-3rem)]',
      )}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        onDismiss()
      }}
      onPointerDown={(event) => {
        if (event.target !== event.currentTarget) return
        const box = event.currentTarget.getBoundingClientRect()
        if (
          event.clientX < box.left ||
          event.clientX > box.right ||
          event.clientY < box.top ||
          event.clientY > box.bottom
        )
          onDismiss()
      }}
    >
      <header
        className={
          wide
            ? 'absolute top-2 right-2 z-10 md:top-4 md:right-4'
            : 'flex items-center gap-2.5 border-b border-line/75 py-3 pr-3.5 pl-5 sm:py-4 sm:pr-4 sm:pl-6'
        }
      >
        {Icon && <Icon size={18} className="text-muted" strokeWidth={1.8} />}
        <h2
          className={wide ? 'sr-only' : 'font-display text-lg font-bold tracking-tight'}
          id={titleId}
        >
          {title}
        </h2>
        <Button
          variant="icon"
          className="ml-auto rounded-full bg-soft/80 hover:bg-stone-200"
          onClick={onDismiss}
          aria-label="Close"
        >
          <X size={17} />
        </Button>
      </header>
      {wide ? children : <div className="p-5 sm:p-6">{children}</div>}
    </dialog>
  )
}

export function useOperation() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function run(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(false)
    }
  }
  return {
    busy,
    run,
    error: error && (
      <p className="text-sm text-danger" role="alert">
        {error}
      </p>
    ),
  }
}

const tones = {
  gray: {
    dot: 'bg-stone-500',
    tag: 'bg-stone-100 text-stone-700',
    mark: 'border-dashed border-[#878883]',
  },
  blue: { dot: 'bg-blue-500', tag: 'bg-[#e5f0ff] text-[#285ba7]', mark: 'border-blue-500' },
  violet: {
    dot: 'bg-[#8b6bdc]',
    tag: 'bg-[#efe9fe] text-[#6c47b3]',
    mark: 'border-[#8b6bdc] bg-conic from-[#8b6bdc] from-75% to-transparent to-75%',
  },
  orange: {
    dot: 'bg-amber-500',
    tag: 'bg-[#ffefda] text-[#975619]',
    mark: 'border-[#e99d36] bg-linear-to-r from-transparent from-50% to-[#e99d36] to-50%',
  },
  green: {
    dot: 'bg-[#379a75]',
    tag: 'bg-[#dff4ea] text-[#207553]',
    mark: 'border-[#379a75] bg-[#379a75] text-white',
  },
  rose: { dot: 'bg-rose-500', tag: 'bg-[#ffe7eb] text-[#b53951]', mark: 'border-rose-500' },
} satisfies Record<Color, { dot: string; tag: string; mark: string }>

export function Swatches({ value, onSelect }: { value: Color; onSelect: (c: Color) => void }) {
  return (
    <div className="flex flex-wrap gap-3">
      {colors.map((color) => (
        <button
          key={color}
          type="button"
          className={twMerge(
            'grid size-7 place-items-center rounded-full text-white ring-ink/30 ring-offset-2 hover:opacity-80 aria-pressed:ring-2',
            tones[color].dot,
          )}
          aria-label={color}
          aria-pressed={color === value}
          title={color}
          onClick={() => onSelect(color)}
        >
          {color === value && <Check size={15} strokeWidth={3} />}
        </button>
      ))}
    </div>
  )
}

export function Tag({ label, removable }: { label: Label; removable?: boolean }) {
  return (
    <span
      className={twMerge(
        'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px]/4 font-semibold wrap-anywhere',
        tones[label.color].tag,
      )}
    >
      {label.name}
      {removable && <X size={13} />}
    </span>
  )
}

export function ListMark({ color }: { color: Color }) {
  return (
    <span
      aria-hidden="true"
      className={twMerge(
        'grid size-3.5 shrink-0 place-items-center rounded-full border-2',
        tones[color].mark,
      )}
    >
      {color === 'green' && <Check size={10} strokeWidth={3.2} />}
    </span>
  )
}

export function OperationButtons({
  onCancel,
  busy,
  children,
}: {
  onCancel: () => void
  busy?: boolean
  children: ReactNode
}) {
  return (
    <div className="ml-auto flex items-center justify-end gap-2">
      <Button variant="secondary" onClick={onCancel}>
        Cancel
      </Button>
      <Button type="submit" disabled={busy}>
        {busy ? 'Saving…' : children}
      </Button>
    </div>
  )
}
