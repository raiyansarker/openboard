import type { ListIcon } from '../domain/model'

/**
 * Hand-drawn list glyphs.
 *
 * Deliberately inline SVG rather than an icon package: the set is small, it
 * stays readable at 15px, and nothing has to be installed or tree-shaken.
 */

const glyphs: Record<Exclude<ListIcon, 'none'>, string> = {
  flag: 'M5 21V4h10l-2 4h6l-2 5H5',
  clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M12 8v4l3 2',
  star: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1.1 5.8-5.3-2.9-5.3 2.9 1.1-5.8L3.5 9.7l5.9-.8z',
  bolt: 'M13 2.5L5 14h5.5L11 21.5 19 10h-5.5z',
  pin: 'M12 21s7-6.4 7-11a7 7 0 1 0-14 0c0 4.6 7 11 7 11M12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5',
  target:
    'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7M12 11.5a.5.5 0 1 0 0 1 .5.5 0 0 0 0-1',
  check: 'M5 12.5l4.5 4.5L19 7.5',
}

export function ListIconGlyph({
  icon,
  size = 15,
  className,
}: {
  icon: ListIcon
  size?: number
  className?: string
}) {
  if (icon === 'none') return null
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d={glyphs[icon]} />
    </svg>
  )
}

export function IconPicker({
  value,
  onSelect,
}: {
  value: ListIcon
  onSelect: (icon: ListIcon) => void
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {(['none', 'flag', 'clock', 'star', 'bolt', 'pin', 'target', 'check'] as const).map(
        (icon) => (
          <button
            key={icon}
            type="button"
            aria-label={icon === 'none' ? 'No icon' : `Icon ${icon}`}
            aria-pressed={value === icon}
            title={icon}
            onClick={() => onSelect(icon)}
            className="grid size-7 place-items-center rounded-lg border border-line text-muted hover:bg-soft hover:text-ink aria-pressed:border-accent/50 aria-pressed:bg-accent/10 aria-pressed:text-accent"
          >
            {icon === 'none' ? (
              <span className="text-[13px]">—</span>
            ) : (
              <ListIconGlyph icon={icon} />
            )}
          </button>
        ),
      )}
    </div>
  )
}
