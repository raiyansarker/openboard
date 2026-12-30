import { useMutation } from '@tanstack/react-query'
import { useState, type KeyboardEvent } from 'react'
import type { BoardList, Card, Snapshot } from '../api'
import type { BoardCommand, Submit } from '../board-events'
import { Confirm } from '../confirm'
import { MoveHorizontal } from './icons'

export type Move = Extract<BoardCommand, { type: 'list.move' | 'card.move' }>
export type Item = Card | BoardList

function siblings(view: Snapshot, item: Item) {
  return 'listId' in item ? view.cards.filter((card) => card.listId === item.listId) : view.lists
}

function following(items: Item[], id: string) {
  const index = items.findIndex((item) => item.id === id)
  return index < 0 ? undefined : (items[index + 1]?.id ?? null)
}

// Position is expressed by the next sibling in the destination, excluding
// the item being moved. Another user's insertion won't change that target.
export function destination(
  view: Snapshot,
  item: Item,
  beforeId: string | null,
  listId?: string,
): Move | undefined {
  if (beforeId === item.id) return
  const next = following(siblings(view, item), item.id)
  if (next === undefined) return
  if ('listId' in item) {
    if (!listId || (listId === item.listId && beforeId === next)) return
    if (!view.lists.some((list) => list.id === listId)) return
    if (beforeId && !view.cards.some((card) => card.id === beforeId && card.listId === listId))
      return
    return { type: 'card.move', id: item.id, listId, beforeId }
  }
  if (next === beforeId || (beforeId && !view.lists.some((list) => list.id === beforeId))) return
  return { type: 'list.move', id: item.id, beforeId }
}

function step(view: Snapshot, item: Item, key: string) {
  const items = siblings(view, item)
  const index = items.findIndex((value) => value.id === item.id)
  const horizontal = key === 'ArrowLeft' || key === 'ArrowRight'
  const offset = key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 1
  if ('listId' in item && horizontal) {
    const column = view.lists.findIndex((list) => list.id === item.listId)
    const target = view.lists[column + offset]
    if (!target) return
    const next = view.cards.filter((card) => card.listId === target.id)[index]
    return destination(view, item, next?.id ?? null, target.id)
  }
  if (!('listId' in item) && !horizontal) return
  if (!items[index + offset]) return
  const before = items[index + (offset === 1 ? 2 : -1)]?.id ?? null
  return destination(view, item, before, 'listId' in item ? item.listId : undefined)
}

export function useMovement(view: Snapshot, submit: Submit) {
  const [selected, setSelected] = useState<string>()
  const [notice, setNotice] = useState('')
  const mutation = useMutation({
    mutationFn: (move: Move) => submit(move),
    onSuccess: (_, move) => {
      setSelected(undefined)
      setNotice(move.type === 'list.move' ? 'List moved.' : 'Card moved.')
      requestAnimationFrame(() => {
        const handle = document.getElementById('move-' + move.id)
        handle?.focus({ preventScroll: true })
        handle?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      })
    },
  })
  function move(command: Move | undefined) {
    if (!command || mutation.isPending) return
    setNotice('')
    mutation.mutate(command)
  }
  function open(item: Item) {
    if (mutation.isPending) return
    mutation.reset()
    setSelected(item.id)
  }
  const selectedItem =
    view.lists.find((item) => item.id === selected) ??
    view.cards.find((item) => item.id === selected)
  const dialog = selectedItem && (
    <MoveDialog
      key={selectedItem.id}
      item={selectedItem}
      view={view}
      move={move}
      busy={mutation.isPending}
      error={mutation.error}
      close={() => {
        mutation.reset()
        setSelected(undefined)
      }}
    />
  )
  function keyDown(event: KeyboardEvent<HTMLButtonElement>, item: Item) {
    if (
      !event.shiftKey ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      !event.key.startsWith('Arrow')
    )
      return
    event.preventDefault()
    if (!event.repeat) move(step(view, item, event.key))
  }
  return {
    move,
    open,
    keyDown,
    dialog,
    busy: mutation.isPending,
    notice,
    error: !selectedItem ? mutation.error : null,
    dismiss: mutation.reset,
  }
}
export type Movement = ReturnType<typeof useMovement>

export function MoveButton({ item, actions }: { item: Item; actions: Movement }) {
  const kind = 'listId' in item ? 'card' : 'list'
  return (
    <button
      className="quiet move-handle"
      id={'move-' + item.id}
      aria-label={'Move ' + kind + ' ' + item.title}
      title={'Move ' + kind + ' (Shift + arrows)'}
      disabled={actions.busy}
      onClick={() => actions.open(item)}
      onKeyDown={(e) => actions.keyDown(e, item)}
    >
      <MoveHorizontal />
    </button>
  )
}

type DialogProps = {
  item: Item
  view: Snapshot
  busy: boolean
  error: Error | null
  close: () => void
  move: (command: Move | undefined) => void
}
function MoveDialog({ item, view, busy, error, close, move }: DialogProps) {
  const isCard = 'listId' in item
  const [column, setColumn] = useState(isCard ? item.listId : undefined)
  const [before, setBefore] = useState(following(siblings(view, item), item.id) ?? null)
  const choices = (
    isCard ? view.cards.filter((card) => card.listId === column) : view.lists
  ).filter((entry) => entry.id !== item.id)
  const validTarget = !before || choices.some((target) => target.id === before)
  const validList = !isCard || view.lists.some((target) => target.id === column)
  const command = destination(view, item, before, column)
  return (
    <Confirm
      title={isCard ? 'Move card' : 'Move list'}
      action="Move"
      busy={busy}
      disabled={!command}
      error={error}
      onCancel={close}
      onConfirm={() => move(command)}
    >
      <p className="move-title">{item.title}</p>
      {isCard && (
        <label className="move-field">
          List
          <select
            value={column}
            disabled={busy}
            onChange={(e) => {
              setColumn(e.currentTarget.value)
              setBefore(null)
            }}
          >
            {!validList && (
              <option value={column} disabled>
                Choose another list
              </option>
            )}
            {view.lists.map((list) => (
              <option key={list.id} value={list.id}>
                {list.title}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="move-field">
        Position
        <select
          value={before ?? ''}
          disabled={busy || !validList}
          onChange={(e) => setBefore(e.currentTarget.value || null)}
        >
          {!validTarget && (
            <option disabled value={before ?? ''}>
              Choose a new position
            </option>
          )}
          {choices.map((entry, index) => (
            <option key={entry.id} value={entry.id}>
              {index + 1} · Before {entry.title}
            </option>
          ))}
          <option value="">
            {choices.length + 1} · {choices.length ? 'At the end' : 'First position'}
          </option>
        </select>
      </label>
    </Confirm>
  )
}
