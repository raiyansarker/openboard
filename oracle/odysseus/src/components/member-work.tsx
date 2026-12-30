import { Link, useRouteContext } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { dueLabel, useToday } from '../client/dates'
import { assignmentCounts, openAssignments } from '../client/queries'
import { ChevronRight, ListTodo } from './icons'
import { Modal } from './primitives'
import { Button, Hint } from './ui'

export function useMemberWork(id: string) {
  const { organizationId } = useRouteContext({ from: '__root__' })
  const active = id === organizationId
  const [counts, setCounts] = useState<Map<string | null, number>>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!active) return
    let current = true
    if (attempt) setFailed(false)
    assignmentCounts({ data: id })
      .then((rows) => {
        if (!current) return
        if (rows) setCounts(new Map(rows.map(({ id, total }) => [id, total])))
        else setCounts(undefined)
      })
      .catch(() => {
        if (current) setFailed(true)
      })
    return () => {
      current = false
    }
  }, [active, id, attempt])
  return { counts: active ? counts : undefined, failed, refresh: () => setAttempt((n) => n + 1) }
}

type OpenCards = Awaited<ReturnType<typeof openAssignments>>

export function MemberWork({
  organizationId,
  memberId,
  name,
  close,
}: {
  organizationId: string
  memberId: string | null
  name: string
  close: () => void
}) {
  const [cards, setCards] = useState<OpenCards>()
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  const today = useToday()
  useEffect(() => {
    let current = true
    if (attempt) setFailed(false)
    openAssignments({ data: { organizationId, memberId } })
      .then((rows) => {
        if (current) setCards(rows)
      })
      .catch(() => {
        if (current) setFailed(true)
      })
    return () => {
      current = false
    }
  }, [organizationId, memberId, attempt])
  return (
    <Modal title="Open cards" icon={ListTodo} onDismiss={close} className="max-w-lg">
      <p className="text-base font-semibold wrap-anywhere">{name}</p>
      <Hint className="mt-1 mb-3">
        {memberId
          ? 'Open a card to review it or change its assignee.'
          : 'These people have left the organization. Open a card to choose a new assignee.'}
      </Hint>
      {failed ? (
        <Button variant="text" onClick={() => setAttempt((n) => n + 1)}>
          Couldn’t load cards. Retry
        </Button>
      ) : cards === undefined ? (
        <p role="status">Loading cards…</p>
      ) : cards === null ? (
        <Hint>Switch back to this organization to see its cards.</Hint>
      ) : !cards.length ? (
        <Hint>No open cards.</Hint>
      ) : (
        <ul className="divide-y divide-line">
          {cards.map((card) => (
            <li key={card.id}>
              <Link
                to="/b/$boardId"
                params={{ boardId: card.boardId }}
                search={{ card: card.id }}
                className="flex items-center gap-3 rounded-xl px-2 py-3 hover:bg-soft"
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold wrap-anywhere">{card.title}</span>
                  <span className="block truncate text-[13px] text-muted">{card.board}</span>
                </span>
                {card.dueDate && (
                  <time
                    dateTime={card.dueDate}
                    title={card.dueDate}
                    className={`text-xs ${card.dueDate < today ? 'text-danger' : 'text-muted'}`}
                  >
                    {dueLabel(card.dueDate, today)}
                  </time>
                )}
                <ChevronRight size={15} className="text-muted" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )
}
