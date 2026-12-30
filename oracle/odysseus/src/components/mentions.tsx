import { type KeyboardEvent, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { Person } from '../client/use-board-roster'
import { useWorkspace } from '../client/workspace'
import { PersonTipTrigger } from './person-tips'
import { Avatar } from './workspace-menus'

type Anchor = () => { left: number; top: number; bottom: number } | undefined
type PickerOptions = {
  query?: string
  remaining?: number
  select: (person: Person) => void
  dismiss: () => void
  anchor?: Anchor
}

// Rich editors live inside scrolling sheets. Use the browser's top layer so
// the list stays inside the dialog for focus but escapes its clipping edges.
function usePlacement(anchor?: Anchor) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !anchor) return
    if (!el.matches(':popover-open')) el.showPopover()
    function position() {
      const rect = anchor?.()
      if (!el || !rect) return
      const viewport = window.visualViewport
      const top = viewport?.offsetTop ?? 0
      const below = top + (viewport?.height ?? window.innerHeight) - rect.bottom - 16
      const above = rect.top - top - 16
      const up = below < 260 && above > below
      el.style.maxHeight = Math.max(80, up ? above : below) + 'px'
      el.style.top = (up ? rect.top - el.offsetHeight - 6 : rect.bottom + 6) + 'px'
      el.style.left =
        Math.max(8, Math.min(rect.left, window.innerWidth - el.offsetWidth - 8)) + 'px'
    }
    const observer = new ResizeObserver(position)
    observer.observe(el)
    position()
    window.addEventListener('scroll', position, true)
    window.addEventListener('resize', position)
    window.visualViewport?.addEventListener('resize', position)
    window.visualViewport?.addEventListener('scroll', position)
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', position, true)
      window.removeEventListener('resize', position)
      window.visualViewport?.removeEventListener('resize', position)
      window.visualViewport?.removeEventListener('scroll', position)
    }
  }, [anchor])
  return ref
}

export function useMentionPicker({
  query,
  remaining = Infinity,
  select,
  dismiss,
  anchor,
}: PickerOptions) {
  const { viewer, roster, people } = useWorkspace()
  const [choice, setChoice] = useState<{ query: string; id: string }>()
  const listId = useId()
  const open = query !== undefined
  const popup = usePlacement(open ? anchor : undefined)
  const { members, refresh, failed } = roster
  useEffect(() => {
    if (open && !members && !failed) void refresh()
    if (!open) setChoice(undefined)
  }, [open, members, refresh, failed])
  const here = new Set(people.map((person) => person.id))
  const matches = open
    ? [...(members?.values() ?? [])]
        .filter(
          (person) =>
            person.id !== viewer.id &&
            (person.name.toLowerCase().includes(query) ||
              person.email.toLowerCase().includes(query)),
        )
        .toSorted((a, b) => Number(here.has(b.id)) - Number(here.has(a.id)))
    : []
  const available = matches.filter((person) => person.name.length + 1 <= remaining)
  const active =
    available.find((person) => choice?.query === query && choice?.id === person.id) ?? available[0]
  const activeId = active && listId + active.id
  useLayoutEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' })
  }, [activeId])

  function keyDown(event: KeyboardEvent) {
    if (
      !open ||
      event.nativeEvent.isComposing ||
      event.shiftKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey
    )
      return false
    const key = event.key
    if (key === 'Escape') dismiss()
    else if (active && (key === 'ArrowDown' || key === 'ArrowUp')) {
      const i =
        (available.indexOf(active) + (key === 'ArrowUp' ? -1 : 1) + available.length) %
        available.length
      const next = available[i]
      if (next) setChoice({ query, id: next.id })
    } else if (active && (key === 'Enter' || key === 'Tab')) select(active)
    else if (key !== 'Enter' || members || failed) return false
    event.preventDefault()
    event.stopPropagation()
    return true
  }

  const menu = open && (
    <div
      ref={popup}
      popover={anchor ? 'manual' : undefined}
      className={`flex flex-col overflow-hidden rounded-2xl border border-line bg-white in-[.board-chat]:bg-soft p-1.5 text-ink shadow-panel ${anchor ? 'fixed inset-auto m-0 w-[min(19rem,94vw)]' : 'absolute inset-x-0 bottom-full z-10 mb-2'}`}
    >
      <div className="px-2.5 py-2 text-xs font-semibold">Mention a member</div>
      <div
        id={listId}
        role="listbox"
        aria-label="Board members"
        className="min-h-0 max-h-[min(16.25rem,35dvh)] overflow-y-auto overscroll-contain [scrollbar-width:thin]"
      >
        {available.map((person) => (
          <button
            type="button"
            tabIndex={-1}
            onMouseDown={(e) => e.preventDefault()}
            key={person.id}
            id={listId + person.id}
            role="option"
            aria-selected={active === person}
            onClick={() => select(person)}
            className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-soft aria-selected:bg-violet-50 aria-selected:text-accent in-[.board-chat]:hover:bg-line in-[.board-chat]:aria-selected:bg-neutral-700"
          >
            <span className="relative shrink-0">
              <Avatar
                name={person.name}
                image={person.image}
                className="size-8 text-xs in-[.board-chat]:text-black"
              />
              {here.has(person.id) && (
                <span
                  className="absolute right-0 bottom-0 size-2 rounded-full bg-success ring-2 ring-white in-[.board-chat]:ring-soft"
                  title="Here now"
                />
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{person.name}</span>
              <span className="block truncate text-xs text-muted">{person.email}</span>
            </span>
          </button>
        ))}
      </div>
      {!active && (
        <div role="status" className="px-2.5 py-2 text-sm text-muted">
          {failed ? (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void refresh()}
            >
              Couldn’t load members. Retry
            </button>
          ) : !members ? (
            'Loading members…'
          ) : matches.length ? (
            'Not enough space for this mention'
          ) : (
            'No matching members'
          )}
        </div>
      )}
    </div>
  )
  return { keyDown, menu, activeId, listId: open ? listId : undefined }
}

export function MentionTag({
  memberId,
  name,
  mine,
}: {
  memberId?: string | null
  name: string
  mine: boolean
}) {
  const tag = (
    <mark
      className="mention-tag"
      data-mine={mine || undefined}
      data-mention={memberId ?? undefined}
      title={mine ? 'Mentioned you' : undefined}
    >
      @{name}
    </mark>
  )
  // A mention keeps the identity it was written with, so the card can name a
  // member the roster has since dropped.
  if (!memberId) return tag
  return <PersonTipTrigger tip={{ memberId, name }} render={tag} />
}
