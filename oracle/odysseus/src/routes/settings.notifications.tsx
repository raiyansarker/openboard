import { Dropdown } from '../components/dropdown'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { AtSign, ListTodo } from '../components/icons'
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
  head: () => ({ meta: [{ title: 'Notification settings · Open Board' }] }),
  loader: () => getPreferences(),
  component: NotificationSettings,
})

function DeliveryChoice({
  label,
  options,
  second,
  busy,
  disableSecond,
  onChange,
}: {
  label: string
  options: [string, string]
  second: boolean
  busy: boolean
  disableSecond?: boolean
  onChange: (second: boolean) => void
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="relative isolate grid w-full grid-cols-2 rounded-full bg-ink/[0.06] p-1 sm:w-52 sm:shrink-0"
    >
      <span
        aria-hidden="true"
        className={`absolute inset-y-1 left-1 -z-10 w-[calc(50%-0.25rem)] rounded-full bg-charcoal shadow-card motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-out ${second ? 'translate-x-full' : ''}`}
      />
      {options.map((option, index) => (
        <button
          key={option}
          type="button"
          aria-pressed={second === (index === 1)}
          className="min-h-9 rounded-full px-2 text-[13px] font-semibold text-muted transition-colors enabled:hover:text-ink aria-pressed:text-white aria-pressed:enabled:hover:text-white disabled:aria-pressed:opacity-100 pointer-coarse:min-h-10"
          disabled={busy || (index === 1 && disableSecond)}
          onClick={() => {
            if (second !== (index === 1)) onChange(index === 1)
          }}
        >
          {option}
        </button>
      ))}
    </div>
  )
}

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
        className="group grid size-11 place-items-center justify-self-center rounded-full outline-none disabled:opacity-100 sm:row-span-2"
      >
        <span
          aria-hidden="true"
          className="flex h-6 w-10 items-center rounded-full bg-ink/20 p-[3px] ring-1 ring-inset ring-ink/5 transition-colors group-enabled:group-hover:brightness-95 group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-accent group-aria-checked:bg-accent"
        >
          <span className="size-[18px] rounded-full bg-white shadow-sm group-aria-checked:translate-x-4 motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-out" />
        </span>
      </button>
    )
  }
  const row =
    'grid grid-cols-[minmax(0,1fr)_4rem_3rem] items-center gap-x-1 sm:grid-cols-[minmax(0,1fr)_6rem_6rem]'
  return (
    <SettingsPage title="Notification settings">
      <p className="text-sm leading-5 text-muted">
        Choose how you hear about activity across all your organizations.
      </p>
      <div className="mt-6 divide-y divide-line">
        <div className={row + ' pb-2 text-center text-[13px] font-medium text-muted'}>
          <span className="section-title text-left text-ink">Activity</span>
          <span>In app</span>
          <span>Email</span>
        </div>
        <div className={row + ' py-3 sm:py-4'}>
          <h2 className="flex items-center gap-2 text-[15px] font-semibold">
            <ListTodo size={17} className="hidden text-muted sm:block" /> Assignments
          </h2>
          <p className="col-span-full row-start-2 text-[13px] leading-5 text-muted sm:col-span-1 sm:pl-[25px]">
            Someone assigns you a board or card.
          </p>
          {control('assignmentsInApp', 'In-app assignments')}
          {control('assignmentEmail', 'Email assignments')}
        </div>
        <div className={row + ' py-3 sm:py-4'}>
          <h2 className="flex items-center gap-2 text-[15px] font-semibold">
            <AtSign size={17} className="hidden text-muted sm:block" /> Mentions
          </h2>
          <p className="col-span-full row-start-2 text-[13px] leading-5 text-muted sm:col-span-1 sm:pl-[25px]">
            Someone mentions you in chat, descriptions, comments or replies.
          </p>
          <span className="justify-self-center rounded-full px-0 py-1 text-xs font-medium whitespace-nowrap text-muted sm:row-span-2 sm:bg-ink/5 sm:px-2.5">
            Always on
          </span>
          {control('mentionEmail', 'Email mentions')}
        </div>
      </div>
      <section className="grid items-center gap-3 border-y border-line py-6 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-x-6">
        <div className="min-w-0">
          <h2 className="section-title">Email frequency</h2>
          <p className="mt-1 wrap-anywhere text-[13px] leading-5 text-muted">
            Delivered to <span className="font-medium text-ink">{navigation?.account.email}</span>
          </p>
        </div>
        <DeliveryChoice
          label="Email frequency"
          options={['Immediate', 'Daily digest']}
          second={Boolean(zone)}
          busy={busy}
          disableSecond={!digestAvailable}
          onChange={frequency}
        />
        <div className="text-[13px] leading-5 text-muted sm:col-span-2">
          <p>
            {zone
              ? 'One email around 9 AM (' + zone + ') on days with activity.'
              : 'Get an email as soon as new activity happens.'}
            {!digestAvailable && ' Daily delivery is unavailable.'}
          </p>
          {!available && (
            <p className="mt-1">
              Email delivery isn’t configured yet. Your choices will apply once it’s enabled.
            </p>
          )}
          {!emailVerified && (
            <p className="mt-1">Verify your email address to receive notifications.</p>
          )}
        </div>
      </section>
      {selected && (
        <section className="mt-6 space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="section-title">Board preferences</h2>
              <p className="mt-1 text-[13px] leading-5 text-muted">
                Default follows your account settings. Mentions stay in your inbox.
              </p>
            </div>
            <Dropdown
              label="Board for notifications"
              appearance="pill"
              className="w-full sm:w-52 sm:shrink-0"
              value={selected.id}
              disabled={busy}
              onChange={(id) => {
                setBoardId(id)
                setSaved(false)
                clearError()
              }}
              options={boards.map((board) => ({
                value: board.id,
                label:
                  board.title + (board.muteEmails || board.muteAssignments ? ' · Customized' : ''),
              }))}
            />
          </div>
          <div className="divide-y divide-line">
            <div className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-[15px] font-semibold">In-app assignments</h3>
                <p className="mt-1 text-[13px] leading-5 text-muted">
                  {selected.muteAssignments
                    ? 'Muted on this board'
                    : values.assignmentsInApp
                      ? 'Board and card assignments'
                      : 'Off in account settings'}
                </p>
              </div>
              <DeliveryChoice
                label="In-app assignments"
                options={['Default', 'Muted']}
                second={!!selected.muteAssignments}
                busy={busy}
                onChange={(muted) => changeBoard(muted, !!selected.muteEmails)}
              />
            </div>
            <div className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-[15px] font-semibold">Activity emails</h3>
                <p className="mt-1 text-[13px] leading-5 text-muted">
                  {selected.muteEmails
                    ? 'Muted on this board'
                    : values.mentionEmail && values.assignmentEmail
                      ? 'Assignments and mentions'
                      : values.mentionEmail
                        ? 'Mentions only'
                        : values.assignmentEmail
                          ? 'Assignments only'
                          : 'Off in account settings'}
                </p>
              </div>
              <DeliveryChoice
                label="Activity emails"
                options={['Default', 'Muted']}
                second={!!selected.muteEmails}
                busy={busy}
                onChange={(muted) => changeBoard(!!selected.muteAssignments, muted)}
              />
            </div>
          </div>
          <Button
            variant="text"
            className={selected.muteEmails || selected.muteAssignments ? undefined : 'invisible'}
            disabled={busy}
            onClick={() => changeBoard(false, false)}
          >
            Reset to account settings
          </Button>
        </section>
      )}
      <p role="status" className="mt-3 min-h-5 text-[13px] font-medium text-success">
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
