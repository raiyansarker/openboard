import { useWorkspace } from '../client/workspace'
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from '@ui-sdk/react/popover'
import { avatarColor, initials, listPalette, type AgentActivity } from '../domain/model'
import { ChevronRight, Sparkles } from './icons'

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

// A client can have several transport sessions. Give it one face per
// approving member while keeping every session's activity available.
export function AgentPresence({ limit }: { limit: number }) {
  const { agents, cards, viewer, show } = useWorkspace()
  const groups = new Map<string, AgentActivity[]>()
  for (const agent of agents) {
    const key = agent.memberId + ':' + agent.client
    const sessions = groups.get(key)
    if (sessions) sessions.push(agent)
    else groups.set(key, [agent])
  }
  const entries = Array.from(groups)
  function activity(agent: AgentActivity) {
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
    const text = (
      <>
        <bdi className="font-semibold text-white">{agent.client}</bdi> {describe(agent)} {target}{' '}
        for <bdi>{agent.memberId === viewer.id ? 'you' : agent.name}</bdi>
      </>
    )
    return { id: agent.id, card, text }
  }
  const items = entries.map(([key, sessions]) => ({
    key,
    client: sessions[0]!.client,
    rows: sessions.map(activity),
  }))
  return (
    <>
      <span
        role="status"
        aria-label="AI activity"
        aria-live="polite"
        aria-atomic="false"
        className="sr-only"
      >
        {items.flatMap((item) => item.rows.map((row) => <span key={row.id}>{row.text} </span>))}
      </span>
      {items.slice(0, limit).map(({ key, client, rows }, index) => {
        const overflow = index === limit - 1 && items.length > limit
        const details = overflow ? items.slice(index).flatMap((item) => item.rows) : rows
        const label = overflow ? `${items.length - index} AI agents` : `AI agent ${client}`
        return (
          <Popover key={key} openOnHover delay={200} closeDelay={180}>
            <PopoverTrigger
              aria-label={label}
              data-agent-avatar
              style={{ backgroundColor: listPalette[avatarColor(client)] }}
              className="relative grid size-5 shrink-0 place-items-center rounded-full text-[10px] font-semibold tracking-tight text-white ring-2 ring-white hover:z-10 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-accent sm:size-6 sm:text-xs"
            >
              <span aria-hidden="true">
                {overflow ? '+' + (items.length - index) : initials(client)}
              </span>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute right-0 -bottom-1 z-10 grid size-3 place-items-center rounded-full bg-accent text-white ring-1 ring-white"
              >
                <Sparkles size={9} />
              </span>
            </PopoverTrigger>
            <PopoverContent
              aria-label={label}
              side="bottom"
              align="center"
              sideOffset={9}
              collisionPadding={10}
              className="popup-surface z-50 max-h-[min(50dvh,var(--available-height))] w-64 max-w-[calc(100vw-1.5rem)] overflow-y-auto overscroll-contain rounded-2xl bg-charcoal p-2 text-[13px] leading-5 text-white/80 shadow-panel ring-1 ring-inset ring-white/10"
            >
              <div className="flex items-center gap-1.5 px-2 pt-1 pb-1 text-xs font-medium text-white/70">
                <Sparkles size={14} /> AI activity
              </div>
              {details.map(({ id, card, text }) =>
                card ? (
                  <PopoverClose
                    key={id}
                    className="flex w-full items-center gap-2 rounded-xl p-2 text-left hover:bg-white/10 focus-visible:bg-white/10"
                    onClick={() => show({ kind: 'card', id: card.id })}
                  >
                    <span className="min-w-0 flex-1 wrap-anywhere">
                      {text}
                      <span className="sr-only">. Open card</span>
                    </span>
                    <ChevronRight className="shrink-0" size={15} />
                  </PopoverClose>
                ) : (
                  <p key={id} className="p-2 wrap-anywhere">
                    {text}
                  </p>
                ),
              )}
            </PopoverContent>
          </Popover>
        )
      })}
    </>
  )
}
