import { createFileRoute, Link } from '@tanstack/react-router'
import { useState } from 'react'
import { agentRequest, decideAgent } from '../client/agents'
import { boardSurface } from '../components/board-design'
import { Check, Sparkles } from '../components/icons'
import { useOperation } from '../components/primitives'
import { Button, buttonStyle, CenterPage, Checkbox } from '../components/ui'

export const Route = createFileRoute('/agents/authorize')({
  head: () => ({
    meta: [{ title: 'Agent access · OpenBoard' }, { name: 'referrer', content: 'no-referrer' }],
  }),
  loader: ({ location, context }) => (context.viewer ? agentRequest(location.searchStr) : null),
  component: Authorize,
  errorComponent: () => (
    <CenterPage>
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
  return data ? <Consent key={data.path} request={data} /> : null
}

function Consent({ request }: { request: Awaited<ReturnType<typeof agentRequest>> }) {
  const { client, redirectUri, scope, boards, path } = request
  const { navigation, viewer } = Route.useRouteContext()
  const [boardId, setBoard] = useState('')
  const [write, setWrite] = useState(false)
  const { busy, run, error } = useOperation()
  const [comment, setComment] = useState(false)
  const [assign, setAssign] = useState(false)
  const canAssign = scope.split(' ').includes('board:assign')
  const selected = boards.find((board) => board.id === boardId)
  const canWrite = scope.split(' ').includes('board:write')
  const canComment = scope.split(' ').includes('board:comment')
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
      <section className="w-full max-w-md rounded-3xl bg-white p-6 text-sm leading-5 shadow-panel sm:p-8">
        <div className="mb-4 flex items-center gap-2" aria-hidden="true">
          <img src="/logo.svg" alt="" width="36" height="36" />
          <span className="w-7 border-b-2 border-dotted border-accent/50" />
          <Sparkles size={36} className="rounded-xl bg-accent/10 p-2 text-accent" />
        </div>
        <h1 className="font-display text-2xl font-semibold tracking-tight">Allow agent access?</h1>
        <p className="mt-1 text-muted wrap-anywhere">Signed in as {navigation?.account.email}</p>
        <div className="my-5 rounded-xl bg-amber-50 p-3 text-[13px] text-amber-950">
          <p className="font-semibold wrap-anywhere">
            <bdi>{client}</bdi> ·{' '}
            {request.publisher ? (
              <>
                Verified publisher <bdi>{request.publisher}</bdi>
              </>
            ) : (
              'Unverified app name'
            )}
          </p>
          <p>Only continue if you started this request and trust the app receiving access at</p>
          <code dir="ltr" className="mt-1 block text-xs wrap-anywhere">
            {redirectUri}
          </code>
        </div>
        {boards.length ? (
          <>
            <label className="block font-semibold wrap-anywhere">
              Board in {navigation?.organization.name}
              <select
                className="ui-field mt-2 min-h-11 w-full font-normal"
                value={boardId}
                disabled={busy}
                onChange={(event) => {
                  setBoard(event.target.value)
                  setWrite(false)
                  setComment(false)
                  setAssign(false)
                }}
              >
                <option value="" disabled>
                  Choose a board
                </option>
                {boards.map((board) => (
                  <option value={board.id} key={board.id}>
                    {board.title}
                  </option>
                ))}
              </select>
            </label>
            <div className="mt-4 flex items-center gap-2.5">
              <Check className="text-accent" /> Read lists and cards
            </div>
            {canWrite && (
              <label className="mt-1 flex min-h-11 flex-row cursor-pointer items-start gap-2.5 py-2">
                <Checkbox
                  checked={write}
                  disabled={busy || !selected}
                  onChange={(e) => {
                    setWrite(e.target.checked)
                    setAssign(false)
                  }}
                />
                <span>
                  Create, edit and move cards, update checklists and claim unassigned cards for me
                </span>
              </label>
            )}
            {canAssign && write && (
              <label className="mt-1 flex min-h-11 cursor-pointer items-start gap-2.5 py-2">
                <Checkbox
                  checked={assign}
                  disabled={busy || !selected}
                  onChange={(e) => setAssign(e.target.checked)}
                />
                <span>
                  List member names and propose assignments. You must confirm each change in
                  OpenBoard.
                </span>
              </label>
            )}
            {canComment && (
              <label className="mt-1 flex min-h-11 flex-row cursor-pointer items-start gap-2.5 py-2">
                <Checkbox
                  checked={comment}
                  disabled={busy || !selected}
                  onChange={(e) => setComment(e.target.checked)}
                />
                <span>
                  Post comments and handoffs in my name, marked as AI activity. Anyone who can read
                  the board can see them.
                </span>
              </label>
            )}
            {write && comment && (
              <p className="mt-2 text-[13px] text-muted">
                With both permissions, the agent can link blockers. Blocked tasks stay out of
                available work until their prerequisites are complete.
              </p>
            )}
            <p className="my-4 text-[13px] text-muted">
              Other members can see when this agent works on your behalf, even while you’re offline.
              Revoke access in Settings under Connected agents.
            </p>
          </>
        ) : (
          <p className="my-4">Create a board in this organization before connecting an agent.</p>
        )}
        {error}
        <div className="mt-4 flex gap-3">
          <Button
            className="flex-1"
            variant="secondary"
            disabled={busy}
            onClick={() => decide(false)}
          >
            Deny
          </Button>
          <Button className="flex-1" disabled={busy || !selected} onClick={() => decide(true)}>
            {comment
              ? write
                ? 'Allow edits and comments'
                : 'Allow comments'
              : write
                ? 'Allow edits'
                : 'Allow read access'}
          </Button>
        </div>
      </section>
    </main>
  )
}
