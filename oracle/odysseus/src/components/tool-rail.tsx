import { Link } from '@tanstack/react-router'
import { motion, useReducedMotion } from 'motion/react'
import { Fragment, type ReactNode, useEffect, useId, useRef } from 'react'
import { twMerge } from 'tailwind-merge'
import { Close, Home, ListTodo, MenuIcon, SettingsIcon, UserIcon, Users } from './icons'
import { NotificationButton } from './notifications'
import { collapseSpring, navigationSpring } from './navigation-motion'

export const railItem =
  'rail-action relative flex w-full shrink-0 items-center rounded-full text-stone-300 hover:bg-white/10 hover:text-white focus-visible:bg-white/15 data-[active=true]:bg-white/15 data-[active=true]:text-white'

export function RailTip({ label }: { label: string }) {
  return (
    <span aria-hidden="true" className="rail-label">
      {label}
    </span>
  )
}

const destinations = [
  { to: '/', label: 'Home', Icon: Home },
  { to: '/work', label: 'My work', Icon: ListTodo },
  { to: '/settings/organizations', label: 'Organizations', Icon: Users },
  { to: '/settings/profile', label: 'My profile', Icon: UserIcon },
  { to: '/settings', label: 'Workspace settings', Icon: SettingsIcon },
] as const

export function ToolRail({
  mobileOpen,
  setMobileOpen,
  children,
  path,
  scope = 'Board',
  onHome,
}: {
  mobileOpen: boolean
  setMobileOpen: (open: boolean) => void
  children: ReactNode
  path: string
  scope?: string
  onHome?: () => void
}) {
  const id = useId()
  const reduced = useReducedMotion()
  const wasOpen = useRef(mobileOpen)
  const closing = wasOpen.current && !mobileOpen
  useEffect(() => {
    wasOpen.current = mobileOpen
  }, [mobileOpen])
  const toggle = useRef<HTMLButtonElement>(null)
  const rail = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!mobileOpen) return
    const desktop = matchMedia('(min-width: 48rem)')
    const close = () => setMobileOpen(false)
    function onEscape(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.key !== 'Escape' ||
        document.querySelector('[data-inbox]')
      )
        return
      event.preventDefault()
      close()
      toggle.current?.focus({ preventScroll: true })
    }
    function outside(event: FocusEvent) {
      if (
        event.target instanceof Node &&
        event.target !== toggle.current &&
        !(event.target instanceof Element && event.target.closest('[data-inbox]')) &&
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
        className="relative grid size-10 place-items-center rounded-full bg-charcoal text-white shadow-float md:hidden"
        onClick={() => setMobileOpen(!mobileOpen)}
      >
        {mobileOpen ? <Close /> : <MenuIcon />}
        {!mobileOpen && (
          <span
            aria-hidden="true"
            className="mobile-inbox-dot absolute top-0 right-0 hidden size-2.5 rounded-full bg-accent ring-2 ring-white"
          />
        )}
      </button>
      {mobileOpen && (
        <button
          type="button"
          tabIndex={-1}
          onMouseDown={(event) => event.preventDefault()}
          className="fixed inset-0 z-40 bg-ink/10 md:hidden"
          aria-label="Close tools"
          onClick={() => setMobileOpen(false)}
        />
      )}
      <nav
        ref={rail}
        data-open={mobileOpen}
        id={id}
        aria-label={`${scope} actions`}
        className={twMerge(
          'workspace-rail fixed inset-y-0 left-3.5 z-20 my-auto flex h-fit flex-col rounded-full text-white max-[480px]:left-3',
          mobileOpen && 'z-50',
        )}
      >
        <motion.div
          layout
          aria-hidden="true"
          className="rail-surface pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 bg-charcoal shadow-float"
          style={{ borderRadius: 26 }}
          transition={{
            layout: reduced ? { duration: 0 } : closing ? collapseSpring : navigationSpring,
          }}
        />
        <motion.div
          layout="position"
          layoutDependency={path}
          transition={{ layout: reduced ? { duration: 0 } : navigationSpring }}
          className="rail-contents relative flex w-full shrink-0 flex-col items-center gap-0.5 px-1.5 pt-2 pb-1.5"
        >
          <Link
            to="/"
            aria-label={path === '/' || scope === 'Board' ? 'Workspace home' : 'Back to boards'}
            className={railItem}
            onClick={() => setMobileOpen(false)}
          >
            <img alt="" src="/mark.svg" width="24" height="24" />
            <RailTip label="Open Board" />
          </Link>
          <div className="my-1 h-px w-7 shrink-0 bg-white/15" />
          {destinations.map(({ to, label, Icon }) => {
            const active =
              path === to ||
              (to === '/settings/organizations' && path.startsWith('/settings/organization'))
            return (
              <Fragment key={to}>
                <Link
                  to={to}
                  aria-label={label}
                  activeOptions={{ exact: true }}
                  aria-current={active ? 'page' : undefined}
                  className={twMerge(railItem, active && 'text-white')}
                  onClick={() => {
                    setMobileOpen(false)
                    if (to === '/') onHome?.()
                  }}
                >
                  {active && (
                    <motion.span
                      aria-hidden="true"
                      layoutId="workspace-current"
                      transition={reduced ? { duration: 0 } : navigationSpring}
                      className="pointer-events-none absolute inset-0 rounded-full bg-white/15"
                    />
                  )}
                  <Icon size={18} />
                  <RailTip label={label} />
                </Link>
                {to === '/work' && (
                  <NotificationButton
                    className={railItem}
                    onNavigate={() => setMobileOpen(false)}
                  />
                )}
              </Fragment>
            )
          })}
          {(path === '/' || scope === 'Board') && (
            <div className="my-1 h-px w-7 shrink-0 bg-white/15" />
          )}
          <div className="rail-context flex w-full shrink-0 flex-col items-center gap-0.5 empty:hidden">
            {children}
          </div>
        </motion.div>
      </nav>
    </>
  )
}
