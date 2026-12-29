import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { authClient } from '../client/auth-client'
import { Lock } from '../components/icons'
import { useOperation } from '../components/primitives'
import { useSettingsDraft } from '../components/settings-draft'
import { PhotoField, SettingsPage } from '../components/settings-page'
import { Button, PanelForm } from '../components/ui'

export const Route = createFileRoute('/profile')({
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
  const [name, setName] = useState(user.name)
  const [image, setImage] = useState(user.image ?? null)
  const { busy, error, run } = useOperation()
  const [preparing, setPreparing] = useState(false)
  const [saved, setSaved] = useState(false)
  const changed = name.trim() !== user.name || image !== (user.image ?? null)
  useSettingsDraft((changed && !saved) || preparing)
  return (
    <PanelForm
      className="gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (preparing || !name.trim() || !changed) return
        void run(async () => {
          const result = await authClient.updateUser({ name: name.trim(), image })
          if (result.error) throw new Error(result.error.message || 'Couldn’t save your profile.')
          setName(name.trim())
          setSaved(true)
        })
      }}
    >
      <div className="rounded-2xl bg-linear-to-br from-violet-100/80 via-[#f7f6fb] to-soft px-4 pt-4 sm:px-5 [&_div.border-b]:border-0 [&_div.border-b]:pb-4">
        <PhotoField
          onPreparing={setPreparing}
          name={name}
          value={image}
          disabled={busy}
          onChange={(value) => {
            setImage(value)
            setSaved(false)
          }}
        />
      </div>
      <label>
        Display name
        <input
          required
          maxLength={80}
          autoComplete="name"
          disabled={busy}
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setSaved(false)
          }}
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
        <input type="email" readOnly value={user.email} className="bg-soft text-muted" />
      </label>
      {error}
      <div className="flex items-center justify-end gap-3 border-t border-line pt-4">
        {changed && (
          <Button
            variant="text"
            disabled={busy || preparing}
            onClick={() => {
              setImage(user.image ?? null)
              setName(user.name)
              setSaved(false)
            }}
          >
            Discard changes
          </Button>
        )}
        {saved && (
          <span role="status" className="text-success">
            Profile saved
          </span>
        )}
        <Button type="submit" disabled={busy || preparing || !changed || !name.trim()}>
          {busy ? 'Saving…' : 'Save changes'}
        </Button>
      </div>
    </PanelForm>
  )
}
