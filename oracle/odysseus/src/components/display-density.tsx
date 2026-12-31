import { createContext, type ReactNode, useContext, useEffect, useState } from 'react'

const choices = { comfortable: 'Comfortable', compact: 'Compact' }
type Density = keyof typeof choices
const DensityContext = createContext<{
  density: Density
  temporary: boolean
  choose: (value: Density) => void
} | null>(null)

export function DisplayDensity({
  enabled,
  accountId,
  children,
}: {
  enabled: boolean
  accountId: string
  children: ReactNode
}) {
  const key = `openboard:density:${accountId}`
  const [density, setDensity] = useState<Density>(() => {
    try {
      return localStorage.getItem(key) === 'compact' ? 'compact' : 'comfortable'
    } catch {
      return 'comfortable'
    }
  })
  const [temporary, setTemporary] = useState(false)
  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === key || event.key === null) {
        setDensity(event.newValue === 'compact' ? 'compact' : 'comfortable')
        setTemporary(false)
      }
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [key])
  function choose(value: Density) {
    setDensity(value)
    try {
      localStorage.setItem(key, value)
      setTemporary(false)
    } catch {
      setTemporary(true)
    }
  }
  return (
    <DensityContext value={{ density, choose, temporary }}>
      <div className="contents" data-density={enabled ? density : 'comfortable'}>
        {children}
      </div>
    </DensityContext>
  )
}

export function DensityPreference() {
  const settings = useContext(DensityContext)
  if (!settings) return null
  const { density, choose, temporary } = settings
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 flex-1 basis-56">
        <h2 className="section-title">Display density</h2>
        <p className="mt-1 text-[13px] text-muted">
          {temporary
            ? 'Only available until this tab reloads.'
            : 'Applies to cards inside boards and My Work in this browser.'}
        </p>
      </div>
      <fieldset className="min-w-0 flex-auto sm:flex-initial">
        <legend className="sr-only">Display density</legend>
        <div className="relative isolate grid grid-cols-2 rounded-xl bg-ink/[0.06] p-1 ring-1 ring-inset ring-ink/5">
          <span
            aria-hidden="true"
            className={`absolute inset-y-1 left-1 -z-10 w-[calc(50%-0.25rem)] rounded-lg bg-white shadow-card ring-1 ring-ink/5 motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out ${density === 'compact' ? 'translate-x-full' : ''}`}
          />
          {(['comfortable', 'compact'] as const).map((value) => (
            <label
              key={value}
              className="min-h-9 cursor-pointer flex-row items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-medium text-muted hover:text-ink has-checked:font-semibold has-checked:text-ink has-focus-visible:outline-2 has-focus-visible:outline-accent sm:px-3 sm:text-[13px] pointer-coarse:min-h-10"
            >
              <input
                type="radio"
                className="sr-only min-h-0 p-0"
                name="density"
                checked={density === value}
                onChange={() => choose(value)}
              />
              <svg
                aria-hidden="true"
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              >
                <path
                  d={
                    value === 'compact'
                      ? 'M2 3.5h12 M2 6.5h12 M2 9.5h12 M2 12.5h12'
                      : 'M2 3h12 M2 8h12 M2 13h12'
                  }
                />
              </svg>
              {choices[value]}
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  )
}
