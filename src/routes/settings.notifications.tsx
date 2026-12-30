import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { SettingsPage } from '../components/settings-page'
import { Button } from '../components/ui'
import { Modal, useOperation } from '../components/primitives'
import { consentVersion, type EmailCategory, type Preferences } from '../domain/notifications'
import {
  getPreferences,
  savePreference,
  setDigestZone,
  saveBoardMute,
} from '../server/notifications'

export const Route = createFileRoute('/settings/notifications')({
  head: () => ({ meta: [{ title: 'Notification settings · OpenBoard' }] }),
  loader: () => getPreferences(),
  component: NotificationSettings,
})

function NotificationSettings() {
  const { preferences, available, emailVerified, boardOptions, digestZone, digestAvailable } =
    Route.useLoaderData()
  const { navigation } = Route.useRouteContext()
  const [values, setValues] = useState(preferences)
  const [zone, setZone] = useState(digestZone)
  const [boards, setBoards] = useState(boardOptions)
  const [boardId, setBoardId] = useState('')
  const selected = boards.find((board) => board.id === boardId) ?? boards[0]
  function changeBoard(muteAssignments: boolean, muteEmails: boolean) {
    if (!selected) return
    setSaved(false)
    void run(async () => {
      const data = await saveBoardMute({
        data: { boardId: selected.id, muteAssignments, muteEmails },
      })
      setBoards((current) =>
        current.map((board) =>
          board.id === data.boardId
            ? { ...board, muteEmails: data.muteEmails, muteAssignments: data.muteAssignments }
            : board,
        ),
      )
      setSaved(true)
    })
  }
  function frequency(daily: boolean) {
    setSaved(false)
    void run(async () => {
      const value = await setDigestZone({
        data: daily ? Intl.DateTimeFormat().resolvedOptions().timeZone : null,
      })
      setZone(value)
      setSaved(true)
    })
  }
  const [saved, setSaved] = useState(false)
  const [pending, setPending] = useState<EmailCategory>()
  const { busy, error, run, clearError } = useOperation()
  function save(data: Parameters<typeof savePreference>[0]['data']) {
    setSaved(false)
    void run(async () => {
      const change = await savePreference({ data })
      setValues((current) => ({ ...current, [change.key]: change.enabled }))
      setPending(undefined)
      setSaved(true)
    })
  }
  function toggle(key: keyof Preferences) {
    if (key === 'assignmentsInApp') save({ key, enabled: !values[key] })
    else if (values[key]) save({ key, enabled: false })
    else {
      clearError()
      setSaved(false)
      setPending(key)
    }
  }
  function cancel() {
    if (busy) return
    clearError()
    setPending(undefined)
  }
  function control(key: keyof Preferences, label: string) {
    return (
      <button
        type="button"
        role="switch"
        aria-label={label}
        aria-checked={values[key]}
        disabled={busy}
        onClick={() => toggle(key)}
        className="grid size-11 place-items-center justify-self-center rounded-lg hover:bg-soft"
      >
        <span
          className={`flex h-6 w-10 items-center rounded-full p-1 ${values[key] ? 'bg-accent' : 'bg-stone-300'}`}
        >
          <span
            className={`size-4 rounded-full bg-white shadow-sm motion-safe:transition-transform ${values[key] ? 'translate-x-4' : ''}`}
          />
        </span>
      </button>
    )
  }
  const row =
    'grid grid-cols-[minmax(0,1fr)_4rem_4rem] items-center gap-x-1 py-4 sm:grid-cols-[minmax(0,1fr)_6rem_6rem]'
  return (
    <SettingsPage title="Notification settings">
      <p className="text-sm leading-6 text-muted">
        Choose how you hear about activity across all your organizations. Email is optional. Turn it
        off at any time here.
      </p>
      <div className="mt-5 divide-y divide-line rounded-2xl border border-line bg-white px-3 shadow-card sm:px-5">
        <div className={row + ' text-center text-xs font-semibold text-muted'}>
          <span className="text-left">Activity</span>
          <span>In app</span>
          <span>Email</span>
        </div>
        <div className={row}>
          <div>
            <h2 className="font-semibold">Assignments</h2>
            <p className="mt-1 text-[13px] text-muted">Someone assigns you a board or card.</p>
          </div>
          {control('assignmentsInApp', 'In-app assignments')}
          {control('assignmentEmail', 'Email assignments')}
        </div>
        <div className={row}>
          <div>
            <h2 className="font-semibold">Mentions</h2>
            <p className="mt-1 text-[13px] text-muted">
              Someone mentions you in chat, a description, a comment or a reply.
            </p>
          </div>
          <span className="text-center text-xs font-medium text-muted">Always on</span>
          {control('mentionEmail', 'Email mentions')}
        </div>
      </div>
      <p className="mt-5 text-sm text-muted">
        Email goes to{' '}
        <strong className="wrap-anywhere text-ink">{navigation?.account.email}</strong>.
      </p>
      {!available && (
        <p className="mt-2 text-sm text-muted">
          Email delivery isn’t configured yet. Your choices will apply once it’s enabled.
        </p>
      )}
      {!emailVerified && (
        <p className="mt-2 text-sm text-muted">
          Verify your email address to receive notifications.
        </p>
      )}
      <section className="mt-6 space-y-2">
        <h2 className="font-semibold">Email frequency</h2>
        <div className="inline-flex rounded-xl bg-stone-200/60 p-1">
          {['Immediate', 'Daily digest'].map((label, i) => (
            <button
              key={label}
              type="button"
              aria-pressed={Boolean(zone) === (i === 1)}
              className="rounded-lg px-3 py-2 text-[13px] font-semibold text-muted aria-pressed:bg-white aria-pressed:text-ink aria-pressed:shadow-card"
              disabled={busy || (i === 1 && !digestAvailable)}
              onClick={() => frequency(i === 1)}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="text-[13px] leading-5 text-muted">
          {zone
            ? 'Activity arrives around 9 AM (' + zone + '). Days with no updates are skipped.'
            : 'Receive each enabled email as activity happens.'}{' '}
          {!digestAvailable && 'Daily delivery is unavailable.'} Changes apply to future activity.
        </p>
      </section>
      {selected && (
        <section className="mt-7 space-y-3">
          <h2 className="font-semibold">Board preferences</h2>
          <p className="text-[13px] leading-5 text-muted">
            Mute updates for a board in this organization. Mentions always appear in your inbox.
          </p>
          <select
            aria-label="Board for notifications"
            value={selected.id}
            disabled={busy}
            onChange={(event) => setBoardId(event.target.value)}
            className="w-full min-w-0 truncate rounded-xl border border-line bg-white px-3 py-2.5 text-sm"
          >
            {boards.map((board) => (
              <option key={board.id} value={board.id}>
                {board.title}
                {board.muteEmails || board.muteAssignments ? ' · Customized' : ''}
              </option>
            ))}
          </select>
          <div className="divide-y divide-line rounded-2xl border border-line bg-white px-4 shadow-card">
            <label className="flex cursor-pointer flex-row items-center justify-between gap-4 py-3 text-sm">
              <span>
                Mute in-app assignments
                <span className="mt-0.5 block text-xs text-muted">
                  {!values.assignmentsInApp
                    ? 'Off for your account'
                    : selected.muteAssignments
                      ? 'Muted on this board'
                      : 'On for this board'}
                </span>
              </span>
              <input
                type="checkbox"
                disabled={busy}
                checked={!!selected.muteAssignments}
                onChange={(e) => changeBoard(e.target.checked, !!selected.muteEmails)}
              />
            </label>
            <label className="flex cursor-pointer flex-row items-center justify-between gap-4 py-3 text-sm">
              <span>
                Mute activity emails
                <span className="mt-0.5 block text-xs text-muted">
                  {selected.muteEmails
                    ? 'Muted on this board'
                    : values.mentionEmail && values.assignmentEmail
                      ? 'Assignments and mentions'
                      : values.mentionEmail
                        ? 'Mentions only'
                        : values.assignmentEmail
                          ? 'Assignments only'
                          : 'Off for your account'}
                </span>
              </span>
              <input
                type="checkbox"
                disabled={busy}
                checked={!!selected.muteEmails}
                onChange={(e) => changeBoard(!!selected.muteAssignments, e.target.checked)}
              />
            </label>
          </div>
          {(selected.muteEmails || selected.muteAssignments) && (
            <Button variant="text" disabled={busy} onClick={() => changeBoard(false, false)}>
              Reset to account settings
            </Button>
          )}
        </section>
      )}
      <p role="status" className="mt-3 text-sm font-medium text-success">
        {busy ? 'Saving…' : saved ? 'Preferences saved' : ''}
      </p>
      {pending ? (
        <Modal
          title={pending === 'assignmentEmail' ? 'Get assignment emails?' : 'Get mention emails?'}
          onDismiss={cancel}
        >
          <div className="space-y-4 text-sm leading-6">
            <p>
              Email <strong className="wrap-anywhere">{navigation?.account.email}</strong>{' '}
              {pending === 'assignmentEmail'
                ? 'when someone assigns you a board or card.'
                : 'when someone mentions you in board chat, a description, a comment or a reply.'}
            </p>
            <p className="text-muted">
              This applies to all your organizations. Emails include the sender’s name, the board or
              card title and a link. You can turn them off in Notification settings.
            </p>
            {!available && <p>Delivery will start once email is configured.</p>}
            {!emailVerified && <p>Delivery requires a verified address.</p>}
            {error}
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" disabled={busy} onClick={cancel}>
                Keep off
              </Button>
              <Button
                disabled={busy}
                onClick={() =>
                  save({ key: pending, enabled: true, confirmedVersion: consentVersion })
                }
              >
                {busy ? 'Saving…' : 'Turn on emails'}
              </Button>
            </div>
          </div>
        </Modal>
      ) : (
        error
      )}
    </SettingsPage>
  )
}
