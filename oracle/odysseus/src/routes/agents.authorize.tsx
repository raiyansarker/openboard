import { createFileRoute, Link, useLocation, useRouter } from '@tanstack/react-router'
import { motion, useReducedMotion } from 'motion/react'
import { useState } from 'react'
import {
  Combobox,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxList,
} from '@ui-sdk/react/combobox'
import { Avatar } from '../components/workspace-menus'
import { agentRequest, decideAgent } from '../client/agents'
import { boardSurface } from '../components/board-design'
import {
  AddCard,
  ChatBubble,
  Eye,
  Users,
  ArrowLeft,
  ChevronRight,
  Check,
  Search,
} from '../components/icons'
import { useOperation } from '../components/primitives'
import { Button, buttonStyle, CenterPage } from '../components/ui'
import { avatarColor, initials, listPalette } from '../domain/model'
import { organizationDirectory } from '../server/queries'

export const Route = createFileRoute('/agents/authorize')({
  head: () => ({
    meta: [{ title: 'Agent access · Open Board' }, { name: 'referrer', content: 'no-referrer' }],
  }),
  loader: async ({ location, context }) =>
    context.viewer
      ? {
          request: await agentRequest(location.searchStr),
          organizations: await organizationDirectory(),
        }
      : null,
  component: Authorize,
  errorComponent: () => (
    <CenterPage style={boardSurface('dots', 'lilac')}>
      <h1>Couldn’t verify this access request</h1>
      <p>Start a new connection from your agent and open the request in its own tab.</p>
      <Link className={buttonStyle()} to="/">
        Return to Open Board
      </Link>
    </CenterPage>
  ),
})

function Authorize() {
  const data = Route.useLoaderData()
  const { navigation, viewer } = Route.useRouteContext()
  const reduced = useReducedMotion()
  const hash = useLocation({ select: (location) => location.hash })
  const operation = useOperation()
  if (!data) return null
  const { organizations, request } = data
  const organization = organizations.find((org) => hash === 'boards/' + org.id)
  return (
    <main
      className="grid min-h-dvh place-items-center px-3 py-5 sm:p-8"
      style={boardSurface('dots', 'lilac')}
    >
      <motion.section
        layout={reduced ? false : 'position'}
        initial={reduced ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.26, ease: 'easeOut' }}
        aria-labelledby="consent-title"
        className="grid w-full min-w-0 max-w-[61rem] overflow-hidden rounded-[26px] bg-white shadow-panel ring-1 ring-ink/10 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]"
      >
        <header className="min-w-0 border-line bg-soft p-6 text-ink max-md:border-b sm:p-8 md:border-r">
          <div className="flex items-center gap-2.5 text-[17px] font-semibold tracking-tight">
            <img src="/logo.svg" width="34" height="34" alt="" /> Open Board
          </div>
          <h1
            id="consent-title"
            className="mt-5 text-[26px] leading-[1.16] font-[550] tracking-[-0.035em] wrap-anywhere md:mt-10 md:text-[28px] lg:text-[31px]"
          >
            <bdi className="text-accent">{request.client}</bdi> wants access to your boards
          </h1>
          {request.publisher ? (
            <p className="mt-3 text-[13px] text-muted wrap-anywhere">
              Verified publisher · <bdi>{request.publisher}</bdi>
            </p>
          ) : (
            <p className="mt-3 text-[13px] text-muted">
              <span className="font-medium text-amber-800">Unverified app.</span> Only approve
              requests you started.
            </p>
          )}
          {navigation && (
            <div className="mt-5 flex w-fit max-w-full items-center gap-2 rounded-full border border-line bg-white py-1.5 pr-3 pl-1.5 md:mt-7">
              <Avatar
                name={navigation.account.name}
                image={navigation.account.image}
                className="size-6 text-xs"
              />
              <bdi className="min-w-0 text-[13px] font-medium wrap-anywhere">
                {navigation.account.email}
              </bdi>
            </div>
          )}
        </header>
        <Consent
          key={viewer?.id + ':' + request.path + '#' + hash}
          request={request}
          organizations={organizations}
          organization={organization}
          operation={operation}
        />
      </motion.section>
    </main>
  )
}

const mark =
  'grid size-8 shrink-0 place-items-center rounded-[9px] bg-soft text-muted ring-1 ring-ink/5'

function Capability({
  icon: Icon,
  title,
  checked,
  disabled,
  onChange,
  children,
}: {
  icon: typeof Eye
  title: string
  checked: boolean
  disabled: boolean
  onChange: (checked: boolean) => void
  children: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex w-full items-start gap-3 py-3 text-left disabled:opacity-100"
    >
      <span
        aria-hidden="true"
        className={
          mark + ' transition-colors ' + (checked ? 'text-accent ring-accent/20' : 'text-muted')
        }
      >
        <Icon size={16} />
      </span>
      <span className="block min-w-0 flex-1 text-[14px] font-[510] text-ink">
        {title}
        <span className="mt-0.5 block text-[12px] leading-5 font-normal text-muted">
          {children}
        </span>
      </span>
      <span
        aria-hidden="true"
        className={
          'mt-1.5 flex h-6 w-10 shrink-0 items-center rounded-full p-[3px] ring-1 ring-inset transition-colors ' +
          (checked
            ? 'bg-accent ring-accent/40'
            : disabled
              ? 'bg-ink/10 ring-ink/5'
              : 'bg-ink/20 ring-ink/5')
        }
      >
        <span
          className={
            'size-[18px] rounded-full bg-white shadow-sm motion-safe:transition-transform ' +
            (checked ? 'translate-x-4' : '')
          }
        />
      </span>
    </button>
  )
}

type Organization = Awaited<ReturnType<typeof organizationDirectory>>[number]

function OrganizationMark({ org }: { org: Organization }) {
  const [failed, setFailed] = useState<string>()
  const color = listPalette[avatarColor(org.id)]
  const logo = org.logo && org.logo !== failed ? org.logo : null
  return (
    <span
      aria-hidden="true"
      className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-[13px] text-[15px] font-semibold tracking-tight ring-1 ring-ink/10 ring-inset"
      style={{ color, backgroundColor: logo ? 'white' : color + '1a' }}
    >
      {logo ? (
        <img
          src={logo}
          alt=""
          referrerPolicy="no-referrer"
          className="size-full object-contain"
          onError={() => setFailed(logo)}
        />
      ) : (
        initials(org.name)
      )}
    </span>
  )
}

function Consent({
  request,
  organizations,
  organization,
  operation,
}: {
  request: Awaited<ReturnType<typeof agentRequest>>
  organizations: Awaited<ReturnType<typeof organizationDirectory>>
  organization: Organization | undefined
  operation: ReturnType<typeof useOperation>
}) {
  const { scope, path } = request
  const router = useRouter()
  function changePage(event: React.MouseEvent<HTMLAnchorElement>) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)
      return
    event.preventDefault()
    if (operation.busy) return
    operation.clearError()
    const { pathname, searchStr } = router.state.location
    router.history.push(pathname + searchStr + event.currentTarget.hash)
  }
  const reduced = useReducedMotion()
  const boards = request.boards.filter((board) => board.organizationId === organization?.id)
  const [selection, setSelected] = useState<string[]>([])
  const selected = boards.filter((board) => selection.includes(board.id)).map((board) => board.id)
  const [search, setSearch] = useState('')
  const query = search.trim().toLowerCase()
  const visible = boards.filter((board) => board.title.toLowerCase().includes(query))
  const [write, setWrite] = useState(false)
  const { busy, run, error } = operation
  const [comment, setComment] = useState(false)
  const [assign, setAssign] = useState(false)
  const canAssign = scope.split(' ').includes('board:assign')
  const canWrite = scope.split(' ').includes('board:write')
  const canComment = scope.split(' ').includes('board:comment')
  function decide(approve: boolean) {
    void run(() =>
      decideAgent(
        path,
        approve,
        organization?.id,
        boards[0]?.memberId,
        selected,
        canWrite && write,
        canComment && comment,
        canAssign && assign,
      ),
    )
  }
  return (
    <motion.div
      initial={reduced ? false : { opacity: 0, x: organization ? 18 : -12 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.24, ease: 'easeOut' }}
      className="flex min-w-0 flex-col p-6 sm:p-10"
    >
      {!organization ? (
        <>
          <h2 className="text-[24px] leading-tight font-[570] tracking-tight">
            Choose an organization
          </h2>
          <p className="mt-2 text-sm text-muted">You’ll choose which boards to share next.</p>
          <nav
            aria-label="Organizations"
            className="my-5 -mx-3 max-h-96 space-y-1 overflow-y-auto p-0.5"
          >
            {organizations.map((org) => (
              <a
                key={org.id}
                href={'#boards/' + org.id}
                onClick={changePage}
                className="group flex items-center gap-3 rounded-2xl px-3 py-3.5 transition-colors hover:bg-accent/8 focus-visible:bg-accent/8 focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset active:bg-accent/15"
              >
                <OrganizationMark org={org} />
                <span className="min-w-0 flex-1 text-[15px] font-medium wrap-anywhere">
                  <bdi>{org.name}</bdi>
                  <span className="mt-0.5 block text-[13px] font-normal text-muted">
                    {org.members} {org.members === 1 ? 'member' : 'members'} · {org.boards}{' '}
                    {org.boards === 1 ? 'board' : 'boards'}
                  </span>
                </span>
                <ChevronRight
                  size={18}
                  className="shrink-0 text-muted group-hover:text-accent group-focus-visible:text-accent motion-safe:transition-transform motion-safe:group-hover:translate-x-1"
                />
              </a>
            ))}
          </nav>
        </>
      ) : (
        <>
          <a
            href="#organizations"
            onClick={changePage}
            className="mb-4 inline-flex w-fit items-center gap-1.5 rounded-md text-[13px] font-medium text-accent hover:underline"
          >
            <ArrowLeft size={15} /> Organizations
          </a>
          <h2 className="mb-5 flex items-center gap-3 text-[24px] leading-tight font-[570] tracking-tight wrap-anywhere">
            <OrganizationMark org={organization} />
            <bdi>{organization.name}</bdi>
          </h2>
          {boards.length ? (
            <>
              <fieldset disabled={busy} className="min-w-0">
                <legend className="flex w-full items-center justify-between text-sm font-semibold">
                  Boards
                  <span aria-live="polite" className="text-xs font-medium text-muted">
                    {selected.length} of {boards.length} selected
                  </span>
                </legend>
                <Combobox
                  open
                  multiple
                  filter={false}
                  query={search}
                  onQueryChange={setSearch}
                  value={selected}
                  onValueChange={setSelected}
                >
                  <div className="mt-2 overflow-hidden rounded-xl border border-line focus-within:border-accent/60">
                    <div className="relative">
                      <Search
                        size={16}
                        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
                      />
                      <ComboboxInput
                        aria-label="Search boards"
                        placeholder="Search boards"
                        className="rounded-none border-0 pl-9 focus:ring-0"
                      />
                    </div>
                    <div className="flex items-center gap-4 border-y border-line bg-soft/60 px-3 py-2 text-[13px] font-medium text-accent">
                      <button
                        type="button"
                        disabled={selected.length === boards.length}
                        onClick={() => {
                          setSearch('')
                          setSelected(boards.map((board) => board.id))
                        }}
                        className="enabled:hover:underline disabled:text-muted"
                      >
                        {query ? `Select all ${boards.length} boards` : 'Select all'}
                      </button>
                      <button
                        type="button"
                        disabled={!selected.length}
                        onClick={() => {
                          setSearch('')
                          setSelected([])
                        }}
                        className="enabled:hover:underline disabled:text-muted"
                      >
                        Deselect all
                      </button>
                    </div>
                    <ComboboxList
                      aria-label="Boards"
                      className="max-h-40 overflow-y-auto overscroll-contain"
                    >
                      {visible.map((board) => (
                        <ComboboxItem
                          key={board.id}
                          disabled={busy}
                          value={board.id}
                          label={board.title}
                          className="flex min-h-10 cursor-pointer items-center gap-3 px-3 py-2 text-sm data-highlighted:bg-soft aria-selected:bg-accent/5 aria-selected:text-accent"
                        >
                          <span className="grid size-4 shrink-0 place-items-center rounded-[5px] border border-ink/25">
                            <ComboboxItemIndicator className="grid size-4 -translate-x-px -translate-y-px place-items-center rounded-[5px] bg-accent text-white">
                              <Check size={12} strokeWidth={2.5} />
                            </ComboboxItemIndicator>
                          </span>
                          <bdi className="wrap-anywhere">{board.title}</bdi>
                        </ComboboxItem>
                      ))}
                    </ComboboxList>
                    {!visible.length && (
                      <p role="status" className="p-3 text-sm text-muted">
                        No matching boards.
                      </p>
                    )}
                  </div>
                </Combobox>
              </fieldset>
              <div className="mt-5">
                <h2 className="text-sm font-semibold">Permissions for selected boards</h2>
                <div className="mt-1 divide-y divide-line">
                  <div className="flex items-center gap-3 py-3">
                    <span aria-hidden="true" className={mark}>
                      <Eye size={16} />
                    </span>
                    <span className="min-w-0 flex-1 text-sm font-medium">
                      Read lists and cards
                      <span className="mt-0.5 block text-xs leading-5 font-normal text-muted">
                        Includes titles, descriptions and comments.
                      </span>
                    </span>
                    <span className="text-xs font-medium text-muted">Required</span>
                  </div>
                  {canWrite && (
                    <Capability
                      icon={AddCard}
                      title="Create, edit and move cards"
                      checked={write}
                      disabled={busy || !selected.length}
                      onChange={(next) => {
                        setWrite(next)
                        if (!next) setAssign(false)
                      }}
                    >
                      Update checklists and claim unassigned cards for me.
                    </Capability>
                  )}
                  {canComment && (
                    <Capability
                      icon={ChatBubble}
                      title="Post comments and handoffs in my name"
                      checked={comment}
                      disabled={busy || !selected.length}
                      onChange={setComment}
                    >
                      Board readers see these posts marked as AI activity.
                    </Capability>
                  )}
                  {canAssign && write && (
                    <Capability
                      icon={Users}
                      title="List member names and propose assignments"
                      checked={assign}
                      disabled={busy || !selected.length}
                      onChange={setAssign}
                    >
                      You confirm each assignment in Open Board before it happens.
                    </Capability>
                  )}
                </div>
              </div>
            </>
          ) : (
            <p className="mb-4 text-sm text-muted">
              This organization has no boards. Choose another organization or create a board and
              reconnect.
            </p>
          )}
        </>
      )}
      <footer className="mt-auto border-t border-line pt-4">
        {organization && (
          <p className="text-xs leading-5 text-muted">
            The agent can work while you’re offline. Revoke access in Settings → Connected agents.
          </p>
        )}
        {error}
        <div className="flex items-center justify-end gap-3 not-first:mt-4">
          <Button
            variant="text"
            className="min-h-10 px-3"
            disabled={busy}
            onClick={() => decide(false)}
          >
            Deny
          </Button>
          {organization && boards.length > 0 && (
            <Button
              className="rounded-full bg-accent px-5"
              disabled={busy || !selected.length}
              onClick={() => decide(true)}
            >
              {comment
                ? write
                  ? 'Allow edits and comments'
                  : 'Allow comments'
                : write
                  ? 'Allow edits'
                  : 'Allow read access'}
            </Button>
          )}
        </div>
      </footer>
    </motion.div>
  )
}
