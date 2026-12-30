import { useMutation } from '@tanstack/react-query'
import { lazy, Suspense, useRef, useState } from 'react'
import type { Card, Snapshot } from '../api'
import type { Submit } from '../board-events'
import { CardComposer } from './composer'
import { useRoster } from './card-fields'
import { Edit } from './icons'
import { ListSettings } from './list-settings'
import { AddList } from './list-form'
import { DragBoard, DraggableCard, DraggableList, ListEnd } from './drag'
import { useMovement } from './movement'
import './canvas.css'

export function BoardTitle({ title, submit }: { title: string; submit: Submit }) {
  const [draft, setDraft] = useState<string>()
  const trigger = useRef<HTMLButtonElement>(null)
  function close() {
    setDraft(undefined)
    requestAnimationFrame(() => trigger.current?.focus())
  }
  const rename = useMutation({
    mutationFn: (value: string) => submit({ type: 'board.rename', title: value }),
    onSuccess: close,
  })
  if (draft === undefined)
    return (
      <h1>
        <button
          className="board-title"
          ref={trigger}
          title="Rename board"
          onClick={() => {
            rename.reset()
            setDraft(title)
          }}
        >
          {title}
          <Edit size={17} />
        </button>
      </h1>
    )
  return (
    <form
      className="board-rename"
      onSubmit={(event) => {
        event.preventDefault()
        if (!draft.trim() || rename.isPending) return
        if (draft.trim() === title) close()
        else rename.mutate(draft.trim())
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !rename.isPending && !event.nativeEvent.isComposing) close()
      }}
    >
      <input
        autoFocus
        onFocus={(e) => e.currentTarget.select()}
        value={draft}
        required
        maxLength={100}
        aria-label="Board name"
        onChange={(e) => setDraft(e.currentTarget.value)}
        readOnly={rename.isPending}
      />
      <button disabled={rename.isPending || !draft.trim()}>Save</button>
      <button type="button" className="quiet" disabled={rename.isPending} onClick={close}>
        Cancel
      </button>
      {rename.error && <p role="alert">{rename.error.message}</p>}
    </form>
  )
}

const CardEditor = lazy(() => import('./card-editor'))

export function Canvas({
  view,
  submit,
  editing,
  select,
}: {
  view: Snapshot
  submit: Submit
  editing?: string
  select: (id?: string) => void
}) {
  const roster = useRoster(view.board.id)
  const people = new Map(roster.data?.map((person) => [person.id, person]))
  const selected = view.cards.find((card) => card.id === editing)
  const toggle = useMutation({
    mutationFn: (card: Card) =>
      submit({
        type: 'card.update',
        id: card.id,
        version: card.version,
        fields: { completed: !card.completed },
      }),
  })
  const actions = useMovement(view, submit)
  const groups = new Map<string, Snapshot['cards']>()
  for (const card of view.cards) {
    const cards = groups.get(card.listId)
    if (cards) cards.push(card)
    else groups.set(card.listId, [card])
  }
  return (
    <>
      {actions.dialog}
      {selected && (
        <Suspense fallback={<span role="status">Opening card…</span>}>
          <CardEditor
            key={selected.id}
            card={selected}
            submit={submit}
            roster={roster}
            close={() => select()}
          />
        </Suspense>
      )}
      {editing && !selected && (
        <p role="status">
          This card is no longer available.{' '}
          <button className="quiet" onClick={() => select()}>
            Dismiss
          </button>
        </p>
      )}
      {toggle.error && (
        <p role="alert">
          {toggle.error.message}{' '}
          <button className="quiet" onClick={() => toggle.reset()}>
            Dismiss
          </button>
        </p>
      )}
      <span className="visually-hidden" role="status">
        {actions.notice}
      </span>
      {actions.error && (
        <div className="move-error" role="alert">
          {actions.error.message}{' '}
          <button className="quiet" onClick={actions.dismiss}>
            Dismiss
          </button>
        </div>
      )}
      <DragBoard view={view} actions={actions}>
        {view.lists.map((list) => {
          const cards = groups.get(list.id) ?? []
          return (
            <DraggableList
              key={list.id}
              list={list}
              count={cards.length}
              actions={actions}
              settings={
                <ListSettings
                  list={list}
                  count={cards.length}
                  submit={submit}
                  canDelete={view.access.can.deleteList}
                />
              }
            >
              {cards.map((card) => (
                <DraggableCard
                  key={card.id}
                  card={card}
                  actions={actions}
                  assignee={people.get(card.assigneeId ?? '')}
                  open={() => select(card.id)}
                  toggle={() => toggle.mutate(card)}
                  busy={toggle.isPending}
                />
              ))}
              <CardComposer list={list} submit={submit} roster={roster} />
            </DraggableList>
          )
        })}
        <ListEnd>
          <AddList submit={submit} empty={!view.lists.length} />
        </ListEnd>
      </DragBoard>
    </>
  )
}
