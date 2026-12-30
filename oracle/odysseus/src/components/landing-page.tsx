import { Link } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { boardSurface, listStyle } from './board-design'
import { ArrowRight, Check, Globe, Grip, Lock, Play, Users } from './icons'
import { ListMark, Modal, Tag } from './primitives'
import { Button, buttonStyle } from './ui'

const columns = [
  { title: 'To do', color: 'cobalt' },
  { title: 'In progress', color: 'violet' },
  { title: 'Done', color: 'green' },
] as const

const tasks = [
  {
    title: 'Scout the mountain trail',
    stage: 0,
    owner: 'Mo',
    cover: 'summit',
    label: 'Fieldwork',
    color: 'orange',
    note: 'Find a spot with a clear view of the last ridge at sunset. Mark a shorter route back for the camera crew.',
  },
  {
    title: 'Write the editor’s letter',
    stage: 0,
    owner: 'Jo',
    cover: null,
    label: 'Editorial',
    color: 'blue',
    note: 'Introduce this issue’s theme, the small rituals of getting outside.',
  },
  {
    title: 'Choose the cover art',
    stage: 1,
    owner: 'Ada',
    cover: 'bloom',
    label: 'Design',
    color: 'violet',
    note: 'The violet print is ready. Check how the petals line up with the spine before sending the final artwork.',
  },
  {
    title: 'Review photo captions',
    stage: 1,
    owner: 'Mo',
    cover: null,
    label: 'Editorial',
    color: 'blue',
    note: 'Double-check every place name with the photographers.',
  },
  {
    title: 'Map the coastal route',
    stage: 2,
    owner: 'Jo',
    cover: 'tide',
    label: 'Fieldwork',
    color: 'orange',
    note: 'The finished map includes both ferry stops and a short detour to the lighthouse.',
  },
  {
    title: 'Book the print run',
    stage: 2,
    owner: 'Ada',
    cover: null,
    label: 'Production',
    color: 'teal',
    note: 'The printer confirmed the paper stock and reserved a slot for Friday.',
  },
] as const

const sharing = [
  {
    Icon: Users,
    title: 'Work together',
    text: 'Assign a card, add a checklist and discuss the details. Your team sees changes as they happen.',
  },
  {
    Icon: Lock,
    title: 'Invite a guest',
    text: 'Give a client a view of one board, or let a collaborator edit its cards and lists.',
  },
  {
    Icon: Globe,
    title: 'Publish a board',
    text: 'Share a read-only link to cards, photos and comments. Turn it off when the project wraps.',
  },
]

function Wordmark() {
  return (
    <span className="inline-flex items-center gap-2.5 font-display text-[22px] font-bold tracking-[-0.055em]">
      <img alt="" width="34" height="34" src="/favicon.svg" />
      OpenBoard
    </span>
  )
}

export function LandingPage() {
  return (
    <div className="min-h-dvh bg-[#fbfbfd] font-sans text-[#252430]">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5 sm:px-9 sm:py-7">
        <Wordmark />
        <nav className="flex items-center gap-7 text-sm font-semibold" aria-label="Main">
          <a href="#sharing" className="hidden text-charcoal hover:text-accent sm:inline">
            Sharing
          </a>
          <Link
            to="/login"
            className={buttonStyle(
              'secondary',
              'h-10 rounded-full px-5 text-sm hover:border-ink/30',
            )}
          >
            Sign in
          </Link>
        </nav>
      </header>
      <main>
        <section className="mx-auto max-w-6xl px-4 pt-10 pb-12 text-center sm:pt-14 sm:pb-16">
          <h1 className="font-display text-[clamp(2.65rem,7vw,5.75rem)] leading-[1.12] font-bold tracking-[-0.073em] text-balance">
            From idea to{' '}
            <span className="relative inline-flex -rotate-3 items-center gap-[.16em] rounded-[.25em] border border-[#cfc1fc] bg-[#e7dfff] px-[.21em] pb-[.06em] text-[#6040bf] shadow-[0_4px_0_#d5c9ff]">
              <Check
                size={64}
                strokeWidth={2.1}
                className="size-[.68em] rounded-[.19em] bg-[#6a49cd] p-[.08em] text-white"
              />
              done
            </span>
          </h1>
          <p className="mx-auto mt-7 max-w-[34rem] px-2 text-base leading-relaxed text-[#595866] sm:text-[19px]">
            A live Kanban board for your team. Plan the work, follow each card and share progress
            with the people who need it.
          </p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <Link
              to="/login"
              className={buttonStyle(
                'primary',
                'h-12 gap-3 rounded-full bg-[#292733] px-6 text-[15px] shadow-float hover:bg-black',
              )}
            >
              Get started <ArrowRight size={18} />
            </Link>
            <a
              href="#demo"
              className={buttonStyle(
                'secondary',
                'h-12 gap-2 rounded-full px-5 text-[15px] hover:border-ink/30',
              )}
            >
              <Play size={16} /> Try the board
            </a>
          </div>
        </section>
        <DemoBoard />
        <section
          aria-label="Sharing options"
          id="sharing"
          className="mx-auto grid max-w-6xl gap-9 px-7 py-16 sm:grid-cols-3 sm:px-12 sm:py-24"
        >
          {sharing.map(({ title, Icon, text }) => (
            <div key={title} className="max-w-sm">
              <Icon className="mb-4 text-accent" size={25} />
              <h2 className="mb-2 font-display text-[21px] font-bold tracking-tight">{title}</h2>
              <p className="text-[15px] leading-relaxed text-[#595866]">{text}</p>
            </div>
          ))}
        </section>
      </main>
      <footer className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-5 border-t border-line px-5 py-8 sm:px-9">
        <Wordmark />
        <Link
          to="/login"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline"
        >
          Start your board <ArrowRight />
        </Link>
      </footer>
    </div>
  )
}

// A self-contained board. No account, storage, workspace queries or sample writes.
function DemoBoard() {
  const [stages, setStages] = useState<number[]>(() => tasks.map((task) => task.stage))
  const [selected, select] = useState<number>()
  const [over, setOver] = useState<number>()
  const [notice, setNotice] = useState('')
  const dragging = useRef<number | undefined>(undefined)
  const task = selected === undefined ? undefined : tasks[selected]
  const changed = tasks.some((task, i) => stages[i] !== task.stage)
  function move(index: number, stage: number) {
    setStages((previous) => previous.map((value, i) => (i === index ? stage : value)))
    setNotice(`${tasks[index]?.title} moved to ${columns[stage]?.title}`)
    select(undefined)
    const target = document.getElementById('demo-column-' + stage)
    if (
      target &&
      target.parentElement &&
      target.parentElement.scrollWidth > target.parentElement.clientWidth
    )
      target.parentElement.scrollLeft = target.offsetLeft - target.parentElement.offsetLeft - 16
  }
  return (
    <section
      id="demo"
      tabIndex={-1}
      aria-label="Try the sample board"
      style={boardSurface('dots', 'lilac')}
      className="mx-auto w-[calc(100%-1.5rem)] max-w-[1080px] scroll-mt-6 overflow-hidden rounded-[26px] border border-[#30205d1a] font-account shadow-[0_16px_54px_-20px_#38256d33] sm:w-[calc(100%-5rem)] sm:rounded-[32px]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5 pb-4 sm:px-8 sm:pt-7 sm:pb-6">
        <div className="flex items-center gap-3">
          <img
            alt=""
            width="48"
            height="38"
            src="/covers/orbit.svg"
            className="h-10 w-12 rounded-xl object-cover shadow-card"
          />
          <div>
            <h2 className="text-lg leading-tight font-[670] tracking-tight">Field Notes</h2>
            <p className="text-xs font-medium text-[#625c71]">Sample board · Issue 08</p>
          </div>
        </div>
        {changed ? (
          <Button
            variant="secondary"
            className="rounded-full"
            onClick={() => {
              setStages(tasks.map((t) => t.stage))
              setNotice('Sample board reset')
            }}
          >
            Reset board
          </Button>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/80 px-3 py-2 text-[13px] font-medium text-[#53466f]">
            <Grip size={15} />
            <span className="hidden sm:inline">Drag a card or click to move it</span>
            <span className="sm:hidden">Tap a card</span>
          </span>
        )}
      </div>
      <p className="sr-only" role="status">
        {notice}
      </p>
      <div className="relative flex snap-x snap-mandatory items-start gap-4 overflow-x-auto scroll-px-4 px-4 pb-6 sm:gap-5 sm:px-7 sm:pb-8">
        {columns.map((column, stage) => {
          const count = stages.filter((value) => value === stage).length
          return (
            <section
              key={column.title}
              id={'demo-column-' + stage}
              aria-label={column.title}
              style={listStyle(column)}
              className={`min-h-64 w-[min(76vw,20rem)] shrink-0 snap-start space-y-3 rounded-2xl md:w-0 md:flex-1 ${over === stage ? 'bg-white/60 ring-4 ring-accent/20' : ''}`}
              onDragOver={(e) => {
                if (dragging.current !== undefined) {
                  e.preventDefault()
                  setOver(stage)
                }
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(undefined)
              }}
              onDrop={(e) => {
                e.preventDefault()
                if (dragging.current !== undefined) move(dragging.current, stage)
                setOver(undefined)
              }}
            >
              <h3 className="list-heading flex items-center gap-2 rounded-[14px] px-3 py-2.5 font-semibold shadow-card ring-1 ring-ink/5">
                <ListMark color={column.color} stage={{ index: stage, count: columns.length }} />
                {column.title}
                <span className="ml-auto rounded-full bg-white/90 px-2 text-xs/5 text-muted">
                  {count}
                </span>
              </h3>
              {tasks.map(
                (entry, i) =>
                  stages[i] === stage && (
                    <button
                      key={entry.title}
                      type="button"
                      draggable
                      onDragStart={(e) => {
                        dragging.current = i
                        e.dataTransfer.setData('text/plain', entry.title)
                        e.dataTransfer.effectAllowed = 'move'
                      }}
                      onDragEnd={() => {
                        dragging.current = undefined
                        setOver(undefined)
                      }}
                      onClick={() => select(i)}
                      className="card-surface block w-full cursor-grab overflow-hidden text-left shadow-card hover:shadow-float active:cursor-grabbing motion-safe:transition motion-safe:hover:-translate-y-0.5"
                    >
                      {entry.cover && (
                        <img
                          alt=""
                          draggable="false"
                          src={`/covers/${entry.cover}.svg`}
                          className="mx-1.5 mt-1.5 aspect-[2.65] w-[calc(100%-0.75rem)] rounded-[10px] object-cover"
                        />
                      )}
                      <span className="block space-y-3 px-4 py-3.5">
                        <span className="flex items-center gap-2.5">
                          <span
                            className={`grid size-4 shrink-0 place-items-center rounded-full border ${stage === 2 ? 'border-success bg-success text-white' : 'border-stone-400'}`}
                          >
                            {stage === 2 && <Check size={13} strokeWidth={2} />}
                          </span>
                          <span
                            className={`text-[16px] leading-tight font-[590] tracking-[-0.02em] ${stage === 2 ? 'text-muted line-through' : ''}`}
                          >
                            {entry.title}
                          </span>
                        </span>
                        <span className="flex items-center gap-2 pl-[26px] md:pl-0 lg:pl-[26px]">
                          <Tag label={{ name: entry.label, color: entry.color }} />
                          <span className="ml-auto text-xs font-medium text-muted">
                            {entry.owner}
                          </span>
                          <span
                            aria-hidden="true"
                            className="grid size-6 shrink-0 place-items-center rounded-full bg-violet-100 text-xs font-semibold text-violet-900"
                          >
                            {entry.owner[0]}
                          </span>
                        </span>
                      </span>
                    </button>
                  ),
              )}
              {!count && (
                <p className="rounded-xl border border-dashed border-ink/25 bg-white/50 p-6 text-center text-muted">
                  No cards here
                </p>
              )}
            </section>
          )
        })}
      </div>
      {task && selected !== undefined && (
        <Modal title="Sample card" onDismiss={() => select(undefined)}>
          <div className="space-y-4">
            {task.cover && (
              <img src={`/covers/${task.cover}.svg`} className="w-full rounded-xl" alt="" />
            )}
            <h3 className="text-xl font-semibold">{task.title}</h3>
            <p className="text-[15px] leading-relaxed text-muted">{task.note}</p>
            <p className="text-sm font-medium">Assigned to {task.owner}</p>
            <fieldset className="flex flex-wrap gap-2 border-t border-line pt-3">
              <legend className="pr-3 font-semibold">Move to</legend>
              {columns.map((column, index) => (
                <Button
                  key={column.title}
                  variant={index === stages[selected] ? 'primary' : 'secondary'}
                  disabled={index === stages[selected]}
                  onClick={() => move(selected, index)}
                >
                  {column.title}
                </Button>
              ))}
            </fieldset>
          </div>
        </Modal>
      )}
    </section>
  )
}
