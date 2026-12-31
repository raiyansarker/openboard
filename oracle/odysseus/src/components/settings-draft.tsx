import { useBlocker } from '@tanstack/react-router'
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from 'react'
import { ConfirmDiscard } from './primitives'

type Draft = {
  setDirty: (value: boolean) => void
  canLeave: () => Promise<boolean>
  leaving: { current: boolean }
}

const SettingsDraft = createContext<Draft | null>(null)

export function useSettingsDraft(changed: boolean) {
  const setDirty = useContext(SettingsDraft)?.setDirty
  useEffect(() => {
    setDirty?.(changed)
    return () => setDirty?.(false)
  }, [changed, setDirty])
}

// Switching teams and signing out change the session before the browser
// navigates. Ask first, while keeping the form and the session intact.
export function useAccountNavigation() {
  const draft = useContext(SettingsDraft)
  return async (action: () => Promise<void>, to = '/') => {
    if (draft && !(await draft.canLeave())) return
    await action()
    if (draft) draft.leaving.current = true
    window.location.assign(to)
  }
}

export function SettingsGuard({ children }: { children: ReactNode }) {
  const [dirty, setDirty] = useState(false)
  const [decide, setDecide] = useState<(allow: boolean) => void>()
  const leaving = useRef(false)

  function canLeave() {
    if (!dirty) return Promise.resolve(true)
    return new Promise<boolean>((resolve) => {
      setDecide(() => (allow: boolean) => {
        setDecide(undefined)
        resolve(allow)
      })
    })
  }

  useBlocker({
    disabled: !dirty,
    shouldBlockFn: async () => !(await canLeave()),
    enableBeforeUnload: () => !leaving.current,
  })

  return (
    <SettingsDraft value={{ setDirty, canLeave, leaving }}>
      {children}
      {decide && <ConfirmDiscard decide={decide} />}
    </SettingsDraft>
  )
}
