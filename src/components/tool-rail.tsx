import { Link } from '@tanstack/react-router'
import { type ReactNode, useEffect, useId, useRef } from 'react'
import { twMerge } from 'tailwind-merge'
import { Close, Home, ListTodo, MenuIcon } from './icons'

export const railItem =
  'group relative grid size-10 place-items-center rounded-xl text-stone-300 md:size-9 hover:bg-white/15 hover:text-white focus-visible:bg-white/15 data-[active=true]:bg-white/15 data-[active=true]:text-white'

export function RailTip({ label }: { label: string }) {
  return (
    <span className="pointer-events-none absolute left-14 w-max rounded-lg bg-ink px-2.5 py-1.5 text-[13px] font-medium text-white opacity-0 transition-opacity group-hover:opacity-100 group-hover:delay-300 group-focus-visible:opacity-100 [@media(max-height:520px)]:hidden">
      {label}
    </span>
  )
}

export function ToolRail({
  mobileOpen,
  setMobileOpen,
  children,
  scope = 'Board',
  onHome,
}: {
  mobileOpen: boolean
  setMobileOpen: (open: boolean) => void
  children: ReactNode
  scope?: string
  onHome?: () => void
}) {
  const id = useId()
  const toggle = useRef<HTMLButtonElement>(null)
  const rail = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!mobileOpen) return
    const desktop = matchMedia('(min-width: 48rem)')
    const close = () => setMobileOpen(false)
    function onEscape(event: KeyboardEvent) {
      if (event.defaultPrevented || event.key !== 'Escape') return
      event.preventDefault()
      close()
      toggle.current?.focus({ preventScroll: true })
    }
    function outside(event: FocusEvent) {
      if (
        event.target instanceof Node &&
        event.target !== toggle.current &&
        !rail.current?.contains(event.target)
      )
        close()
    }
    desktop.addEventListener('change', close)
    document.addEventListener('keydown', onEscape)
    document.addEventListener('focusin', outside)
    return () => {
      desktop.removeEventListener('change', close)
      document.removeEventListener('keydown', onEscape)
      document.removeEventListener('focusin', outside)
    }
  }, [mobileOpen, setMobileOpen])
  return (
    <>
      <button
        ref={toggle}
        type="button"
        aria-label={`${scope} tools`}
        aria-expanded={mobileOpen}
        aria-controls={id}
        className="grid size-10 place-items-center rounded-full bg-charcoal text-white shadow-float md:hidden"
        onClick={() => setMobileOpen(!mobileOpen)}
      >
        {mobileOpen ? <Close /> : <MenuIcon />}
      </button>
      {mobileOpen && (
        <button
          type="button"
          tabIndex={-1}
          onMouseDown={(event) => event.preventDefault()}
          className="fixed inset-0 z-10 bg-ink/10 md:hidden"
          aria-label="Close tools"
          onClick={() => setMobileOpen(false)}
        />
      )}
      <nav
        ref={rail}
        id={id}
        aria-label={`${scope} actions`}
        className={twMerge(
          'fixed top-1/2 left-3.5 z-20 hidden max-h-[94dvh] w-13 -translate-y-1/2 flex-col items-center gap-0.5 rounded-[19px] bg-charcoal py-2 md:w-12 text-white shadow-float md:flex max-[480px]:left-3 [@media(max-height:520px)]:overflow-y-auto [&>*]:shrink-0',
          mobileOpen && 'flex',
        )}
      >
        <Link
          to="/"
          aria-label="Workspace home"
          className="group relative my-1.5 flex shrink-0 items-center"
          onClick={() => setMobileOpen(false)}
        >
          <img alt="OpenBoard" src="/mark.svg" width="24" height="22" />
          <RailTip label="Workspace home" />
        </Link>
        <div className="my-1.5 h-px w-7 shrink-0 bg-white/15" />
        <Link
          to="/"
          aria-label="Home"
          className={railItem}
          activeProps={{ 'data-active': true }}
          activeOptions={{ exact: true }}
          onClick={() => {
            setMobileOpen(false)
            onHome?.()
          }}
        >
          <Home size={18} />
          <RailTip label="Home" />
        </Link>
        <Link
          to="/work"
          aria-label="My work"
          className={railItem}
          activeProps={{ 'data-active': true }}
          onClick={() => setMobileOpen(false)}
        >
          <ListTodo size={18} />
          <RailTip label="My work" />
        </Link>
        {children}
      </nav>
    </>
  )
}
