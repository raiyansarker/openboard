import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { agentDirectory, disconnectAgent } from '../client/agents'
import { Sparkles } from '../components/icons'
import { Modal, useOperation } from '../components/primitives'
import { SettingsPage } from '../components/settings-page'
import { Button } from '../components/ui'

export const Route = createFileRoute('/settings/agents')({
  head: () => ({ meta: [{ title: 'Connected agents · OpenBoard' }] }),
  loader: () => agentDirectory(),
  component: ConnectedAgents,
})

const actions = {
  create_card: 'created',
  update_card: 'edited',
  move_card: 'moved',
  claim_card: 'claimed',
  post_comment: 'commented on',
  post_handoff: 'posted a handoff on',
  report_blocker: 'reported a blocker on',
}

function ConnectedAgents() {
  const { grants, serverUrl, changes = [] } = Route.useLoaderData()
  const [removed, setRemoved] = useState<string[]>([])
  const [pending, setPending] = useState<string>()
  const { run, busy, error, clearError } = useOperation()
  const connections = grants.filter((grant) => !removed.includes(grant.id))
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
                </h3>
                <p>
                  {grant.title} ·{' '}
                  {grant.scope === 'board:read'
                    ? 'Read only'
                    : [
                        'Read',
                        grant.scope.split(' ').includes('board:write') && 'edit',
                        grant.scope.split(' ').includes('board:comment') && 'comment',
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
