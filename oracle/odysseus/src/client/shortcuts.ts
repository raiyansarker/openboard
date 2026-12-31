import { matchesKeyboardEvent, useSuspendCharacterKeys } from '@tanstack/react-hotkeys'
import { type KeyboardEvent as ReactKeyboardEvent, useEffect } from 'react'

const preference = 'openboard:single-keys'

export function useSingleKeys() {
  const [suspended, suspend] = useSuspendCharacterKeys()
  useEffect(() => {
    try {
      suspend(localStorage.getItem(preference) === 'off')
    } catch {
      // The setting still works for the lifetime of a private tab.
    }
  }, [suspend])

  function setSingleKeys(enabled: boolean) {
    suspend(!enabled)
    try {
      localStorage.setItem(preference, enabled ? 'on' : 'off')
    } catch {
      // Storage can be disabled.
    }
  }
  return { singleKeys: !suspended, setSingleKeys }
}

export function isSubmitKey(event: KeyboardEvent) {
  return matchesKeyboardEvent(event, 'Meta+Enter') || matchesKeyboardEvent(event, 'Control+Enter')
}

// Intercept the shortcut before a rich editor interprets it as a hard break.
// React also bubbles events from portaled pickers through their owner form.
export function submitOnShortcut(event: ReactKeyboardEvent<HTMLFormElement>) {
  if (
    event.defaultPrevented ||
    !event.currentTarget.contains(event.target as Node) ||
    !isSubmitKey(event.nativeEvent)
  )
    return
  event.preventDefault()
  event.stopPropagation()
  if (!event.repeat) event.currentTarget.requestSubmit()
}

// Search and board switching share one keyboard order. Enter in the search box
// opens only an actual result, never the create button after an empty list.
export function navigateResults(event: ReactKeyboardEvent<HTMLFieldSetElement>) {
  if (event.defaultPrevented) return
  const { nativeEvent, currentTarget, target } = event
  if (target instanceof HTMLInputElement && matchesKeyboardEvent(nativeEvent, 'Enter')) {
    event.preventDefault()
    if (!event.repeat) currentTarget.querySelector<HTMLElement>('[data-result]')?.click()
    return
  }
  const down = matchesKeyboardEvent(nativeEvent, 'ArrowDown')
  if (!down && !matchesKeyboardEvent(nativeEvent, 'ArrowUp')) return
  const options = Array.from(
    currentTarget.querySelectorAll<HTMLElement>('input, a, button:enabled'),
  )
  const index = options.indexOf(target as HTMLElement)
  if (index < 0) return
  event.preventDefault()
  options[(index + (down ? 1 : -1) + options.length) % options.length]?.focus()
}
