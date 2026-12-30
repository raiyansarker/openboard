import type { CSSProperties } from 'react'
import type { Card } from '../api'
import type { Participant } from '../board-events'
import { Avatar } from '../avatar'
import { AlignLeft, Calendar, ListTodo, Message } from './icons'
import { listPalette } from './palette'
import './card-face.css'

export function DueDate({ date, completed }: { date: string; completed: boolean }) {
  const due = new Date(date + 'T00:00:00')
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const state = completed
    ? ''
    : due < today
      ? 'late'
      : due.getTime() === today.getTime()
        ? 'today'
        : ''
  return (
    <time
      className="due"
      data-state={state}
      dateTime={date}
      title={'Due ' + due.toLocaleDateString()}
    >
      <Calendar size={14} />
      {state === 'late' && <span className="visually-hidden">Overdue </span>}
      {state === 'today'
        ? 'Today'
        : due.toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
            year: due.getFullYear() === today.getFullYear() ? undefined : 'numeric',
          })}
    </time>
  )
}

export function CardFace({ card, assignee }: { card: Card; assignee?: Participant }) {
  const done = card.checklist.filter((item) => item.done).length
  return (
    <>
      {card.cover && (
        <img
          alt=""
          draggable={false}
          className="task-cover"
          loading="lazy"
          src={'/covers/' + card.cover + '.svg'}
        />
      )}
      {card.labels.length > 0 && (
        <span className="task-labels">
          {card.labels.map((label) => (
            <span key={label.name} style={{ '--label': listPalette[label.color] } as CSSProperties}>
              {label.name}
            </span>
          ))}
        </span>
      )}
      <span className="task-title">{card.title}</span>
      <span className="task-meta">
        {card.dueDate && <DueDate date={card.dueDate} completed={card.completed} />}
        {card.description && (
          <span title="Has a description">
            <AlignLeft size={15} />
            <span className="visually-hidden">Has description</span>
          </span>
        )}
        {card.checklist.length > 0 && (
          <span title="Checklist" data-complete={done === card.checklist.length}>
            <ListTodo size={15} />
            <span className="visually-hidden">Checklist </span>
            {done}/{card.checklist.length}
          </span>
        )}
        {card.commentCount > 0 && (
          <span title="Comments">
            <Message size={15} />
            {card.commentCount}
            <span className="visually-hidden"> comments</span>
          </span>
        )}
        {assignee && (
          <span className="task-person" title={'Assigned to ' + assignee.name}>
            <Avatar id={assignee.id} name={assignee.name} />
            <span className="visually-hidden">Assigned to {assignee.name}</span>
          </span>
        )}
      </span>
    </>
  )
}
