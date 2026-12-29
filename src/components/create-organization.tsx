import { Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { authClient } from '../client/auth-client'
import { ArrowRight } from './icons'
import { OrganizationFields } from './organization-fields'
import { useOperation } from './primitives'
import { useSettingsDraft } from './settings-draft'
import { Button, PanelForm } from './ui'

export function CreateOrganizationForm({ first = false }: { first?: boolean }) {
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [handle, setHandle] = useState<string>()
  const slug =
    handle ??
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 48)
      .replace(/^-|-$/g, '')
  const { busy, run, error } = useOperation()
  useSettingsDraft(!first && !!(name.trim() || slug))
  return (
    <PanelForm
      onSubmit={(event) => {
        event.preventDefault()
        if (!name.trim() || !slug) return
        void run(async () => {
          const result = await authClient.organization.create({ name: name.trim(), slug })
          if (result.error) {
            if (result.error.code === 'ORGANIZATION_ALREADY_EXISTS')
              throw new Error('That handle is taken. Try another one.')
            throw new Error(result.error.message || 'Couldn’t create the organization. Try again.')
          }
          await navigate({ to: '/', replace: true, ignoreBlocker: true })
        })
      }}
    >
      <OrganizationFields
        name={name}
        slug={slug}
        disabled={busy}
        onName={setName}
        onSlug={setHandle}
      />
      {error}
      <Button
        type="submit"
        disabled={busy || !name.trim() || !slug}
        className="min-h-10 rounded-xl text-sm"
      >
        {busy ? 'Creating…' : 'Create organization'} <ArrowRight />
      </Button>
      {first ? (
        <Button
          variant="text"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const result = await authClient.signOut()
              if (result.error) throw new Error('Couldn’t sign out. Try again.')
              window.location.assign('/login')
            })
          }
        >
          Sign out
        </Button>
      ) : (
        <Link to="/" className="text-center font-medium text-muted hover:text-ink">
          Back to boards
        </Link>
      )}
    </PanelForm>
  )
}
