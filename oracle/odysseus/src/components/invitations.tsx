import { Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { authClient } from '../client/auth-client'
import { boardInbox } from '../client/invitations'
import { Users } from './icons'
import { Button, buttonStyle } from './ui'

export function InvitationInbox() {
  const [pending, setPending] = useState<{ id: string; organizationName: string }[]>([])
  const [boards, setBoards] = useState<Awaited<ReturnType<typeof boardInbox>>>([])
  const [problem, setProblem] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    if (attempt) setProblem('')
    let loading = false
    async function refresh() {
      if (loading) return
      loading = true
      try {
        const [result, shared] = await Promise.all([
          authClient.organization.listUserInvitations(),
          boardInbox(),
        ])
        if (!active) return
        setBoards(shared)
        if (result.error) {
          if (result.error.status === 403) {
            setPending([])
            setProblem('Verify your email address with your sign-in provider to see invitations.')
            return
          }
          throw result.error
        }
        setProblem('')
        setPending(result.data.filter((inv) => new Date(inv.expiresAt).getTime() > Date.now()))
      } catch {
        if (active) setProblem('Couldn’t check for invitations.')
      } finally {
        loading = false
      }
    }
    void refresh()
    window.addEventListener('focus', refresh)
    window.addEventListener('online', refresh)
    return () => {
      active = false
      window.removeEventListener('focus', refresh)
      window.removeEventListener('online', refresh)
    }
  }, [attempt])
  if (!pending.length && !problem && !boards.length) return null
  return (
    <section aria-label="Your invitations" className="mb-5 space-y-2">
      {problem && (
        <p
          role="alert"
          className="rounded-xl border border-line bg-white p-3 text-[13px] text-muted"
        >
          {problem}{' '}
          <Button variant="text" onClick={() => setAttempt((n) => n + 1)}>
            Retry
          </Button>
        </p>
      )}
      {boards.map((board) => (
        <div
          key={board.id}
          className="flex items-center gap-3 rounded-2xl border border-violet-200 bg-violet-50 p-3 text-left"
        >
          <Users className="text-accent" size={18} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-accent" title={board.organization}>
              {board.accepted ? 'Shared with you' : 'Board invitation'} · {board.role}
              {' · '}
              {board.organization}
            </p>
            <p className="truncate font-semibold">{board.title}</p>
          </div>
          <Link to="/shared/$key" params={{ key: board.id }} className={buttonStyle('secondary')}>
            {board.accepted ? 'Open board' : 'Review'}
          </Link>
        </div>
      ))}
      {pending.map((inv) => (
        <div
          key={inv.id}
          className="flex items-center gap-3 rounded-2xl border border-violet-200 bg-violet-50 p-3 text-left"
        >
          <Users className="text-accent" size={18} />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-accent">Invitation to join</p>
            <p className="truncate font-semibold">{inv.organizationName}</p>
          </div>
          <Link
            to="/invitations/$invitationId"
            params={{ invitationId: inv.id }}
            className={buttonStyle('secondary')}
          >
            Review
          </Link>
        </div>
      ))}
    </section>
  )
}
