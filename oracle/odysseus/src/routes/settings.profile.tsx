import { createFileRoute } from '@tanstack/react-router'
import { authClient } from '../client/auth-client'
import { Lock } from '../components/icons'
import { useSettingsForm } from '../components/settings-form'
import { PhotoField, SettingsPage } from '../components/settings-page'
import { Input, PanelForm } from '../components/ui'

export const Route = createFileRoute('/settings/profile')({
  head: () => ({ meta: [{ title: 'My profile · Open Board' }] }),
  component: Profile,
})

function Profile() {
  const { data } = authClient.useSession()
  return (
    <SettingsPage title="My profile">
      {data && <ProfileForm key={data.user.id} user={data.user} />}
    </SettingsPage>
  )
}

function ProfileForm({ user }: { user: typeof authClient.$Infer.Session.user }) {
  const {
    values: { name, image },
    update,
    busy,
    submit,
    setPreparing,
    actions,
  } = useSettingsForm({ name: user.name, image: user.image ?? null })
  const blank = !name.trim()
  return (
    <PanelForm
      onSubmit={submit(async (data) => {
        const result = await authClient.updateUser(
          data.image === user.image ? { name: data.name } : data,
        )
        if (result.error) throw new Error(result.error.message || 'Couldn’t save your profile.')
      })}
    >
      <PhotoField
        onPreparing={setPreparing}
        name={name}
        value={image}
        disabled={busy}
        onChange={(image) => update({ image })}
      />
      <label>
        <span className="flex items-center justify-between">
          Display name
          {blank && (
            <span id="name-error" role="alert" className="text-xs font-normal text-danger">
              Enter a display name.
            </span>
          )}
          {name.length >= 65 && (
            <span aria-hidden="true" className="text-xs font-normal tabular-nums text-muted">
              {name.length}/80
            </span>
          )}
        </span>
        <Input
          required
          aria-invalid={blank}
          aria-describedby={blank ? 'name-error' : undefined}
          maxLength={80}
          autoComplete="name"
          disabled={busy}
          value={name}
          onChange={(e) => update({ name: e.target.value })}
        />
      </label>
      <label>
        Email address
        <span className="relative block">
          <Input type="email" readOnly value={user.email} className="bg-soft pr-10 text-muted" />
          <Lock
            aria-hidden="true"
            size={15}
            className="absolute top-1/2 right-4 -translate-y-1/2 text-muted"
          />
        </span>
      </label>
      {actions('Profile saved')}
    </PanelForm>
  )
}
