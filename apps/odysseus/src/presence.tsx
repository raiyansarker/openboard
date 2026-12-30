import type { Participant } from './board-events'
import type { Connection } from './use-board-live'
import { Avatar } from './avatar'

const labels = {
  connecting: 'Connecting…',
  live: 'Online',
  reconnecting: 'Reconnecting…',
  offline: 'Offline',
}

export function Presence({
  people,
  status,
  self,
}: {
  people: Participant[]
  status: Connection
  self?: string
}) {
  if (status !== 'live')
    return (
      <span className="subtle" role="status">
        {labels[status]}
      </span>
    )
  return (
    <details className="presence">
      <summary>
        <span className="stack">
          {people.slice(0, 4).map((person) => (
            <Avatar key={person.id} {...person} />
          ))}
        </span>
        <span role="status">{people.length} online</span>
      </summary>
      <ul aria-label="People here now">
        {people.map((person) => (
          <li key={person.id}>
            <Avatar {...person} />
            <span>
              {person.name}
              {person.id === self ? ' (you)' : ''}
            </span>
          </li>
        ))}
      </ul>
    </details>
  )
}
