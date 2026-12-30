import { createFileRoute } from '@tanstack/react-router'
import { authClient } from '../client/auth-client'
import { Lock } from '../components/icons'
import { useSettingsForm } from '../components/settings-form'
import { PhotoField, SettingsPage } from '../components/settings-page'
import { Input, PanelForm } from '../components/ui'

export const Route = createFileRoute('/settings/profile')({
  head: () => ({ meta: [{ title: 'My profile · OpenBoard' }] }),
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
  return (
    <PanelForm
      onSubmit={submit(async (data) => {
        const result = await authClient.updateUser(data)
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
        Display name
        <Input
          required
          maxLength={80}
          autoComplete="name"
          disabled={busy}
          value={name}
          onChange={(e) => update({ name: e.target.value })}
        />
      </label>
      <label>
        <span className="flex items-center justify-between">
          Email address
          <span className="flex items-center gap-1 font-normal text-muted text-xs">
            <Lock size={13} />
            Read only
          </span>
        </span>
        <Input type="email" readOnly value={user.email} className="bg-soft text-muted" />
      </label>
      {actions('Profile saved')}
    </PanelForm>
  )
}
