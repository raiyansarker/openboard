import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import {
  agentDirectory,
  disconnectAgent,
  decideAssignment,
  type AssignmentRequest,
} from '../client/agents'
import { ApiError } from '../client/http'
import { Avatar } from '../components/workspace-menus'
import { ArrowRight, Sparkles } from '../components/icons'
import { Modal, useOperation } from '../components/primitives'
import { SettingsPage } from '../components/settings-page'
import { Button } from '../components/ui'

export const Route = createFileRoute('/settings/agents')({
  head: () => ({ meta: [{ title: 'Connected agents · OpenBoard' }] }),
  validateSearch: (search): { review?: string } =>
    typeof search.review === 'string' ? { review: search.review } : {},
  loader: () => agentDirectory(),
  component: ConnectedAgents,
})

const actions = {
  create_card: 'created',
  update_card: 'edited',
  move_card: 'moved',
  claim_card: 'claimed',
  assign_card: 'assigned',
  post_comment: 'commented on',
  post_handoff: 'posted a handoff on',
  report_blocker: 'reported a blocker on',
}

function ConnectedAgents() {
  const { grants, serverUrl, changes = [], assignments = [] } = Route.useLoaderData()
  const router = useRouter()
  const { review } = Route.useSearch()
  const [reviewId, setReviewId] = useState(review)
  const [notice, setNotice] = useState('')
  const [now, setNow] = useState(Date.now)
  const [decided, setDecided] = useState<string[]>([])
  const [removed, setRemoved] = useState<string[]>([])
  const [pending, setPending] = useState<string>()
  const { run, busy, error, clearError } = useOperation()
  const connections = grants.filter((grant) => !removed.includes(grant.id))
  const requests = assignments.filter(
    (a) => !decided.includes(a.id) && !removed.includes(a.grantId) && a.expiresAt * 1000 > now,
  )
  const nextExpiry = Math.min(...requests.map((a) => a.expiresAt * 1000))
  useEffect(() => {
    if (!Number.isFinite(nextExpiry)) return
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, nextExpiry - Date.now()))
    return () => clearTimeout(timer)
  }, [nextExpiry])
  const proposal = requests.find((a) => a.id === reviewId)
  const selected = connections.find((grant) => grant.id === pending)
  function cancel() {
    if (busy) return
    clearError()
    setPending(undefined)
  }
  function disconnect(id: string) {
    void run(async () => {
      await disconnectAgent(id)
      setRemoved((current) => [...current, id])
      setPending(undefined)
    })
  }
  return (
    <SettingsPage title="Connected agents">
      {serverUrl ? (
        <>
          <p className="text-sm leading-6 text-muted">
            Add this MCP server URL to your agent, then approve access to a board in OpenBoard.
          </p>
          <code className="mt-3 block select-all rounded-xl bg-soft px-4 py-3 text-[13px] wrap-anywhere">
            {serverUrl}
          </code>
        </>
      ) : (
        <p className="text-sm text-muted">
          The MCP server is disabled. Ask your OpenBoard administrator to enable it before
          connecting an agent.
        </p>
      )}
      {reviewId && !proposal && (
        <p role="status" className="mt-4 text-sm text-muted">
          This request is no longer available for this account. Ask the agent for a new proposal.
        </p>
      )}
      {notice && (
        <p role="status" className="mt-4 text-sm text-success">
          {notice}
        </p>
      )}
      {requests.length > 0 && (
        <>
          <h2 className="mt-6 mb-3 section-title">Assignments for review</h2>
          <ul className="divide-y divide-line rounded-2xl bg-accent/5 px-4">
            {requests.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center gap-3 py-4 text-sm">
                <div className="min-w-36 flex-1 wrap-anywhere">
                  <p className="font-semibold">
                    <bdi>{item.card}</bdi>
                  </p>
                  <p className="text-muted">
                    <bdi>{item.client}</bdi> proposes <bdi>{item.assignee}</bdi> ·{' '}
                    <bdi>{item.board}</bdi>
                  </p>
                </div>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setNotice('')
                    setReviewId(item.id)
                  }}
                >
                  Review assignment
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
      {proposal && (
        <ReviewAssignment
          key={proposal.id}
          item={proposal}
          onDismiss={() => setReviewId(undefined)}
          onDone={(approved) => {
            setDecided((current) => [...current, proposal.id])
            setReviewId(undefined)
            setNotice(approved ? 'Assignment saved.' : 'Assignment declined.')
            void router.invalidate()
          }}
        />
      )}
      <h2 className="mt-6 mb-3 border-t border-line pt-5 section-title">Board access</h2>
      {connections.length === 0 ? (
        <p className="flex items-center gap-3 rounded-2xl bg-soft p-4 text-sm text-muted">
          <Sparkles className="text-accent" size={19} /> No agents are connected.
        </p>
      ) : (
        <ul className="divide-y divide-line rounded-2xl bg-soft px-4">
          {connections.map((grant) => (
            <li className="flex flex-wrap items-center gap-3 py-4" key={grant.id}>
              <Sparkles size={20} className="text-accent" />
              <div className="min-w-36 flex-1 text-sm wrap-anywhere">
                <h3 className="font-semibold">
                  <bdi>{grant.client}</bdi>
                  {grant.publisher && (
                    <span className="text-xs font-normal text-muted">
                      {' '}
                      · Verified publisher <bdi>{grant.publisher}</bdi>
                    </span>
                  )}
                </h3>
                <p>
                  {grant.title} ·{' '}
                  {grant.scope === 'board:read'
                    ? 'Read only'
                    : [
                        'Read',
                        grant.scope.split(' ').includes('board:write') && 'edit',
                        grant.scope.split(' ').includes('board:comment') && 'comment',
                        grant.scope.split(' ').includes('board:assign') && 'propose assignments',
                      ]
                        .filter(Boolean)
                        .join(', ')}
                </p>
                <p className="text-xs text-muted">
                  {grant.lastUsedAt
                    ? 'Last used ' + new Date(grant.lastUsedAt * 1000).toLocaleString()
                    : 'No board activity yet'}{' '}
                  · Expires {new Date(grant.expiresAt * 1000).toLocaleString()}
                </p>
              </div>
              <Button variant="secondary" onClick={() => setPending(grant.id)}>
                Disconnect
              </Button>
            </li>
          ))}
        </ul>
      )}
      {removed.length > 0 && (
        <p role="status" className="mt-3 text-sm text-success">
          Agent access revoked.
        </p>
      )}
      {changes.length > 0 && (
        <>
          <h2 className="mt-6 mb-3 border-t border-line pt-5 section-title">
            Recent changes made for you
          </h2>
          <p className="text-sm leading-6 text-muted">
            You can see your 20 latest agent changes on boards you still belong to. Disconnecting an
            agent keeps its history. Deleting a board removes that board’s history.
          </p>
          <ol className="divide-y divide-line text-sm">
            {changes.map((change) => (
              <li key={change.boardId + ':' + change.revision} className="py-3 wrap-anywhere">
                <bdi className="font-semibold">{change.client}</bdi> {actions[change.tool]}{' '}
                {change.card ? '“' + change.card + '”' : 'a deleted card'}
                <p className="text-xs text-muted">
                  {change.title} · {new Date(change.createdAt * 1000).toLocaleString()}
                </p>
              </li>
            ))}
          </ol>
        </>
      )}
      {selected && (
        <Modal title="Disconnect agent?" onDismiss={cancel}>
          <p className="mb-4 text-sm leading-6 wrap-anywhere">
            <strong>
              <bdi>{selected.client}</bdi>
            </strong>{' '}
            will lose access to <strong>{selected.title}</strong> through this connection. Other
            connections will stay active.
          </p>
          {error}
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <Button variant="secondary" disabled={busy} onClick={cancel}>
              Keep connected
            </Button>
            <Button variant="destructive" disabled={busy} onClick={() => disconnect(selected.id)}>
              {busy ? 'Disconnecting…' : 'Disconnect'}
            </Button>
          </div>
        </Modal>
      )}
    </SettingsPage>
  )
}

function ReviewAssignment({
  item,
  onDone,
  onDismiss,
}: {
  item: AssignmentRequest
  onDone: (approved: boolean) => void
  onDismiss: () => void
}) {
  const { busy, run, error } = useOperation()
  const deadline = item.expiresAt * 1000
  const [stale, setStale] = useState(false)
  const router = useRouter()
  function decide(approve: boolean) {
    void run(async () => {
      try {
        await decideAssignment(item.id, approve)
      } catch (cause) {
        if (cause instanceof ApiError && [403, 404, 409].includes(cause.status)) {
          setStale(true)
          void router.invalidate()
          return
        }
        throw cause
      }
      onDone(approve)
    })
  }
  return (
    <Modal
      title="Review assignment"
      onDismiss={() => {
        if (!busy) onDismiss()
      }}
    >
      <div className="space-y-4 text-sm leading-5 wrap-anywhere">
        <p>
          <bdi className="font-semibold">{item.client}</bdi> wants to{' '}
          {item.previousId ? 'reassign' : 'assign'} one card on your behalf.
        </p>
        <p className="text-xs text-muted">
          {item.publisher ? (
            <>
              Verified publisher <bdi>{item.publisher}</bdi>
            </>
          ) : (
            'Unverified app name'
          )}
        </p>
        <div className="rounded-2xl bg-soft p-4">
          <p className="text-xs text-muted">
            <bdi>{item.organization}</bdi> · <bdi>{item.board}</bdi>
          </p>
          <a
            className="mt-1 block font-semibold underline decoration-line underline-offset-4 hover:decoration-accent"
            href={'/b/' + item.boardId + '?card=' + item.cardId}
            target="_blank"
            rel="noopener noreferrer"
          >
            <bdi>{item.card}</bdi>
          </a>
          <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-start gap-2">
            <AssignmentPerson
              label="Current"
              id={item.previousId}
              name={item.previousId ? item.previous : 'Unassigned'}
            />
            <ArrowRight size={18} className="mt-2 text-accent" aria-hidden="true" />
            <AssignmentPerson label="Proposed" id={item.assigneeId} name={item.assignee} />
          </div>
        </div>
        {stale ? (
          <p role="status">
            This request is no longer available. Ask the agent for a new proposal.
          </p>
        ) : (
          <p className="text-xs text-muted">
            The new assignee may receive a notification. This request expires at{' '}
            {new Date(deadline).toLocaleTimeString()}.
          </p>
        )}
        {error}
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            data-focus
            variant="secondary"
            disabled={busy}
            onClick={() => (stale ? onDismiss() : decide(false))}
          >
            {stale ? 'Close' : 'Decline'}
          </Button>
          {!stale && (
            <Button disabled={busy} onClick={() => decide(true)}>
              Confirm assignment
            </Button>
          )}
        </div>
      </div>
    </Modal>
  )
}

function AssignmentPerson({ label, id, name }: { label: string; id: string | null; name: string }) {
  return (
    <div className="flex min-w-0 flex-col items-center text-center">
      {id ? (
        <Avatar name={name} />
      ) : (
        <span
          aria-hidden="true"
          className="size-8 rounded-full border border-dashed border-muted"
        />
      )}
      <p className="mt-2 text-xs text-muted">{label}</p>
      <bdi className="font-semibold">{name}</bdi>
      {id && (
        <span className="font-mono text-xs text-muted" title={id}>
          {id.slice(-8)}
        </span>
      )}
    </div>
  )
}
