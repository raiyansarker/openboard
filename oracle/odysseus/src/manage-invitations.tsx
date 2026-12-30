import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api, type Organization } from './api'
import { Confirm } from './confirm'
import type { Invitation } from './invitations'

export function ManageInvitations({ team }: { team: Organization }) {
  const [revoke, setRevoke] = useState<Invitation>()
  const cache = useQueryClient()
  const queryKey = ['offers', team.id]
  const path = 'organizations/' + team.id + '/invitations'
  const offers = useQuery({ queryKey, queryFn: () => api<Invitation[]>(path), staleTime: 0 })
  const create = useMutation({
    mutationFn: (input: { email: string; role: string }) => api(path, input),
    onSuccess: () => cache.invalidateQueries({ queryKey }),
  })
  const cancel = useMutation({
    mutationFn: (id: string) => api(path + '/' + id, undefined, 'DELETE'),
    onSuccess: async () => {
      setRevoke(undefined)
      await cache.invalidateQueries({ queryKey })
    },
  })
  return (
    <section aria-labelledby="invite">
      <h2 id="invite">Invite people</h2>
      {(team.can.inviteMember || team.can.inviteAdmin) && (
        <form
          className="invite-form"
          onSubmit={(event) => {
            event.preventDefault()
            const form = event.currentTarget
            const data = new FormData(form)
            create.mutate(
              { email: String(data.get('email')).trim(), role: String(data.get('role')) },
              { onSuccess: () => form.reset() },
            )
          }}
        >
          <input
            name="email"
            type="email"
            required
            disabled={create.isPending}
            maxLength={254}
            aria-label="Email to invite"
            placeholder="teammate@example.com"
          />
          <select name="role" aria-label="Invitation role" disabled={create.isPending}>
            {team.can.inviteMember && <option value="member">Member</option>}
            {team.can.inviteAdmin && <option value="admin">Admin</option>}
          </select>
          <button disabled={create.isPending}>Create invitation</button>
        </form>
      )}
      <p className="subtle">
        Everyone who joins can edit all boards in {team.name}. Invitations appear in OpenBoard for
        48 hours. Share the link yourself if needed.
      </p>
      {create.isSuccess && <p role="status">Invitation created for {create.variables.email}.</p>}
      {create.error && <p role="alert">{create.error.message}</p>}
      {offers.error ? (
        <p role="alert">
          Couldn’t load pending invitations. <button onClick={() => offers.refetch()}>Retry</button>
        </p>
      ) : (
        offers.data &&
        offers.data.length > 0 && (
          <ul className="people" aria-label="Pending invitations">
            {offers.data.map((offer) => (
              <li key={offer.id}>
                <div className="person">
                  <b>{offer.email}</b>
                  <div className="subtle">
                    {offer.role === 'member' ? 'Member' : 'Admin'} · Expires{' '}
                    <time dateTime={offer.expiresAt}>
                      {new Date(offer.expiresAt).toLocaleString()}
                    </time>
                  </div>
                </div>
                <div className="row-actions">
                  <CopyLink offer={offer} />
                  {team.can.revokeInvitation && (
                    <button
                      className="quiet remove"
                      aria-label={'Revoke invitation for ' + offer.email}
                      onClick={() => {
                        cancel.reset()
                        setRevoke(offer)
                      }}
                    >
                      Revoke
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )
      )}
      {revoke && (
        <Confirm
          title="Revoke invitation?"
          action="Revoke"
          danger
          busy={cancel.isPending}
          error={cancel.error}
          onCancel={() => setRevoke(undefined)}
          onConfirm={() => cancel.mutate(revoke.id)}
        >
          <p>
            {revoke.email} will no longer be able to join {team.name} using this link.
          </p>
        </Confirm>
      )}
    </section>
  )
}

function CopyLink({ offer }: { offer: Invitation }) {
  const [state, setState] = useState<'ready' | 'copied' | 'manual'>('ready')
  const url = new URL('/invitations/' + offer.id, location.origin).href
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setState('copied')
    } catch {
      setState('manual')
    }
  }
  if (state === 'manual')
    return (
      <input
        aria-label={'Invitation link for ' + offer.email}
        readOnly
        value={url}
        onFocus={(event) => event.target.select()}
        onClick={(event) => event.currentTarget.select()}
      />
    )
  return (
    <button
      aria-live="polite"
      aria-label={'Copy invitation link for ' + offer.email}
      onClick={copy}
      onBlur={() => setState('ready')}
    >
      {state === 'copied' ? 'Copied' : 'Copy link'}
    </button>
  )
}
