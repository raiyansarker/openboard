import { matchesKeyboardEvent } from '@tanstack/react-hotkeys'
import { useHydrated } from '@tanstack/react-router'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react'
import { twMerge } from 'tailwind-merge'
import { ChevronDown } from './icons'
import { collapseSpring, navigationSpring } from './navigation-motion'

// The trigger alone participates in the header grid. The same surface
// grows around the picker without moving the trigger or its neighbours.
export function Switcher({
  open,
  onChange,
  variant = 'organization',
  label,
  title,
  leading,
  disabled = false,
  children,
}: {
  open: boolean
  onChange: (value: boolean) => void
  variant?: 'organization' | 'home' | 'board' | 'account' | 'share'
  label: string
  title: ReactNode
  leading?: ReactNode
  disabled?: boolean
  children: ReactNode
}) {
  const board = variant === 'board'
  const account = variant === 'account'
  const share = variant === 'share'
  const right = account || share
  const Panel = right ? 'div' : 'nav'
  const hydrated = useHydrated()
  const trigger = useRef<HTMLButtonElement>(null)
  const anchor = useRef<HTMLDivElement>(null)
  const id = useId()
  const reduced = useReducedMotion()
  // Only the background changes shape. The menu always lays out at its
  // final width, independently of the spring and the outgoing rows.
  const [height, setHeight] = useState(0)
  const measure = useCallback((content: HTMLDivElement) => {
    const update = () => setHeight(content.offsetHeight)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(content)
    return () => observer.disconnect()
  }, [])
  const spring = reduced ? { duration: 0 } : open ? navigationSpring : collapseSpring
  const Heading = board ? 'h1' : 'div'
  useEffect(() => {
    if (!open) return
    function dismissOutside(event: Event) {
      const target = event.target
      if (
        !(target instanceof Element) ||
        anchor.current?.contains(target) ||
        (board && target.closest('[data-board-toggle]'))
      )
        return
      onChange(false)
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.defaultPrevented || !matchesKeyboardEvent(event, 'Escape')) return
      // Escape dismisses the guest role selector before the sharing dialog.
      if (share && anchor.current?.querySelector('[aria-haspopup="listbox"][aria-expanded="true"]'))
        return
      event.preventDefault()
      onChange(false)
      trigger.current?.focus({ preventScroll: true })
    }
    document.addEventListener('pointerdown', dismissOutside)
    document.addEventListener('focusin', dismissOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', dismissOutside)
      document.removeEventListener('focusin', dismissOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [open, board, share, onChange])

  return (
    <div
      ref={anchor}
      data-expanded={open && height > 0}
      data-board={board}
      data-variant={variant}
      className="switcher relative z-30 col-start-2 min-w-0 justify-self-center"
    >
      <motion.div
        aria-hidden="true"
        layout
        layoutId={right ? undefined : 'workspace-switcher'}
        className="switcher-shell"
        style={{
          height: `calc(var(--pill-height) + var(--pill-lift) + ${open ? height : 0}px)`,
          // Motion can compensate for layout scaling when the shadow is inline.
          boxShadow: '0px 6px 18px rgba(21, 21, 26, 0.14)',
        }}
        // Spring the corners with the surface: a dropped-in radius rounds the
        // still-small pill past the avatar before the width catches up.
        animate={{ borderRadius: open ? (account ? 26 : 30) : 20 }}
        transition={{ layout: spring, borderRadius: spring }}
      />
      {open && leading && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={reduced ? { duration: 0 } : { delay: 0.12, duration: 0.14 }}
          className="absolute top-0 right-full flex h-full w-[calc(var(--picker-width)-100%)] items-center gap-2 pl-4 text-[13px] font-semibold text-white min-[370px]:pl-5"
        >
          {leading}
        </motion.div>
      )}
      <Heading>
        <button
          type="button"
          ref={trigger}
          disabled={!hydrated || disabled}
          className={twMerge(
            // The trigger keeps its natural width in both states: the shell
            // grows around it, so the pill's content must not jump or the
            // avatar would leave the surface mid-animation.
            'relative z-10 flex h-9 items-center gap-1.5 rounded-full text-[13px] font-semibold text-white disabled:opacity-100 pointer-coarse:h-10 sm:gap-2',
            // Leave room on both sides for Chat and Share on phones. On
            // Home, long organization names stay inside the open menu.
            share
              ? 'shrink-0 px-3.5 sm:gap-1.5'
              : account
                ? 'px-1.5 pointer-coarse:px-2 sm:gap-2.5 sm:pr-3 sm:pointer-coarse:pr-3 md:min-w-[11.5rem] md:gap-3'
                : board
                  ? 'board-title max-w-[calc(100vw-14rem)] gap-1 px-2.5 sm:max-w-[43vw] sm:gap-2.5 sm:px-4'
                  : 'max-w-[min(100vw-13rem,var(--picker-width)-1.5rem)] px-2 sm:px-2.5',
            !board &&
              !right &&
              'aria-expanded:focus-visible:bg-white/10 aria-expanded:focus-visible:outline-hidden',
            right && 'aria-expanded:focus-visible:-outline-offset-4',
            variant === 'home' && 'sm:gap-2.5 sm:pr-4',
          )}
          onClick={() => onChange(!open)}
          aria-label={label}
          aria-haspopup={right ? 'dialog' : undefined}
          aria-expanded={open}
          aria-controls={open ? id : undefined}
        >
          {title}
          {!share && (
            <ChevronDown
              className={twMerge(
                'motion-safe:transition-transform motion-safe:duration-150',
                'text-white/80',
                account ? 'ml-auto hidden sm:block' : 'ml-1 sm:ml-1.5',
              )}
              style={{ transform: open ? 'rotate(180deg)' : undefined }}
            />
          )}
        </button>
      </Heading>
      <div
        inert={!open}
        className={twMerge(
          'switcher-picker absolute top-full',
          right ? 'right-0' : 'left-1/2 -translate-x-1/2',
        )}
      >
        <AnimatePresence>
          {open && (
            <motion.div
              key="menu"
              initial={{ opacity: 0, y: -4, clipPath: 'inset(0% 15% 100% round 20px)' }}
              animate={{ opacity: 1, y: 0, clipPath: 'inset(0% 0% 0% round 0px)' }}
              exit={{
                opacity: 0,
                y: -2,
                clipPath: 'inset(0% 15% 100% round 20px)',
                transition: { duration: reduced ? 0 : 0.08, ease: 'easeOut' },
              }}
              transition={
                reduced
                  ? { duration: 0 }
                  : {
                      // The narrower organization menu can reveal its rows sooner.
                      delay: board ? 0.12 : 0.055,
                      duration: board ? 0.2 : 0.17,
                      ease: [0.34, 0, 0.28, 1],
                    }
              }
            >
              <div ref={measure} className="flow-root px-1 pb-2">
                <Panel
                  id={id}
                  role={right ? 'dialog' : undefined}
                  aria-label={
                    share
                      ? label
                      : account
                        ? 'Account options'
                        : board
                          ? 'Boards by organization'
                          : 'Organizations'
                  }
                  className={twMerge(
                    'switcher-body flex max-h-[calc(100dvh-5rem)] flex-col overflow-y-auto overscroll-contain',
                    account && 'px-1 pt-2',
                    share && 'px-3 pt-4 text-[13px] min-[370px]:px-4',
                  )}
                >
                  {children}
                </Panel>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}
