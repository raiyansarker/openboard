import { useCallback, useEffect, useRef, useState } from 'react'
import type { Card } from '../domain/model'
import { boardRoster } from '../server/queries'

export type Person = NonNullable<Awaited<ReturnType<typeof boardRoster>>>[number]
export type Roster = ReturnType<typeof useBoardRoster>

export function useBoardRoster(boardId: string, cards: Card[]) {
  const [members, setMembers] = useState<Map<string, Person>>()
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const pending = useRef(false)
  const refresh = useCallback(async () => {
    if (pending.current) return
    pending.current = true
    setLoading(true)
    setFailed(false)
    try {
      const rows = await boardRoster({ data: boardId })
      if (!rows) {
        setMembers(undefined)
        setFailed(true)
      } else setMembers(new Map(rows.map((person) => [person.id, person])))
    } catch {
      setFailed(true)
    } finally {
      pending.current = false
      setLoading(false)
    }
  }, [boardId])

  // Empty boards need no roster until the picker is opened. If a collaborator
  // assigns a new teammate, resolve them even when this tab stays focused.
  useResolveMembers(
    members,
    refresh,
    cards.map((card) => card.assigneeId),
  )
  useEffect(() => {
    if (!members && !failed) return
    window.addEventListener('focus', refresh)
    window.addEventListener('online', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      window.removeEventListener('online', refresh)
    }
  }, [members, failed, refresh])

  function name(id: string | null) {
    if (!id) return 'Unassigned'
    return (
      members?.get(id)?.name ??
      (failed ? 'Name unavailable' : members ? 'Former member' : 'Loading…')
    )
  }

  return { members, loading, failed, refresh, name }
}

// Resolve visible authors and assignees through the same scoped roster. This
// also works for a conversation on a board without any assigned cards.
export function useResolveMembers(
  members: Map<string, Person> | undefined,
  refresh: () => Promise<void>,
  ids: (string | null)[],
) {
  const unresolved = new Set<string>()
  for (const id of ids) {
    if (id && !members?.has(id)) unresolved.add(id)
  }
  // A former member may stay unresolved indefinitely. Track the whole set
  // so that entry cannot hide a second, newly assigned person.
  const unknown = unresolved.size ? JSON.stringify([...unresolved].sort()) : null
  useEffect(() => {
    if (unknown) void refresh()
  }, [unknown, refresh])
}
