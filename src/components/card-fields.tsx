import {
  Combobox,
  ComboboxCreate,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxList,
} from '@ui-sdk/react/combobox'
import {
  CalendarDay,
  CalendarGrid,
  CalendarHeading,
  CalendarNext,
  CalendarPrevious,
  CalendarWeekday,
  CalendarWeekdays,
  CalendarWeeks,
  DatePicker,
  DatePickerClear,
  DatePickerContent,
  DatePickerPreset,
  DatePickerTrigger,
} from '@ui-sdk/react/date-picker'
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from '@ui-sdk/react/popover'
import { useState } from 'react'
import { twMerge } from 'tailwind-merge'
import { addDays, dueLabel, localDay } from '../client/dates'
import { useWorkspace } from '../client/workspace'
import { type Card, type Color, type Cover, covers, type Label } from '../domain/model'
import { AssigneePicker } from './assignee-picker'
import { coverLabels } from './board-design'
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  ChevronDown,
  Close,
  Image,
  Plus,
  Search,
  Tag as TagIcon,
} from './icons'
import { Swatches, Tag } from './primitives'
import { Button } from './ui'

const fieldButton =
  'inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-soft px-2.5 text-[13px] font-medium text-ink hover:bg-ink/10 aria-expanded:bg-accent/10 aria-expanded:text-accent'

const fieldPopup =
  'z-30 max-w-[calc(100vw-1rem)] max-h-(--available-height) overflow-y-auto overscroll-contain rounded-2xl border border-line bg-white p-3 shadow-panel [scrollbar-width:thin]'

function PickerHeading({ title }: { title: string }) {
  return (
    <div className="mb-2 flex items-center justify-between">
      <PopoverTitle className="pl-1 font-display text-[15px] font-semibold">{title}</PopoverTitle>
      <PopoverClose
        aria-label={`Close ${title.toLowerCase()}`}
        className="grid size-7 place-items-center rounded-lg text-muted hover:bg-soft"
      >
        <Close size={15} />
      </PopoverClose>
    </div>
  )
}

export function CoverPicker({
  compact,
  current,
  photo,
  upload,
  choose,
}: {
  compact?: boolean
  current: Cover | null
  photo?: string
  upload?: (file: File) => void
  choose: (cover: Cover | null) => void
}) {
  const [open, setOpen] = useState(false)
  const [preview, setPreview] = useState<Cover>()
  const displayed = preview ?? current
  function pick(cover: Cover | null) {
    choose(cover)
    setOpen(false)
    setPreview(undefined)
  }
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        setPreview(undefined)
      }}
    >
      <PopoverTrigger aria-label="Cover" className={fieldButton}>
        {photo ? (
          <>
            <img className="h-5 w-8 rounded object-cover" src={photo} alt="" />
            Photo <ChevronDown size={14} />
          </>
        ) : current ? (
          <>
            <img className="h-5 w-8 rounded object-cover" src={`/covers/${current}.svg`} alt="" />
            {coverLabels[current]} <ChevronDown size={14} />
          </>
        ) : (
          <>
            {compact ? <Image size={15} /> : <Plus size={14} />}
            {compact ? 'Cover' : 'Add cover'}
          </>
        )}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={6}
        collisionPadding={8}
        className={twMerge(fieldPopup, 'w-96')}
      >
        <PickerHeading title="Cover" />
        {(current || photo) && (
          <img
            src={displayed ? `/covers/${displayed}.svg` : photo}
            alt={displayed ? coverLabels[displayed] : 'Cover photo'}
            className="mb-3 aspect-[2.55] w-full rounded-xl object-cover"
          />
        )}
        <div className="grid grid-cols-3 gap-2">
          {covers.map((cover) => (
            <button
              key={cover}
              type="button"
              aria-pressed={cover === current}
              className="relative rounded-lg p-1 text-xs font-medium hover:bg-soft aria-pressed:bg-accent/10 aria-pressed:text-accent"
              aria-label={`Choose ${cover} cover`}
              onMouseEnter={() => setPreview(cover)}
              onMouseLeave={() => setPreview(undefined)}
              onFocus={() => setPreview(cover)}
              onBlur={() => setPreview(undefined)}
              onClick={() => pick(cover)}
            >
              <img
                src={`/covers/${cover}.svg`}
                alt=""
                className="mb-1.5 aspect-[1.55] w-full rounded-md object-cover"
              />
              {coverLabels[cover]}
              {cover === current && (
                <span className="absolute top-2 right-2 grid size-5 place-items-center rounded-full bg-white text-ink shadow-card">
                  <Check size={13} strokeWidth={2.2} />
                </span>
              )}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-2">
          {upload && (
            <label className="mt-2 inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-soft px-2.5 text-[13px] font-semibold hover:bg-ink/10 has-focus-visible:ring-2 has-focus-visible:ring-accent">
              <Image size={15} />
              {photo ? 'Replace photo' : 'Upload photo'}
              <input
                aria-label="Upload cover photo"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (!file) return
                  upload(file)
                  setOpen(false)
                  setPreview(undefined)
                }}
              />
            </label>
          )}
          {(current || photo) && (
            <Button
              variant="text"
              className="mt-2 px-1 py-1.5 text-muted"
              onClick={() => pick(null)}
            >
              <Close size={14} /> Remove cover
            </Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}

type LabelProps = { selected: Label[]; change: (labels: Label[]) => void }

export function SelectedLabels({ selected, change }: LabelProps) {
  return selected.map((label) => (
    <button
      key={label.name}
      type="button"
      className="max-w-full rounded-lg hover:opacity-75"
      aria-label={`Remove ${label.name}`}
      onClick={() => change(selected.filter((item) => item.name !== label.name))}
    >
      <Tag label={label} removable />
    </button>
  ))
}

export function LabelPicker({ selected, change, compact }: LabelProps & { compact?: boolean }) {
  const { cards } = useWorkspace()
  const [query, setQuery] = useState('')
  const [color, setColor] = useState<Color>('violet')
  const [open, setOpen] = useState(false)
  const atLimit = selected.length >= 6
  const known = new Map<string, Label>()
  for (const card of cards) {
    for (const label of card.labels) known.set(label.name.toLowerCase(), label)
  }
  for (const label of selected) known.set(label.name.toLowerCase(), label)
  const names = selected.map((label) => label.name.toLowerCase())
  const search = query.trim().toLowerCase()
  const creatable = !!search && !atLimit && !known.has(search)
  const option =
    'flex min-h-9 cursor-pointer items-center gap-2 rounded-lg px-2 text-[13px] data-highlighted:bg-soft data-disabled:cursor-default data-disabled:opacity-50'

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        setQuery('')
      }}
    >
      <PopoverTrigger
        aria-label="Labels"
        className={twMerge(
          fieldButton,
          !compact && selected.length > 0 && 'size-8 justify-center px-0',
        )}
      >
        {compact ? <TagIcon size={15} /> : <Plus size={14} />}
        {compact ? 'Labels' : !selected.length && 'Add label'}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        initialFocus="[role=combobox]"
        collisionPadding={8}
        sideOffset={6}
        className={twMerge(fieldPopup, 'w-80')}
      >
        <PickerHeading title="Labels" />
        <Combobox
          open
          multiple
          autoHighlight="always"
          query={query}
          onQueryChange={setQuery}
          value={names}
          onValueChange={(values) => change(values.flatMap((name) => known.get(name) ?? []))}
        >
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
            <ComboboxInput
              aria-label="Find or create a label"
              placeholder="Find or create a label"
              className="min-h-9 pl-9 text-[13px] md:text-[13px]"
              maxLength={32}
            />
          </div>
          <ComboboxList
            aria-label="Labels"
            className="mt-2 max-h-48 space-y-0.5 overflow-y-auto overscroll-contain [scrollbar-width:thin]"
          >
            {Array.from(known, ([name, label]) => (
              <ComboboxItem
                key={name}
                value={name}
                label={label.name}
                disabled={atLimit && !names.includes(name)}
                className={option}
              >
                <Tag label={label} />
                <ComboboxItemIndicator className="ml-auto text-accent">
                  <Check size={16} strokeWidth={2} />
                </ComboboxItemIndicator>
              </ComboboxItem>
            ))}
            {creatable && (
              <ComboboxCreate
                className={option}
                onCreate={(name) => {
                  change([...selected, { name: name.trim(), color }])
                  setQuery('')
                  setOpen(false)
                }}
              >
                <Plus size={14} /> Create <Tag label={{ name: query.trim(), color }} />
              </ComboboxCreate>
            )}
          </ComboboxList>
          {creatable && (
            <div className="mt-2 border-t border-line/70 pt-2">
              <p className="mb-2 px-1 text-xs font-medium text-muted">Label color</p>
              <Swatches value={color} onSelect={setColor} />
            </div>
          )}
          {atLimit && (
            <p className="mt-2 px-1 text-xs text-muted">
              Six labels per card. Remove one to add another.
            </p>
          )}
          {!known.size && !search && (
            <p className="px-1 py-2 text-[13px] text-muted">
              Type a name to create your first label.
            </p>
          )}
        </Combobox>
      </PopoverContent>
    </Popover>
  )
}

export type NewCardOptions = Pick<Card, 'cover' | 'labels' | 'dueDate' | 'assigneeId'>

export function NewCardFields({
  options,
  change,
}: {
  options: NewCardOptions
  change: (options: NewCardOptions) => void
}) {
  const { labels, cover, dueDate } = options
  const setLabels = (labels: Label[]) => change({ ...options, labels })
  return (
    <>
      {labels.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          <SelectedLabels selected={labels} change={setLabels} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <AssigneePicker
          compact
          value={options.assigneeId}
          change={(assigneeId) => change({ ...options, assigneeId })}
        />
        <DueDate
          compact
          value={dueDate}
          setValue={(dueDate) => change({ ...options, dueDate })}
          completed={false}
        />
        <LabelPicker compact selected={labels} change={setLabels} />
        <CoverPicker compact current={cover} choose={(cover) => change({ ...options, cover })} />
      </div>
    </>
  )
}

export function DueDate({
  compact,
  value,
  setValue,
  completed,
}: {
  compact?: boolean
  value: string | null
  setValue: (value: string | null) => void
  completed: boolean
}) {
  const today = useWorkspace().today || localDay(new Date())
  const shortcuts = { Today: today, Tomorrow: addDays(today, 1), 'Next week': addDays(today, 7) }
  return (
    <DatePicker
      value={value}
      onValueChange={(next) => setValue(next ? String(next) : null)}
      closeOnSelect
      today={today}
    >
      <div
        className={twMerge(
          'flex items-center rounded-lg bg-soft text-[13px] font-medium hover:bg-ink/10 has-aria-expanded:bg-accent/10',
          value && value < today && !completed && 'border-danger/15 bg-rose-50 text-danger',
        )}
      >
        <DatePickerTrigger
          aria-label="Due date"
          title={value ?? 'Choose a due date'}
          className="flex min-h-8 items-center justify-center gap-1.5 rounded-lg px-2.5"
        >
          {compact && <Calendar size={15} />}
          {value ? dueLabel(value, today) : compact ? 'Due date' : 'No date'}
          {!compact && !value && <ChevronDown size={14} />}
        </DatePickerTrigger>
        {value && (
          <DatePickerClear
            aria-label="Clear due date"
            title="Clear due date"
            className="mr-1 grid size-6 place-items-center rounded-md hover:bg-ink/10"
          >
            <Close size={14} />
          </DatePickerClear>
        )}
      </div>
      <DatePickerContent
        collisionPadding={8}
        sideOffset={6}
        className={twMerge(fieldPopup, 'w-76')}
      >
        <div className="grid grid-cols-3 gap-1.5 border-b border-line/70 pb-3">
          {Object.entries(shortcuts).map(([label, date]) => (
            <DatePickerPreset
              key={label}
              value={date}
              className="min-h-8 rounded-lg bg-soft text-xs font-semibold hover:bg-ink/10 data-selected:bg-accent/10 data-selected:text-accent"
            >
              {label}
            </DatePickerPreset>
          ))}
        </div>
        <div className="mt-2 mb-1 flex items-center justify-between">
          <CalendarPrevious
            aria-label="Previous month"
            className="grid size-8 place-items-center rounded-lg hover:bg-soft"
          >
            <ArrowLeft />
          </CalendarPrevious>
          <CalendarHeading className="font-display text-sm font-semibold" />
          <CalendarNext
            aria-label="Next month"
            className="grid size-8 place-items-center rounded-lg hover:bg-soft"
          >
            <ArrowRight />
          </CalendarNext>
        </div>
        <CalendarGrid className="w-full table-fixed border-separate border-spacing-0.5 text-center">
          <CalendarWeekdays>
            {(index: number) => (
              <CalendarWeekday
                key={index}
                index={index}
                className="h-6 text-[11px] font-semibold text-muted"
              />
            )}
          </CalendarWeekdays>
          <CalendarWeeks>
            {(cell) => (
              <CalendarDay
                key={cell.date}
                value={cell.date}
                className="h-8 cursor-pointer rounded-lg text-[13px] font-medium tabular-nums hover:bg-soft focus-visible:-outline-offset-1 data-outside:text-stone-400 data-today:bg-accent/10 data-today:font-bold data-today:text-accent aria-selected:bg-accent aria-selected:text-white"
              />
            )}
          </CalendarWeeks>
        </CalendarGrid>
      </DatePickerContent>
    </DatePicker>
  )
}
