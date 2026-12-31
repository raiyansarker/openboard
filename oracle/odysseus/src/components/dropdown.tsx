import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectTrigger,
} from '@ui-sdk/react/select'
import type { ReactNode } from 'react'
import { twMerge } from 'tailwind-merge'
import { Check, ChevronDown } from './icons'
import { controlSizes, type ControlSize } from './ui'

const appearances = {
  field: 'ui-field w-full',
  pill: 'rounded-full border border-line bg-white px-3 text-sm font-medium shadow-card hover:border-ink/25',
  inline: 'rounded-full px-2 text-[13px] font-medium hover:bg-ink/5 aria-expanded:bg-ink/5',
  soft: 'rounded-lg bg-soft px-2 text-[13px] font-semibold hover:bg-ink/10 aria-expanded:bg-accent/10',
}

type Option<T> = {
  value: T
  label: string
  icon?: ReactNode
  description?: string
}

export function Dropdown<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
  appearance = 'field',
  controlSize = 'md',
  className,
}: {
  label: string
  value: T
  options: readonly Option<T>[]
  onChange: (value: T) => void
  disabled?: boolean
  appearance?: keyof typeof appearances
  controlSize?: ControlSize
  className?: string
}) {
  const current = options.find((option) => option.value === value)
  return (
    <Select
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        const option = options.find((item) => item.value === next)
        if (option && option.value !== value) onChange(option.value)
      }}
    >
      <SelectTrigger
        aria-label={label}
        className={twMerge(
          'flex min-w-0 max-w-full items-center gap-2 text-left text-ink transition-colors aria-expanded:border-accent disabled:opacity-50',
          appearances[appearance],
          controlSizes[controlSize],
          className,
        )}
      >
        {!current?.description && current?.icon}
        <span className="flex-1 truncate">{current?.label ?? value}</span>
        <ChevronDown size={15} className="shrink-0 text-muted" />
      </SelectTrigger>
      <SelectContent
        align={appearance === 'pill' || appearance === 'inline' ? 'end' : 'start'}
        sideOffset={6}
        collisionPadding={8}
        className={twMerge(
          'z-50 max-h-[min(20rem,var(--available-height))] max-w-[min(calc(100vw-1rem),var(--available-width))] overflow-y-auto overscroll-contain rounded-2xl border border-line bg-white p-1.5 text-ink shadow-panel',
          appearance === 'field' ? 'w-(--anchor-width)' : 'w-max min-w-(--anchor-width)',
        )}
      >
        {options.map((option) => (
          <SelectItem
            key={option.value}
            value={option.value}
            label={option.label}
            className="flex min-h-10 cursor-pointer items-center gap-2 rounded-xl px-2.5 py-2 text-[13px] font-medium data-highlighted:bg-accent/10 data-highlighted:text-accent"
          >
            {option.icon}
            <span className="min-w-0 flex-1 wrap-anywhere">
              {option.label}
              {option.description && (
                <span className="block text-xs font-normal text-muted">{option.description}</span>
              )}
            </span>
            <SelectItemIndicator className="shrink-0 text-accent">
              <Check size={16} />
            </SelectItemIndicator>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
