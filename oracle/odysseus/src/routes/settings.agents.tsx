import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  agentDirectory,
  disconnectAgent,
  decideAssignment,
  type AssignmentRequest,
} from '../client/agents'
import { ApiError } from '../client/http'
import { Avatar } from '../components/workspace-menus'
import { ArrowRight, Ban, Check, Copy, Lock, Sparkles } from '../components/icons'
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

const actions: Record<string, string> = {
  create_card: 'created',
  update_card: 'edited',
  move_card: 'moved',
  claim_card: 'claimed',
  assign_card: 'assigned',
  post_comment: 'commented on',
  post_handoff: 'posted a handoff on',
  report_blocker: 'reported a blocker on',
}

const caption = 'text-[13px] leading-5 text-muted'
const rows = 'divide-y divide-line'
const dayFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
const yearFormat = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })

// Expiries and last use are audit facts, so they keep the year. Recent activity
// only looks backwards a few weeks, so there the year would be noise.
function Stamp({ seconds, year = false }: { seconds: number; year?: boolean }) {
  const value = new Date(seconds * 1000)
  return (
    <time
      className="whitespace-nowrap"
      dateTime={value.toISOString()}
      title={value.toLocaleString()}
    >
      {(year ? yearFormat : dayFormat).format(value)}
    </time>
  )
}

// The activity log is about when things happened, so it keeps the clock.
function Clock({ seconds }: { seconds: number }) {
  const value = new Date(seconds * 1000)
  return (
    <time
      className="whitespace-nowrap"
      dateTime={value.toISOString()}
      title={value.toLocaleString()}
    >
      {dayFormat.format(value)} at {timeFormat.format(value)}
    </time>
  )
}

function Sep() {
  return (
    <span aria-hidden="true" className="ml-1.5 text-ink/30">
      ·
    </span>
  )
}

function Section({
  title,
  hidden,
  children,
}: {
  title: string
  hidden?: boolean
  children: ReactNode
}) {
  if (hidden) return null
  return (
    <section className="mt-9 first:mt-0">
      <h2 className="section-title mb-3">{title}</h2>
      {children}
    </section>
  )
}

function ServerAddress({ url }: { url: string }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'manual'>('idle')
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (status !== 'copied') return
    const timer = setTimeout(() => setStatus('idle'), 2500)
    return () => clearTimeout(timer)
  }, [status])
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setStatus('copied')
    } catch {
      field.current?.focus()
      field.current?.select()
      setStatus('manual')
    }
  }
  return (
    <Section title="Add an agent">
      <div className="rounded-[18px] bg-charcoal px-4 py-3.5 text-white shadow-float inset-ring-1 inset-ring-white/10 sm:px-5 sm:py-4">
        <div className="flex items-center gap-2.5">
          <img src="/mark.svg" width="19" height="19" alt="" className="shrink-0" />
          <label
            htmlFor="server-url"
            className="flex-1 text-[11px] font-medium tracking-[0.09em] text-[#b4b4bf] uppercase"
          >
            MCP server URL
          </label>
          <button
            type="button"
            aria-label="Copy server URL"
            onClick={copy}
            className={
              'inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold text-white ring-1 ring-white/15 inset-ring-0 transition-colors hover:bg-white/20 focus-visible:outline-[#c7baff] pointer-coarse:min-h-10 ' +
              (status === 'copied' ? 'bg-white/15' : 'bg-white/10')
            }
          >
            {status === 'copied' ? (
              <Check className="text-[#c7baff]" size={15} />
            ) : (
              <Copy size={15} />
            )}
            {status === 'copied' ? 'Copied' : 'Copy'}
          </button>
        </div>
        <textarea
          id="server-url"
          rows={1}
          dir="ltr"
          spellCheck={false}
          ref={field}
          readOnly
          value={url}
          aria-describedby="agent-instructions"
          onFocus={(event) => event.target.select()}
          className="mt-2 block min-h-0 w-full min-w-0 resize-none rounded-none border-0 bg-transparent p-0 font-mono text-[12px] leading-5 shadow-none field-sizing-content wrap-anywhere text-white focus-visible:outline-[#c7baff] sm:text-[13px]"
        />
      </div>
      <p id="agent-instructions" className={`mt-2.5 max-w-[46ch] ${caption}`}>
        Add this address in your agent’s own settings, then approve the board and the permissions it
        asks for here.
      </p>
      <p role="status" className={status === 'manual' ? `mt-1 ${caption}` : 'sr-only'}>
        {status === 'manual'
          ? 'Copy the selected address and paste it into your agent.'
          : status === 'copied'
            ? 'Server URL copied.'
            : ''}
      </p>
    </Section>
  )
}

function NoConnections() {
  return (
    <div className="rounded-[18px] border border-dashed border-line px-5 py-9 text-center sm:max-w-[34rem]">
      <div aria-hidden="true" className="mb-4 flex items-center justify-center gap-2">
        <span className="grid size-8 place-items-center rounded-[9px] bg-white shadow-xs ring-1 ring-ink/8">
          <img src="/logo.svg" width="19" height="19" alt="" />
        </span>
        <span className="w-8 border-b-2 border-dotted border-ink/20" />
        <span className="grid size-8 place-items-center rounded-[9px] bg-accent/8 text-accent ring-1 ring-accent/20">
          <Sparkles size={16} />
        </span>
      </div>
      <h3 className="text-[15px] font-semibold tracking-[-0.015em]">No agents connected</h3>
      <p className={`mx-auto mt-1 max-w-[36ch] ${caption}`}>
        Approve an agent and this list shows the board it can reach and everything it has done.
      </p>
    </div>
  )
}

function AgentMark() {
  return (
    <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-white text-accent shadow-xs ring-1 ring-ink/8">
      <Sparkles size={16} />
    </span>
  )
}

function permissions(scope: string) {
  const allowed = new Set(scope.split(' '))
  return [
    scope === 'board:read' ? 'Read only' : 'Read',
    allowed.has('board:write') && 'edit',
    allowed.has('board:comment') && 'comment',
    allowed.has('board:assign') && 'propose assignments',
  ]
    .filter(Boolean)
    .join(', ')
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
      <p className={`max-w-[62ch] ${caption}`}>
        An agent works on the one board you approved for it, and every change it makes is attributed
        to it. Disconnect an agent to revoke its access straight away.
      </p>
      {notice && (
        <p role="status" className="mt-3 text-[13px] font-medium text-success">
          {notice}
        </p>
      )}
      <div className="mt-7">
        {serverUrl ? (
          <ServerAddress url={serverUrl} />
        ) : (
          <Section title="Add an agent">
            <div className="flex items-start gap-3 rounded-[18px] bg-white p-4 ring-1 ring-ink/8 sm:p-5">
              <Lock size={17} className="mt-0.5 shrink-0 text-muted" />
              <div className="min-w-0">
                <h3 className="text-[15px] font-semibold tracking-[-0.015em]">
                  Agent connections are disabled
                </h3>
                <p className={`mt-1 ${caption}`}>
                  Ask your OpenBoard administrator to enable the MCP server to connect an agent.
                </p>
              </div>
            </div>
          </Section>
        )}
        {reviewId && !proposal && (
          <p role="status" className={`mt-8 ${caption}`}>
            This request is no longer available for this account. Ask the agent for a new proposal.
          </p>
        )}
        {requests.length > 0 && (
          <Section title="Assignments for review">
            <ul className={rows}>
              {requests.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-4">
                  <div className="min-w-0 flex-1 basis-52 wrap-anywhere">
                    <p className="text-[15px] font-semibold tracking-[-0.015em]">
                      <bdi>{item.card}</bdi>
                    </p>
                    <p className={`mt-1 ${caption}`}>
                      <bdi>{item.client}</bdi> proposes <bdi>{item.assignee}</bdi> ·{' '}
                      <bdi>{item.board}</bdi> ·{' '}
                      <span className="whitespace-nowrap">
                        expires at {timeFormat.format(new Date(item.expiresAt * 1000))}
                      </span>
                    </p>
                  </div>
                  <Button
                    controlSize="sm"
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
          </Section>
        )}
        {proposal && (
          <div className="mt-8">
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
          </div>
        )}
        <Section title="Approved agents" hidden={!serverUrl && connections.length === 0}>
          {connections.length === 0 ? (
            <NoConnections />
          ) : (
            <ul className={rows}>
              {connections.map((grant) => (
                <li key={grant.id} className="flex flex-wrap items-start gap-x-3.5 gap-y-2 py-4">
                  <AgentMark />
                  <div className="min-w-0 flex-1 basis-52">
                    <h3 className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] font-semibold tracking-[-0.015em] wrap-anywhere">
                      <bdi>{grant.client}</bdi>
                      {grant.publisher ? (
                        <span
                          title={`Verified publisher: ${grant.publisher}. It signed this connection with a key this board trusts.`}
                          className="inline-grid size-4 shrink-0 place-items-center rounded-full bg-accent text-white"
                        >
                          <Check strokeWidth={2.5} size={11} />
                          <span className="sr-only">Verified publisher {grant.publisher}</span>
                        </span>
                      ) : (
                        <span
                          title="This app gave OpenBoard its own name. No signature proves who published it."
                          className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-900 ring-1 ring-amber-900/10"
                        >
                          Unverified app
                        </span>
                      )}
                    </h3>
                    <p className="mt-1 text-[13px] leading-5 text-ink wrap-anywhere">
                      {permissions(grant.scope)}
                    </p>
                    <p className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-[12px] leading-5 text-muted">
                      <span className="whitespace-nowrap">
                        {grant.boardId ? (
                          <a
                            className="font-medium underline decoration-line underline-offset-4 hover:decoration-accent hover:text-ink"
                            href={'/b/' + grant.boardId}
                          >
                            <bdi>{grant.title}</bdi>
                          </a>
                        ) : (
                          <bdi>{grant.title}</bdi>
                        )}
                        <Sep />
                      </span>
                      <span className="whitespace-nowrap">
                        {grant.lastUsedAt ? (
                          <>
                            Last used <Stamp seconds={grant.lastUsedAt} year />
                          </>
                        ) : (
                          'No board activity yet'
                        )}
                        <Sep />
                      </span>
                      <span className="whitespace-nowrap">
                        Expires <Stamp seconds={grant.expiresAt} year />
                      </span>
                    </p>
                  </div>
                  {/* Below the small breakpoint the facts need the full width,
                      so revoking access gets its own right-aligned line. */}
                  <div className="ml-auto flex shrink-0 justify-end max-sm:basis-full">
                    <button
                      type="button"
                      aria-label={`Disconnect ${grant.client}`}
                      title={`Revoke ${grant.client}’s access to ${grant.title}`}
                      className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-line bg-white px-3 text-[13px] font-medium text-muted shadow-xs inset-ring-1 inset-ring-white transition-colors hover:border-danger/30 hover:bg-rose-50 hover:text-danger focus-visible:border-danger/40 pointer-coarse:min-h-10"
                      onClick={() => setPending(grant.id)}
                    >
                      <Ban size={14} />
                      Disconnect
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {connections.some((grant) => !grant.publisher) && (
            <p className={`mt-3 max-w-[60ch] ${caption}`}>
              A check mark means the app signed this connection with a key this board trusts. An
              unverified app only supplied its own name, so keep it only if you recognise it.
            </p>
          )}
          {removed.length > 0 && (
            <p role="status" className="mt-2 text-[13px] font-medium text-success">
              Agent access revoked.
            </p>
          )}
        </Section>
        {changes.length > 0 && (
          <Section title="Recent activity">
            <ol className={rows}>
              {changes.map((change) => (
                <li
                  key={change.boardId + ':' + change.revision}
                  className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-3"
                >
                  <p className="min-w-0 flex-1 basis-56 text-[13px] leading-5 wrap-anywhere">
                    <bdi className="font-semibold">{change.client}</bdi> {actions[change.tool]}{' '}
                    {change.card ? '“' + change.card + '”' : 'a deleted card'}
                    <span className="text-muted">
                      {' · '}
                      <bdi>{change.title}</bdi>
                    </span>
                  </p>
                  <span className="text-[12px] text-muted">
                    <Clock seconds={change.createdAt} />
                  </span>
                </li>
              ))}
            </ol>
          </Section>
        )}
      </div>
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
            'Unverified app: it supplied its own name. Continue only if you started this request.'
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
            {timeFormat.format(new Date(deadline))}.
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
