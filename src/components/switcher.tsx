import { matchesKeyboardEvent } from '@tanstack/react-hotkeys'
import { useHydrated } from '@tanstack/react-router'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react'
import { ChevronDown } from './icons'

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
  // The loading row can disappear or grow into a list while the pill opens.
  // Keep tracking the content instead of animating to a stale 'auto' measurement.
  const [height, setHeight] = useState(0)
  const measure = useCallback((content: HTMLDivElement) => {
    const update = () => setHeight(content.getBoundingClientRect().height)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(content)
    return () => observer.disconnect()
  }, [])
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
      data-expanded={open}
      data-board={board}
      className="switcher relative z-30 col-start-2 min-w-0 justify-self-center"
    >
      <Heading>
        <button
          type="button"
          ref={trigger}
          disabled={!hydrated}
          className="relative z-10 flex h-9 max-w-[calc(100vw-9rem)] items-center gap-2 rounded-full px-3 text-[13px] font-semibold text-white pointer-coarse:h-10 sm:max-w-[43vw] sm:gap-2.5 sm:px-4"
          onClick={() => onChange(!open)}
          aria-label={label}
          aria-expanded={open}
          aria-controls={open ? id : undefined}
        >
          {title}
          <ChevronDown
            className="text-white/80 motion-safe:transition-transform motion-safe:duration-200"
            style={{ transform: open ? 'rotate(180deg)' : undefined }}
          />
        </button>
      </Heading>
      <div className="switcher-shell" inert={!open}>
        <AnimatePresence>
          {open && (
            <motion.div
              className="overflow-clip"
              initial={{ height: 0, opacity: 0, y: -8 }}
              animate={{ height, opacity: 1, y: 0 }}
              exit={{ height: 0, opacity: 0, y: -8 }}
              transition={{ duration: reduced ? 0 : 0.34, ease: [0.22, 0.82, 0.22, 1] }}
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
