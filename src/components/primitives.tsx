import {
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogTitle,
  DialogViewport,
} from '@ui-sdk/react/dialog'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { twMerge } from 'tailwind-merge'
import { errorText } from '../client/api'
import {
  type Color,
  colors,
  type Label,
  type ListColor,
  type ListIcon,
  listPalette,
} from '../domain/model'
import { Check, Close, Empty, Half, type IconComponent, Quarter, ThreeQuarter } from './icons'
import { ListIconGlyph } from './list-icons'
import { Button } from './ui'

export function Modal({
  title,
  icon: Icon,
  children,
  onDismiss,
  wide = false,
  finalFocus,
  headerActions,
  className,
}: {
  title: string
  icon?: IconComponent
  children: ReactNode
  onDismiss: () => void
  wide?: boolean
  finalFocus?: string
  headerActions?: ReactNode
  className?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const box = ref.current
    if (!box || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    box.animate(
      [
        { opacity: 0, transform: 'translateY(8px) scale(.985)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 170, easing: 'cubic-bezier(.2,.82,.2,1)' },
    )
  }, [])
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        // Escape, an outside press and a close part all land here.
        if (!open) onDismiss()
      }}
    >
      <DialogBackdrop className="bg-ink/25 backdrop-blur-[2px]" />
      <DialogViewport
        className={twMerge(
          'fixed inset-0 overflow-y-auto p-3 md:p-6',
          // A wide dialog is a working sheet, not an alert: anchoring it near
          // the top keeps the person's place on the board and stops the panel
          // from jumping as its content grows.
          wide
            ? 'flex justify-center p-2 pt-[3dvh] sm:p-5 sm:pt-[5dvh] sheet:px-8 sheet:pt-[6dvh]'
            : 'grid place-items-center',
        )}
      >
        <DialogContent
          ref={ref}
          initialFocus="[data-focus]"
          finalFocus={finalFocus}
          className={twMerge(
            'relative max-h-[92dvh] w-full max-w-[27rem] overflow-x-hidden overflow-y-auto overscroll-contain rounded-[22px] border-0 bg-white p-0 text-ink shadow-panel ring-1 ring-ink/5 outline-none',
            wide &&
              'h-[94dvh] max-h-[94dvh] max-w-[42rem] overflow-hidden rounded-[18px] sm:h-[min(48rem,90dvh)] sheet:h-[min(48rem,88dvh)] sheet:max-w-[86rem] sheet:rounded-[22px]',
            className,
          )}
        >
          <header
            className={
              wide
                ? 'absolute top-2 right-2 z-10 sm:top-3 sm:right-4'
                : 'flex items-center gap-2.5 border-b border-line/75 py-3 pr-3.5 pl-5 sm:py-4 sm:pr-4 sm:pl-6'
            }
          >
            {Icon && <Icon size={18} className="text-muted" />}
            <DialogTitle
              className={
                wide ? 'sr-only' : 'shrink-0 font-display text-lg font-bold tracking-tight'
              }
            >
              {title}
            </DialogTitle>
            {headerActions}
            <Button
              variant="icon"
              className="ml-auto rounded-full bg-soft/80 hover:bg-stone-200"
              onClick={onDismiss}
              aria-label="Close"
            >
              <Close size={17} />
            </Button>
          </header>
          {wide ? children : <div className="p-5 sm:p-6">{children}</div>}
        </DialogContent>
      </DialogViewport>
    </Dialog>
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

const labelStyles = {
  sky: 'bg-sky-50 text-sky-700',
  teal: 'bg-teal-50 text-teal-700',
  lime: 'bg-lime-50 text-lime-700',
  amber: 'bg-amber-50 text-amber-700',
  red: 'bg-red-50 text-red-700',
  pink: 'bg-pink-50 text-pink-700',
  gray: 'bg-stone-100 text-stone-700',
  blue: 'bg-[#e5f0ff] text-[#285ba7]',
  violet: 'bg-[#efe9fe] text-[#6c47b3]',
  orange: 'bg-[#ffefda] text-[#975619]',
  green: 'bg-[#dff4ea] text-[#207553]',
  rose: 'bg-[#ffe7eb] text-[#b53951]',
} satisfies Record<Color, string>

export function Swatches({ value, onSelect }: { value: Color; onSelect: (c: Color) => void }) {
  return (
    <div className="grid grid-cols-6 gap-1.5 p-1">
      {colors.map((color) => (
        <button
          key={color}
          type="button"
          className="grid h-7 place-items-center rounded-md ring-ink/60 ring-offset-2 hover:brightness-95 aria-pressed:ring-2"
          style={{ backgroundColor: listPalette[color], color: paletteInk(color) }}
          aria-label={color}
          aria-pressed={color === value}
          title={color}
          onClick={() => onSelect(color)}
        >
          {color === value && <Check size={15} strokeWidth={2} />}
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
        labelStyles[label.color],
      )}
    >
      {label.name}
      {removable && <Close size={13} />}
    </span>
  )
}

export type ListStage = { index: number; count: number }

const stageMarks = {
  empty: Empty,
  quarter: Quarter,
  half: Half,
  threequarter: ThreeQuarter,
  check: Check,
}

// A board whose lists have no icon still needs to hint how far each list sits
// along the flow. The mark follows the list's position, not its colour, so a
// board recoloured to plum still reads empty, quarter, half, three quarters,
// done instead of five identical rings.
function stageMark({ index, count }: ListStage): keyof typeof stageMarks {
  if (count < 2 || index === 0) return 'empty'
  const ratio = index / (count - 1)
  if (ratio >= 0.99) return 'check'
  if (ratio < 0.4) return 'quarter'
  if (ratio < 0.75) return 'half'
  return 'threequarter'
}

export function ListMark({
  color,
  icon = 'none',
  stage,
}: {
  color: ListColor
  icon?: ListIcon
  stage?: ListStage
}) {
  const tint = listPalette[color]
  const mark = icon === 'none' ? stageMark(stage ?? { index: 0, count: 1 }) : icon
  const Mark = icon === 'none' ? stageMarks[mark as keyof typeof stageMarks] : undefined
  // The list colour strokes the glyph itself. A chip background would bury the
  // thin hand-drawn lines at 16px and fight the header text.
  return (
    <span
      aria-hidden="true"
      data-mark={mark}
      className="grid size-5 shrink-0 place-items-center"
      style={{ color: tint }}
    >
      {Mark ? <Mark size={16} /> : <ListIconGlyph icon={icon} size={16} />}
    </span>
  )
}

export function paletteInk(color: ListColor) {
  const hex = listPalette[color]
  function channel(start: number) {
    const value = Number.parseInt(hex.slice(start, start + 2), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
  return luminance > 0.22 ? '#252523' : '#ffffff'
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
