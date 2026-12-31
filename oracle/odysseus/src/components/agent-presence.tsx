import { useWorkspace } from '../client/workspace'
import type { AgentActivity } from '../domain/model'
import { Sparkles } from './icons'

const activityLabels = {
  find_available_work: 'is checking dependencies on',
  list_assignees: 'is reviewing members on',
  request_assignment: 'proposed an assignment for',
  assign_card: 'assigned',
  claim_card: 'claimed',
  move_card: 'moved',
  report_blocker: 'reported a blocker on',
  post_handoff: 'posted a handoff for',
  post_comment: 'commented on',
  create_card: 'created',
  update_card: 'saved changes to',
}

function describe(agent: AgentActivity) {
  if (agent.pending) {
    switch (agent.tool) {
      case 'create_card':
        return 'is creating a card on'
      case 'claim_card':
        return 'is claiming'
      case 'move_card':
        return 'is moving'
      case 'report_blocker':
        return 'is reporting a blocker on'
      case 'post_handoff':
        return 'is posting a handoff for'
      case 'post_comment':
        return 'is commenting on'
      default:
        return 'is saving changes to'
    }
  }
  if (agent.tool && activityLabels[agent.tool]) return activityLabels[agent.tool]
  if (agent.action === 'editing') return 'saved changes to'
  return agent.action === 'coordinating' ? 'is coordinating' : 'is viewing'
}

export function AgentPresence() {
  const { agents, cards, viewer, show } = useWorkspace()
  return (
    <div
      role="status"
      aria-label="AI activity"
      aria-live="polite"
      aria-atomic="false"
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- keyboard users can scroll long board-only activity without card links
      tabIndex={agents.length ? 0 : -1}
      className="mx-auto max-h-[min(25dvh,10rem)] max-w-[90%] space-y-1 overflow-auto overscroll-contain rounded-2xl focus-visible:outline-2 focus-visible:outline-accent empty:hidden [&:not(:empty)]:mb-3"
    >
      {agents.map((agent) => {
        const card = agent.cardId && cards.find((item) => item.id === agent.cardId)
        const target = card ? (
          <bdi>“{card.title}”</bdi>
        ) : agent.cardId ? (
          'a card'
        ) : agent.action === 'coordinating' ? (
          'work'
        ) : (
          'this board'
        )
        const content = (
          <>
            <span className="flex shrink-0 items-center gap-1 font-semibold text-accent">
              <Sparkles size={15} aria-hidden="true" /> AI
            </span>
            <span className="min-w-0 wrap-anywhere">
              <bdi className="font-semibold">{agent.client}</bdi> {describe(agent)} {target} for{' '}
              <bdi className="font-semibold">
                {agent.memberId === viewer.id ? 'you' : agent.name}
              </bdi>
            </span>
          </>
        )
        const style =
          'mx-auto flex w-fit max-w-full items-center gap-2 rounded-2xl bg-violet-50 px-3 py-1.5 text-left text-xs leading-5 text-violet-950'
        return card ? (
          <button
            key={agent.id}
            type="button"
            className={
              style +
              ' min-h-11 cursor-pointer hover:bg-violet-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
            }
            onClick={() => show({ kind: 'card', id: card.id })}
          >
            {content}
            <span className="sr-only">. Open card</span>
          </button>
        ) : (
          <div key={agent.id} className={style}>
            {content}
          </div>
        )
      })}
    </div>
  )
}
