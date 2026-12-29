import { useId } from 'react'

export const handlePattern = /^[a-z0-9]+(-[a-z0-9]+)*$/

export function OrganizationFields({
  name,
  slug,
  disabled,
  onName,
  onSlug,
  handleError,
}: {
  name: string
  slug: string
  disabled: boolean
  onName: (name: string) => void
  handleError?: string
  onSlug: (slug: string) => void
}) {
  const hintId = useId()
  return (
    <>
      <label>
        Organization name
        <input
          disabled={disabled}
          required
          autoComplete="organization"
          className="px-3"
          maxLength={80}
          placeholder="Northstar Studio"
          value={name}
          onChange={(e) => onName(e.target.value)}
        />
      </label>
      <label>
        Organization handle
        <div className="relative">
          <span
            aria-hidden="true"
            className="absolute top-1/2 -translate-y-1/2 left-3 text-base font-normal text-muted"
          >
            @
          </span>
          <input
            disabled={disabled}
            required
            aria-label="Organization handle"
            pattern={handlePattern.source}
            aria-invalid={handleError ? true : undefined}
            aria-describedby={handleError ? hintId : undefined}
            title="Use lowercase letters, numbers and single hyphens between words."
            autoCapitalize="none"
            spellCheck={false}
            className="pl-9 aria-invalid:border-danger"
            maxLength={48}
            placeholder="northstar-studio"
            value={slug}
            onChange={(e) => onSlug(e.target.value.toLowerCase())}
          />
        </div>
        {handleError && (
          <span id={hintId} className="text-xs font-normal text-danger">
            {handleError}
          </span>
        )}
      </label>
    </>
  )
}
