import { matchesKeyboardEvent } from '@tanstack/react-hotkeys'
import { useHydrated } from '@tanstack/react-router'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { twMerge } from 'tailwind-merge'
import { ChevronDown } from './icons'
import { collapseSpring, navigationSpring } from './navigation-motion'

// The trigger alone participates in the header grid. The same charcoal surface
// grows around the picker without moving the trigger or its neighbours.
export function Switcher({
  open,
  onChange,
  board = false,
  label,
  title,
  children,
}: {
  open: boolean
  onChange: (value: boolean) => void
  board?: boolean
  label: string
  title: ReactNode
  children: ReactNode
}) {
  const hydrated = useHydrated()
  const trigger = useRef<HTMLButtonElement>(null)
  const anchor = useRef<HTMLDivElement>(null)
  const id = useId()
  const reduced = useReducedMotion()
  // Only the background changes shape. The menu always lays out at its
  // final width, independently of the spring and the outgoing rows.
  const [height, setHeight] = useState(0)
  // Fit the surface to the rows' natural width instead of the fixed picker
  // width, so a short menu does not leave a wide empty margin.
  const [width, setWidth] = useState(0)
  const measure = useCallback((content: HTMLDivElement) => {
    const update = () => setHeight(content.offsetHeight)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(content)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    if (!open) return
    const nav = anchor.current?.querySelector<HTMLElement>('.switcher-body')
    if (!nav) return
    const previous = nav.style.width
    nav.style.width = 'max-content'
    const natural = nav.offsetWidth + 10
    nav.style.width = previous
    setWidth(Math.min(natural, (board ? 35 : 22) * 16, window.innerWidth - 24))
  }, [open, board])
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
  }, [open, board, onChange])

  return (
    <div
      ref={anchor}
      data-expanded={open && height > 0}
      data-board={board}
      style={width > 0 ? ({ '--picker-width': `${width}px` } as CSSProperties) : undefined}
      className="switcher relative z-30 col-start-2 min-w-0 justify-self-center"
    >
      <motion.div
        aria-hidden="true"
        layout
        layoutId="workspace-switcher"
        className="switcher-shell pointer-events-none"
        style={{
          height: `calc(var(--pill-height) + var(--pill-lift) + ${open ? height : 0}px)`,
          // Motion can compensate for layout scaling when the shadow is inline.
          boxShadow: '0px 6px 18px rgba(21, 21, 26, 0.14)',
        }}
        // Spring the corners with the surface: a dropped-in radius rounds the
        // still-small pill past the avatar before the width catches up.
        animate={{ borderRadius: open ? 30 : 20 }}
        transition={{ layout: spring, borderRadius: spring }}
      />
      <Heading>
        <button
          type="button"
          ref={trigger}
          disabled={!hydrated}
          className={twMerge(
            // The trigger keeps its natural width in both states: the shell
            // grows around it, so the pill's content must not jump or the
            // avatar would leave the surface mid-animation.
            'relative z-10 flex h-9 max-w-[calc(100vw-9rem)] items-center gap-1.5 rounded-full text-[13px] font-semibold text-white pointer-coarse:h-10 sm:max-w-[43vw] sm:gap-2',
            // The board pill opens on text, so it needs a real inset; the
            // organization pill opens on an avatar that hugs the curve.
            board ? 'px-3 sm:px-3.5' : 'px-2 sm:px-2.5',
          )}
          onClick={() => onChange(!open)}
          aria-label={label}
          aria-expanded={open}
          aria-controls={open ? id : undefined}
        >
          {title}
          <ChevronDown
            className="ml-1 text-white/80 motion-safe:transition-transform motion-safe:duration-150 sm:ml-1.5"
            style={{ transform: open ? 'rotate(180deg)' : undefined }}
          />
        </button>
      </Heading>
      <div
        inert={!open}
        className="absolute top-full left-1/2 w-[max(100%,var(--picker-width))] -translate-x-1/2"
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
                      // Let the shell mostly finish growing before the rows
                      // fade in, so nothing appears over the small pill.
                      delay: 0.12,
                      duration: 0.2,
                      ease: [0.34, 0, 0.28, 1],
                    }
              }
            >
              <div ref={measure} className="flow-root">
                <nav
                  id={id}
                  aria-label={board ? 'Boards by organization' : 'Organizations'}
                  className="switcher-body flex max-h-[calc(100dvh-5rem)] flex-col overflow-y-auto overscroll-contain"
                >
                  {children}
                </nav>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}
