import { type FormEvent, useState } from 'react'
import { Check } from './icons'
import { useOperation } from './primitives'
import { useSettingsDraft } from './settings-draft'
import { Button } from './ui'

// The sticky row or an inline validation message can appear after focus has moved.
function keepFieldVisible(bar: HTMLDivElement | null) {
  const form = bar?.closest('form')
  if (!bar || !form) return
  function reveal() {
    const field = form?.querySelector('label:focus-within')
    if (!bar || !field) return
    const overlap = field.getBoundingClientRect().bottom + 12 - bar.getBoundingClientRect().top
    if (overlap > 0) window.scrollBy(0, Math.ceil(overlap))
  }
  const observer = new ResizeObserver(reveal)
  observer.observe(form)
  form.addEventListener('focusin', reveal)
  return () => {
    observer.disconnect()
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
          className="sticky bottom-0 z-10 space-y-2 border-t border-line bg-ground/95 py-3 backdrop-blur-sm"
        >
          {error}
          <div className="flex items-center justify-between gap-3">
            <span className="hidden items-center gap-2 text-[13px] text-muted sm:flex">
              <span className="size-1.5 rounded-full bg-accent" /> Unsaved changes
            </span>
            <div className="flex w-full items-center justify-between gap-3 sm:w-auto sm:gap-5">
              <Button
                variant="text"
                className="min-h-10 text-muted"
                disabled={busy || preparing}
                onClick={() => update(baseline)}
              >
                Discard changes
              </Button>
              <Button type="submit" disabled={busy || preparing || invalid || !normalized.name}>
                {busy ? 'Saving…' : 'Save changes'}
              </Button>
            </div>
          </div>
        </div>
      )
    },
  }
}
