import { useMutation } from '@tanstack/react-query'
import { useRef, useState, type CSSProperties } from 'react'
import type { Snapshot } from '../api'
import type { Submit } from '../board-events'
import { CardComposer } from './composer'
import { Edit } from './icons'
import { AddList } from './list-form'
import { ListIconGlyph } from './list-icons'
import { MoveButton, useMovement } from './movement'
import { listPalette } from './palette'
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

export function Canvas({ view, submit }: { view: Snapshot; submit: Submit }) {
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
      <div className="lanes" aria-label="Board lists" role="region">
        {view.lists.map((list) => {
          const cards = groups.get(list.id) ?? []
          return (
            <section
              key={list.id}
              className="lane"
              aria-labelledby={'lane-' + list.id}
              style={{ '--accent': listPalette[list.color] } as CSSProperties}
            >
              <div className="lane-title">
                <span className="lane-icon">
                  {list.icon === 'none' ? <span /> : <ListIconGlyph icon={list.icon} size={18} />}
                </span>
                <h2 id={'lane-' + list.id}>{list.title}</h2>
                <span className="lane-count">{cards.length}</span>
                <MoveButton item={list} actions={actions} />
              </div>
              <div className="lane-cards">
                {cards.map((card) => (
                  <article key={card.id} className="task">
                    <span>{card.title}</span>
                    <MoveButton item={card} actions={actions} />
                  </article>
                ))}
                <CardComposer list={list} submit={submit} />
              </div>
            </section>
          )
        })}
        <AddList submit={submit} empty={!view.lists.length} />
      </div>
    </>
  )
}
