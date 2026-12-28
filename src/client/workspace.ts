import { createContext, useContext } from 'react'
import type { Card } from '../domain/model'
import type { useBoard } from './use-board'

export type Panel =
  | { kind: 'boards' | 'new-board' | 'settings' | 'search' | 'filter' | 'help' | 'share' }
  | { kind: 'list'; id?: string }
  | { kind: 'new-card'; listId?: string }
  | { kind: 'card' | 'move'; id: string }
  | { kind: 'delete-card' | 'delete-list' | 'delete-board'; id: string }

export type Filter = { done: 'all' | 'open' | 'done'; label: string; dated: boolean }
export const noFilter: Filter = { done: 'all', label: '', dated: false }

export function matches(card: Card, filter: Filter) {
  return (
    (filter.done === 'all' || (filter.done === 'done') === card.completed) &&
    (!filter.label || card.labels.some((label) => label.name === filter.label)) &&
    (!filter.dated || !!card.dueDate)
  )
}

type Workspace = ReturnType<typeof useBoard> & {
  show: (panel: Panel | null) => void
  notify: (message: string) => void
  filter: Filter
  setFilter: (filter: Filter) => void
}

export const BoardContext = createContext<Workspace | null>(null)
export function useWorkspace() {
  const workspace = useContext(BoardContext)
  if (!workspace) throw new Error('Expected an open board')
  return workspace
}
