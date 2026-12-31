import { createContext, useContext } from 'react'
import { cardAssignees, type Card } from '../domain/model'
import type { useSingleKeys } from './shortcuts'
import type { useBoard } from './use-board'

export type Panel =
  | { kind: 'boards' }
  | { kind: 'share' }
  | { kind: 'search' | 'filter' | 'help' }
  | { kind: 'list'; id?: string }
  | { kind: 'new-card'; listId?: string }
  | { kind: 'card'; id: string; comments?: 'read' | 'write' }
  | { kind: 'move'; id: string }
  | { kind: 'delete-card' | 'delete-list' | 'delete-board'; id: string }

export type Filter = {
  done: 'all' | 'open' | 'done'
  label: string
  dated: boolean
  // Omitted includes everyone. Null shows cards with no assignee.
  assigneeId?: string | null
}
export const noFilter: Filter = { done: 'all', label: '', dated: false }

export function matches(card: Card, filter: Filter) {
  return (
    (filter.done === 'all' || (filter.done === 'done') === card.completed) &&
    (filter.assigneeId === undefined ||
      (filter.assigneeId === null
        ? cardAssignees(card).length === 0
        : cardAssignees(card).includes(filter.assigneeId))) &&
    (!filter.label || card.labels.some((label) => label.name === filter.label)) &&
    (!filter.dated || !!card.dueDate)
  )
}

type Workspace = ReturnType<typeof useBoard> &
  ReturnType<typeof useSingleKeys> & {
    viewer: { id: string; name: string; role: string }
    show: (panel: Panel | null) => void
    today: string
    archived: Card[]
    notify: (message: string, undo?: () => void) => void
    notice: string
    filter: Filter
    setFilter: (filter: Filter) => void
  }

export const BoardContext = createContext<Workspace | null>(null)
export function useWorkspace() {
  const workspace = useContext(BoardContext)
  if (!workspace) throw new Error('Expected an open board')
  return workspace
}
