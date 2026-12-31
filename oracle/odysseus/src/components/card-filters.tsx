import { useState } from 'react'
import { type Filter, matches, noFilter, useWorkspace } from '../client/workspace'
import { AssigneePicker } from './assignee-picker'
import { Close, Filter as FilterIcon } from './icons'
import { Modal, Tag } from './primitives'
import { Button, CheckLine, PanelForm } from './ui'

const completion = { all: 'All cards', open: 'Incomplete', done: 'Complete' } as const

export function CardFilters() {
  const { filter, setFilter, show, cards } = useWorkspace()
  const [options, setOptions] = useState(filter)
  const labels = new Map(
    cards.flatMap((card) => card.labels.map((label) => [label.name, label] as const)),
  )
  const count = cards.filter((card) => matches(card, options)).length
  const close = () => show(null)
  return (
    <Modal icon={FilterIcon} title="Filter cards" onDismiss={close}>
      <PanelForm
        onSubmit={(event) => {
          event.preventDefault()
          setFilter(options)
          close()
        }}
      >
        <fieldset className="min-w-0">
          <legend className="mb-2 text-[13px] font-semibold">Completion</legend>
          <div className="grid grid-cols-3 rounded-xl bg-soft p-1">
            {(['all', 'open', 'done'] as const).map((done) => (
              <button
                key={done}
                type="button"
                data-focus={options.done === done || undefined}
                aria-pressed={options.done === done}
                className="min-h-9 rounded-lg text-xs font-medium text-muted hover:text-ink aria-pressed:bg-white aria-pressed:font-semibold aria-pressed:text-ink aria-pressed:shadow-card sm:text-[13px] pointer-coarse:min-h-10"
                onClick={() => setOptions({ ...options, done })}
              >
                {completion[done]}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="space-y-2">
          <div className="text-[13px] font-semibold">Assignee</div>
          <AssigneePicker
            filter
            value={options.assigneeId}
            change={(assigneeId) => setOptions({ ...options, assigneeId })}
          />
        </div>
        {labels.size > 0 && (
          <fieldset className="min-w-0">
            <legend className="mb-2 text-[13px] font-semibold">Label</legend>
            <div className="flex max-h-36 flex-wrap gap-2 overflow-y-auto overscroll-contain p-1 -m-1">
              {Array.from(labels.values())
                .toSorted((a, b) => a.name.localeCompare(b.name))
                .map((label) => (
                  <button
                    type="button"
                    key={label.name}
                    aria-pressed={options.label === label.name}
                    className="max-w-full rounded-lg ring-offset-2 hover:brightness-95 aria-pressed:ring-2 aria-pressed:ring-ink"
                    onClick={() =>
                      setOptions({
                        ...options,
                        label: options.label === label.name ? '' : label.name,
                      })
                    }
                  >
                    <Tag label={label} />
                  </button>
                ))}
            </div>
          </fieldset>
        )}
        <CheckLine
          checked={options.dated}
          onChange={(event) => setOptions({ ...options, dated: event.target.checked })}
        >
          Has a due date
        </CheckLine>
        <div className="flex items-center gap-2 border-t border-line pt-4">
          <span role="status" className="mr-auto text-[13px] text-muted tabular-nums">
            {count} of {cards.length} cards
          </span>
          <Button variant="text" onClick={() => setOptions(noFilter)}>
            Reset
          </Button>
          <Button type="submit">Apply filters</Button>
        </div>
      </PanelForm>
    </Modal>
  )
}

export function ActiveFilters() {
  const { filter, setFilter, viewer, roster, show } = useWorkspace()
  const chips: { key: keyof Filter; text: string }[] = []
  if (filter.done !== 'all') chips.push({ key: 'done', text: completion[filter.done] })
  if (filter.assigneeId !== undefined)
    chips.push({
      key: 'assigneeId',
      text: filter.assigneeId === viewer.id ? 'Assigned to me' : roster.name(filter.assigneeId),
    })
  if (filter.label) chips.push({ key: 'label', text: filter.label })
  if (filter.dated) chips.push({ key: 'dated', text: 'Has a due date' })
  return (
    <div
      role="group"
      aria-label="Active filters"
      className="mb-2 flex min-w-0 shrink-0 items-center gap-1.5 px-3.5 text-[13px] font-medium md:pl-20"
    >
      <button
        type="button"
        aria-label="Edit filters"
        onClick={() => show({ kind: 'filter' })}
        className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-charcoal px-2.5 text-white hover:bg-ink"
      >
        <FilterIcon size={14} />
        <span className="hidden sm:inline">Filters</span>
      </button>
      <div className="flex min-w-0 gap-1.5 overflow-x-auto [scrollbar-width:none]">
        {chips.map(({ key, text }) => (
          <button
            type="button"
            key={key}
            aria-label={chips.length === 1 ? 'Clear filters' : `Remove ${text} filter`}
            title={`Remove ${text}`}
            className="flex h-8 min-w-16 max-w-full items-center gap-1.5 rounded-lg bg-white/90 pr-2 pl-2.5 hover:bg-white focus-visible:-outline-offset-2"
            onClick={() => setFilter({ ...filter, [key]: noFilter[key] })}
          >
            <span className="truncate">{text}</span>
            <Close size={13} className="shrink-0 text-muted" />
          </button>
        ))}
      </div>
      {chips.length > 1 && (
        <button
          type="button"
          aria-label="Clear filters"
          className="h-8 shrink-0 rounded-lg bg-white/70 px-2.5 hover:bg-white"
          onClick={() => setFilter(noFilter)}
        >
          Clear<span className="hidden sm:inline"> all</span>
        </button>
      )}
    </div>
  )
}
