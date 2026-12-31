import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@ui-sdk/react/popover'
import { useState } from 'react'
import { twMerge } from 'tailwind-merge'
import { navigateResults } from '../client/shortcuts'
import { useWorkspace } from '../client/workspace'
import { MemberMark } from './card-face'
import { Check, ChevronDown, UserIcon, Users } from './icons'
import { SearchInput, Button } from './ui'

type Props =
  | { filter?: false; value: string[]; change: (ids: string[]) => void; compact?: boolean }
  | { filter: true; value?: string | null; change: (id?: string | null) => void; compact?: never }

export function AssigneePicker(props: Props) {
  const { compact, filter } = props
  const value = props.filter ? props.value : (props.value[0] ?? null)
  const selected = props.filter ? [] : props.value
  const checked = (id: string) => (props.filter ? value === id : selected.includes(id))
  const { roster, viewer } = useWorkspace()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const search = query.trim().toLowerCase()
  const people = Array.from(roster.members?.values() ?? []).filter((person) =>
    [person.name, person.email ?? '', person.id === viewer.id ? 'assigned to me' : ''].some(
      (text) => text.toLowerCase().includes(search),
    ),
  )
  const row =
    'flex w-full min-h-10 items-center gap-2.5 rounded-xl px-2 py-1.5 text-left text-[13px] font-medium hover:bg-soft focus-visible:-outline-offset-2 aria-pressed:bg-accent/8 aria-pressed:text-accent'
  function choose(id: string | null | undefined) {
    if (props.filter) props.change(id)
    else if (id !== undefined)
      props.change(
        id === null
          ? []
          : checked(id)
            ? selected.filter((member) => member !== id)
            : [...selected, id],
      )
    if (props.filter || id === null) setOpen(false)
  }
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        setQuery('')
        if (next) void roster.refresh()
      }}
    >
      <PopoverTrigger
        aria-label="Assignee"
        className={twMerge(
          'inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-lg bg-soft px-2.5 text-[13px] font-medium text-ink hover:bg-ink/10 aria-expanded:bg-accent/10',
          filter && 'min-h-10 w-full rounded-xl border border-line bg-white text-sm',
        )}
      >
        {value ? (
          <MemberMark id={value} person={roster.members?.get(value)} />
        ) : compact ? (
          <UserIcon size={15} />
        ) : null}
        <span className="truncate">
          {value === undefined
            ? 'All assignees'
            : filter && value === viewer.id
              ? 'Assigned to me'
              : compact && !value
                ? 'Assign'
                : selected.length > 1
                  ? selected.map(roster.name).join(', ')
                  : roster.name(value)}
        </span>
        {!compact && <ChevronDown size={14} className="ml-auto shrink-0 text-muted" />}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        initialFocus="input"
        collisionPadding={8}
        sideOffset={6}
        className="z-30 max-h-(--available-height) w-80 max-w-[calc(100vw-1rem)] overflow-y-auto overscroll-contain rounded-2xl border border-line bg-white p-2 shadow-panel"
      >
        <PopoverTitle className="sr-only">Choose assignee</PopoverTitle>
        <fieldset className="min-w-0 space-y-1.5" onKeyDown={navigateResults}>
          <SearchInput
            aria-label="Find a teammate"
            placeholder="Search name or email"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <div className="max-h-64 space-y-1 overflow-y-auto overscroll-contain [scrollbar-width:thin]">
            {filter && !search && (
              <button
                type="button"
                className={row}
                aria-pressed={value === undefined}
                onClick={() => choose(undefined)}
              >
                <Users size={18} /> All assignees{' '}
                {value === undefined && <Check size={16} className="ml-auto" />}
              </button>
            )}
            {!search && (
              <button
                type="button"
                className={row}
                aria-pressed={value === null}
                onClick={() => choose(null)}
              >
                <UserIcon size={18} /> Unassigned{' '}
                {value === null && <Check size={16} className="ml-auto" />}
              </button>
            )}
            {!search &&
              roster.members &&
              selected
                .filter((id) => !roster.members?.has(id))
                .map((id) => (
                  <button
                    key={id}
                    type="button"
                    className={row}
                    aria-pressed
                    onClick={() => choose(id)}
                  >
                    Remove former member <Check size={16} className="ml-auto" />
                  </button>
                ))}
            {people.map((person) => (
              <button
                key={person.id}
                data-result
                type="button"
                className={row}
                aria-pressed={checked(person.id)}
                onClick={() => choose(person.id)}
              >
                <MemberMark id={person.id} person={person} />
                <span className="min-w-0">
                  <span className="block truncate font-semibold">
                    {person.id !== viewer.id
                      ? person.name
                      : filter
                        ? 'Assigned to me'
                        : `${person.name} (you)`}
                  </span>
                  <span className="block truncate text-xs font-normal text-muted">
                    {person.email}
                  </span>
                </span>
                {checked(person.id) && <Check size={16} className="ml-auto shrink-0" />}
              </button>
            ))}
            {roster.failed ? (
              <p role="alert" className="p-2 text-[13px] text-muted">
                Couldn’t refresh members.{' '}
                <Button variant="text" onClick={roster.refresh}>
                  Try again
                </Button>
              </p>
            ) : (
              !people.length && (
                <p role="status" className="p-2 text-[13px] text-muted">
                  {roster.loading ? 'Loading members…' : 'No matching teammates.'}
                </p>
              )
            )}
          </div>
        </fieldset>
      </PopoverContent>
    </Popover>
  )
}
