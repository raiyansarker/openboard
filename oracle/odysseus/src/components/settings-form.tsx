import { type FormEvent, useState } from 'react'
import { Check } from './icons'
import { useOperation } from './primitives'
import { useSettingsDraft } from './settings-draft'
import { Button } from './ui'

// Keep nearby fields above the floating actions when validation or the viewport changes.
function keepFieldVisible(bar: HTMLDivElement | null) {
  const form = bar?.closest('form')
  if (!bar || !form) return
  function reveal() {
    const field = form?.querySelector('label:focus-within')
    if (!bar || !field || !form) return
    const limit = bar.getBoundingClientRect().top - 12
    const bounds = field.getBoundingClientRect()
    const bottom = form.getBoundingClientRect().bottom
    const target = bottom - bounds.top < limit - 12 ? bottom : bounds.bottom
    if (target > limit) window.scrollBy(0, Math.ceil(target - limit))
  }
  const observer = new ResizeObserver(reveal)
  observer.observe(form)
  observer.observe(bar)
  window.addEventListener('resize', reveal)
  form.addEventListener('focusin', reveal)
  return () => {
    observer.disconnect()
    window.removeEventListener('resize', reveal)
    form.removeEventListener('focusin', reveal)
  }
}

// Commit the exact values we sent, even if the session refresh arrives later.
export function useSettingsForm<T extends { name: string }>(initial: T) {
  const [baseline, setBaseline] = useState(initial)
  const [values, setValues] = useState(initial)
  const [saved, setSaved] = useState(false)
  const [preparing, setPreparing] = useState(false)
  const { busy, error, clearError, run } = useOperation()
  const normalized = { ...values, name: values.name.trim() }
  const changed = (Object.keys(initial) as (keyof T)[]).some(
    (key) => normalized[key] !== baseline[key],
  )
  useSettingsDraft(changed || preparing)

  function update(patch: Partial<T>) {
    setValues((previous) => ({ ...previous, ...patch }))
    setSaved(false)
    clearError()
  }

  function submit(save: (data: T) => Promise<void>) {
    return (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      if (!changed || preparing || !normalized.name) return
      void run(async () => {
        await save(normalized)
        setBaseline(normalized)
        setValues(normalized)
        setSaved(true)
      })
    }
  }

  return {
    values,
    update,
    submit,
    setPreparing,
    busy,
    actions(message: string, invalid = false) {
      if (!changed)
        return saved ? (
          <p role="status" className="flex items-center gap-2 text-sm font-medium text-success">
            <Check /> {message}
          </p>
        ) : null
      return (
        <div
          ref={keepFieldVisible}
          className="fixed inset-x-0 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-30 mx-auto w-fit max-w-[calc(100%-1.5rem)] space-y-2 rounded-[28px] bg-charcoal/95 p-2 text-white shadow-panel ring-1 ring-inset ring-white/10 backdrop-blur-xl motion-safe:transition-opacity motion-safe:starting:opacity-0 [&_[role=alert]]:max-w-sm [&_[role=alert]]:px-4 [&_[role=alert]]:pt-2 [&_[role=alert]]:text-rose-200 [&_:focus-visible]:outline-violet-200"
        >
          {error}
          <div className="flex items-center justify-between gap-3">
            <span className="hidden items-center gap-2 border-r border-white/15 pr-5 pl-3 text-[13px] font-medium text-stone-100 sm:flex">
              <span className="size-1.5 rounded-full bg-violet-300" /> Unsaved changes
            </span>
            <div className="flex w-full items-center justify-between gap-2 sm:w-auto">
              <Button
                variant="text"
                className="min-h-10 rounded-full px-3 text-white enabled:hover:bg-white/10 enabled:hover:no-underline max-sm:text-xs"
                disabled={busy || preparing}
                onClick={() => update(baseline)}
              >
                Discard changes
              </Button>
              <Button
                type="submit"
                variant="secondary"
                className="min-w-28 px-4 text-charcoal max-sm:px-3"
                disabled={busy || preparing || invalid || !normalized.name}
              >
                {busy ? 'Saving…' : 'Save changes'}
              </Button>
            </div>
          </div>
        </div>
      )
    },
  }
}
