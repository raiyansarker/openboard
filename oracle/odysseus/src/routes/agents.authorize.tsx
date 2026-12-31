import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { agentRequest, decideAgent } from '../client/agents'
import { authClient } from '../client/auth-client'
import { boardSurface } from '../components/board-design'
import { Dropdown } from '../components/dropdown'
import { AddCard, ChatBubble, Eye, Users } from '../components/icons'
import { useOperation } from '../components/primitives'
import { Button, buttonStyle, CenterPage } from '../components/ui'
import { organizationDirectory } from '../server/queries'

export const Route = createFileRoute('/agents/authorize')({
  head: () => ({
    meta: [{ title: 'Agent access · OpenBoard' }, { name: 'referrer', content: 'no-referrer' }],
  }),
  loader: async ({ location, context }) =>
    context.viewer
      ? {
          request: await agentRequest(location.searchStr),
          organizations: await organizationDirectory(),
        }
      : null,
  component: Authorize,
  errorComponent: () => (
    <CenterPage style={boardSurface('dots', 'lilac')}>
      <h1>Couldn’t verify this access request</h1>
      <p>Start a new connection from your agent and open the request in its own tab.</p>
      <Link className={buttonStyle()} to="/">
        Return to OpenBoard
      </Link>
    </CenterPage>
  ),
})

function Authorize() {
  const data = Route.useLoaderData()
  if (!data) return null
  return (
    <Consent key={data.request.path} request={data.request} organizations={data.organizations} />
  )
}

const mark =
  'grid size-8 shrink-0 place-items-center rounded-[9px] bg-soft text-muted ring-1 ring-ink/5'

function Capability({
  icon: Icon,
  title,
  checked,
  disabled,
  onChange,
  children,
}: {
  icon: typeof Eye
  title: string
  checked: boolean
  disabled: boolean
  onChange: (checked: boolean) => void
  children: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex w-full items-start gap-3 py-3 text-left transition-colors hover:bg-soft/70 disabled:opacity-100"
    >
      <span
        aria-hidden="true"
        className={
          mark + ' transition-colors ' + (checked ? 'text-accent ring-accent/20' : 'text-muted')
        }
      >
        <Icon size={16} />
      </span>
      <span className="block min-w-0 flex-1 text-[14px] font-[510] text-ink">
        {title}
        <span className="mt-0.5 block text-[12px] leading-5 font-normal text-muted">
          {children}
        </span>
      </span>
      <span
        aria-hidden="true"
        className={
          'mt-1.5 flex h-6 w-10 shrink-0 items-center rounded-full p-[3px] ring-1 ring-inset transition-colors ' +
          (checked
            ? 'bg-accent ring-accent/40'
            : disabled
              ? 'bg-ink/10 ring-ink/5'
              : 'bg-ink/20 ring-ink/5')
        }
      >
        <span
          className={
            'size-[18px] rounded-full bg-white shadow-sm motion-safe:transition-transform ' +
            (checked ? 'translate-x-4' : '')
          }
        />
      </span>
    </button>
  )
}

function Consent({
  request,
  organizations,
}: {
  request: Awaited<ReturnType<typeof agentRequest>>
  organizations: Awaited<ReturnType<typeof organizationDirectory>>
}) {
  const { client, redirectUri, scope, boards, path } = request
  const { navigation, viewer, organizationId } = Route.useRouteContext()
  const router = useRouter()
  const [step, setStep] = useState<'organization' | 'board'>(
    organizations.length > 1 ? 'organization' : 'board',
  )
  const [orgChoice, setOrgChoice] = useState(organizationId ?? '')
  const [boardId, setBoard] = useState('')
  const [write, setWrite] = useState(false)
  const { busy, run, error } = useOperation()
  const [comment, setComment] = useState(false)
  const [assign, setAssign] = useState(false)
  const canAssign = scope.split(' ').includes('board:assign')
  const selected = boards.find((board) => board.id === boardId)
  const canWrite = scope.split(' ').includes('board:write')
  const canComment = scope.split(' ').includes('board:comment')
  function continueToBoard() {
    const next = orgChoice
    setBoard('')
    setWrite(false)
    setComment(false)
    setAssign(false)
    if (next === organizationId) {
      setStep('board')
      return
    }
    void run(async () => {
      const result = await authClient.organization.setActive({ organizationId: next })
      if (result.error) throw new Error('Couldn’t switch organizations. Try again.')
      setStep('board')
      await router.invalidate()
    })
  }
  function decide(approve: boolean) {
    void run(() =>
      decideAgent(
        path,
        approve,
        viewer?.id ?? '',
        boardId,
        canWrite && write,
        canComment && comment,
        canAssign && assign,
      ),
    )
  }
  return (
    <main
      className="grid min-h-dvh place-items-center px-4 py-8"
      style={boardSurface('dots', 'lilac')}
    >
      <section
        aria-labelledby="consent-title"
        className="w-full max-w-[30rem] overflow-hidden rounded-[22px] bg-white shadow-panel ring-1 ring-ink/10"
      >
        <div className="flex flex-col items-center px-6 pt-8 pb-6 text-center sm:px-8">
          <img src="/logo.svg" width="56" height="56" alt="" />
          <h1
            id="consent-title"
            className="mt-4 text-[22px] leading-tight font-[655] tracking-[-0.026em]"
          >
            Allow agent access?
          </h1>
          <p className="mt-1.5 max-w-[32ch] text-[13px] leading-5 text-muted">
            <span className="font-semibold text-ink wrap-anywhere">
              <bdi>{client}</bdi>
            </span>{' '}
            is asking to work on one of your boards.
          </p>
          <p className="mt-3 flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 text-[12px] leading-5 text-muted">
            <span className="text-ink wrap-anywhere">{navigation?.account.email}</span>
            {step === 'board' && (
              <>
                <span aria-hidden="true" className="text-ink/25">
                  ·
                </span>
                <bdi>{navigation?.organization.name}</bdi>
                {organizations.length > 1 && (
                  <button
                    type="button"
                    className="font-medium text-accent underline-offset-4 hover:underline"
                    onClick={() => setStep('organization')}
                  >
                    Change
                  </button>
                )}
              </>
            )}
          </p>
          <p className="mt-2 text-[12px] leading-5 text-muted">
            Sends you back to{' '}
            <code dir="ltr" className="font-mono text-[11px] text-ink wrap-anywhere">
              {redirectUri}
            </code>
          </p>
        </div>
        {step === 'organization' ? (
          <>
            <div className="border-t border-line px-6 py-4">
              <h2 className="text-[13px] font-semibold">Which organization?</h2>
              <p className="mt-1 text-[12px] leading-5 text-muted">
                The agent reaches one board inside it.
              </p>
              <div
                role="radiogroup"
                aria-label="Organization"
                className="mt-2 divide-y divide-line"
              >
                {organizations.map((org) => {
                  const chosen = orgChoice === org.id
                  return (
                    <button
                      key={org.id}
                      type="button"
                      role="radio"
                      aria-checked={chosen}
                      onClick={() => setOrgChoice(org.id)}
                      className="flex w-full items-center gap-3 py-3 text-left transition-colors hover:bg-soft/70"
                    >
                      <span
                        aria-hidden="true"
                        className={
                          'grid size-4 shrink-0 place-items-center rounded-full border ' +
                          (chosen ? 'border-accent bg-accent' : 'border-ink/25')
                        }
                      >
                        {chosen && <span className="size-1.5 rounded-full bg-white" />}
                      </span>
                      <span className="block min-w-0 flex-1 text-[14px] font-[510] text-ink wrap-anywhere">
                        <bdi>{org.name}</bdi>
                        <span className="mt-0.5 block text-[12px] leading-5 font-normal text-muted">
                          {org.members} {org.members === 1 ? 'member' : 'members'} · {org.boards}{' '}
                          {org.boards === 1 ? 'board' : 'boards'}
                        </span>
                      </span>
                      {org.id === organizationId && (
                        <span className="mt-1.5 shrink-0 rounded-full bg-soft px-2 py-0.5 text-[11px] font-medium text-muted ring-1 ring-ink/5">
                          Current
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            </div>
            <div className="border-t border-line bg-soft/60 px-6 py-4">
              {error}
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button
                  className="w-full sm:w-auto"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => decide(false)}
                >
                  Deny
                </Button>
                <Button
                  className="w-full sm:w-auto"
                  disabled={busy || !orgChoice}
                  onClick={continueToBoard}
                >
                  Continue
                </Button>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="border-t border-line px-6 py-4">
              <p className="text-[13px] font-semibold">Board it works on</p>
              {boards.length ? (
                <>
                  <div className="mt-2">
                    <Dropdown
                      label="Board it works on"
                      // A sentinel keeps "nothing chosen" selectable; the server
                      // still receives an empty board id until one is picked.
                      value={boardId || 'none'}
                      disabled={busy}
                      onChange={(next) => {
                        setBoard(next === 'none' ? '' : next)
                        setWrite(false)
                        setComment(false)
                        setAssign(false)
                      }}
                      options={[
                        { value: 'none', label: 'Choose a board' },
                        ...boards.map((board) => ({ value: board.id, label: board.title })),
                      ]}
                    />
                  </div>
                  <p className="mt-1.5 text-[12px] leading-5 text-muted">
                    One board per connection. To reach a second one, connect again.
                  </p>
                </>
              ) : (
                <p className="mt-1 text-[12px] leading-5 text-muted">
                  No boards in this organization yet. Create one, then start the connection from
                  your agent again.
                </p>
              )}
            </div>
            {boards.length > 0 && (
              <div className="border-t border-line px-6 py-4">
                <h2 className="text-[13px] font-semibold wrap-anywhere">
                  This will allow <bdi>{client}</bdi> to
                </h2>
                <div className="mt-1 divide-y divide-line">
                  <div className="flex items-start gap-3 py-3">
                    <span aria-hidden="true" className={mark + ' text-accent ring-accent/20'}>
                      <Eye size={16} />
                    </span>
                    <span className="block min-w-0 flex-1 text-[14px] font-[510] text-ink">
                      Read lists and cards
                      <span className="mt-0.5 block text-[12px] leading-5 font-normal text-muted">
                        Titles, descriptions and comments on the board you pick.
                      </span>
                    </span>
                    <span className="mt-1.5 shrink-0 rounded-full bg-soft px-2 py-0.5 text-[11px] font-medium text-muted ring-1 ring-ink/5">
                      Included
                    </span>
                  </div>
                  {canWrite && (
                    <Capability
                      icon={AddCard}
                      title="Create, edit and move cards"
                      checked={write}
                      disabled={busy || !selected}
                      onChange={setWrite}
                    >
                      Update checklists and claim unassigned cards for me.
                    </Capability>
                  )}
                  {canComment && (
                    <Capability
                      icon={ChatBubble}
                      title="Post comments and handoffs in my name"
                      checked={comment}
                      disabled={busy || !selected}
                      onChange={setComment}
                    >
                      Marked as AI activity; anyone who can read the board sees them.
                    </Capability>
                  )}
                  {canAssign && write && (
                    <Capability
                      icon={Users}
                      title="List member names and propose assignments"
                      checked={assign}
                      disabled={busy || !selected}
                      onChange={setAssign}
                    >
                      You confirm each assignment in OpenBoard before it happens.
                    </Capability>
                  )}
                </div>
                {write && comment && (
                  <p className="mt-2 text-[12px] leading-5 text-muted">
                    With both, the agent can also link blockers. A blocked task stays out of
                    available work until its prerequisites are done.
                  </p>
                )}
              </div>
            )}
            <div className="border-t border-line bg-soft/60 px-6 py-4">
              {boards.length > 0 && (
                <p className="text-[12px] leading-5 text-muted">
                  Only continue if you started this request. It can act while you’re offline; revoke
                  access any time in Settings.
                </p>
              )}
              {error}
              <div className="mt-3 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button
                  className="w-full sm:w-auto"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => decide(false)}
                >
                  Deny
                </Button>
                <Button
                  className="w-full sm:w-auto"
                  disabled={busy || !selected}
                  onClick={() => decide(true)}
                >
                  {comment
                    ? write
                      ? 'Allow edits and comments'
                      : 'Allow comments'
                    : write
                      ? 'Allow edits'
                      : 'Allow read access'}
                </Button>
              </div>
            </div>
          </>
        )}
      </section>
    </main>
  )
}
