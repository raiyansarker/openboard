import { useQuery } from '@tanstack/react-query'
import { api, covers, labelColors, type CardDetails, type Cover, type Label } from '../api'
import type { Participant } from '../board-events'
import { Check, Close, Plus } from './icons'
import { listPalette } from './palette'
import './card-fields.css'

export function useRoster(boardId: string) {
  return useQuery({
    queryKey: ['board-people', boardId],
    queryFn: () => api<Participant[]>('boards/' + boardId + '/people'),
    staleTime: 30_000,
    gcTime: 0,
    enabled: !!boardId,
  })
}

export type Roster = ReturnType<typeof useRoster>

export function AssigneeSelect({
  value,
  onChange,
  roster,
  disabled,
}: {
  value: string | null
  onChange: (value: string | null) => void
  roster: Roster
  disabled?: boolean
}) {
  return (
    <label className="edit-field">
      Assigned to
      <select
        value={value ?? ''}
        disabled={disabled || !roster.data}
        onFocus={() => {
          if (roster.isStale) void roster.refetch()
        }}
        onChange={(event) => onChange(event.currentTarget.value || null)}
      >
        <option value="">{roster.isPending ? 'Loading people…' : 'Unassigned'}</option>
        {value && !roster.data?.some((person) => person.id === value) && (
          <option value={value} disabled>
            Unavailable member
          </option>
        )}
        {roster.data?.map((person) => (
          <option key={person.id} value={person.id}>
            {person.name}
          </option>
        ))}
      </select>
      {roster.error && (
        <span role="alert">
          Couldn’t load people.{' '}
          <button className="quiet" type="button" onClick={() => void roster.refetch()}>
            Retry
          </button>
        </span>
      )}
    </label>
  )
}

export function CoverPicker({
  value,
  onChange,
}: {
  value: Cover | null
  onChange: (value: Cover | null) => void
}) {
  return (
    <fieldset className="cover-field">
      <legend>Cover</legend>
      <div className="covers">
        {covers.map((name) => (
          <button
            type="button"
            key={name}
            aria-label={name + ' cover'}
            aria-pressed={value === name}
            title={name}
            onClick={() => onChange(name === value ? null : name)}
          >
            <img loading="lazy" src={'/covers/' + name + '.svg'} alt="" />
            {value === name && <Check />}
          </button>
        ))}
      </div>
      {value && (
        <button type="button" className="quiet clear-cover" onClick={() => onChange(null)}>
          Remove cover
        </button>
      )}
    </fieldset>
  )
}

export const noDetails: CardDetails = { dueDate: null, assigneeId: null, labels: [], cover: null }

export function labelError(labels: Label[]) {
  const names = labels.map((label) => label.name.trim().toLowerCase())
  if (names.some((name) => !name)) return 'Give each label a name.'
  if (new Set(names).size !== names.length) return 'Use a different name for each label.'
}

function Labels({ labels, onChange }: { labels: Label[]; onChange: (labels: Label[]) => void }) {
  function patch(index: number, update: Partial<Label>) {
    onChange(labels.map((value, i) => (i === index ? { ...value, ...update } : value)))
  }
  const error = labelError(labels)
  return (
    <fieldset className="label-field">
      <legend>Labels</legend>
      {labels.map((label, i) => (
        <div className="label-row" key={i}>
          <select
            aria-label={'Color of label ' + (i + 1)}
            title={label.color}
            value={label.color}
            style={{ backgroundColor: listPalette[label.color] }}
            onChange={(e) => patch(i, { color: e.currentTarget.value as Label['color'] })}
          >
            {labelColors.map((color) => (
              <option key={color} value={color}>
                {color}
              </option>
            ))}
          </select>
          <input
            aria-label={'Label ' + (i + 1)}
            placeholder="Label name"
            required
            maxLength={32}
            autoFocus={!label.name}
            value={label.name}
            onChange={(e) => patch(i, { name: e.currentTarget.value })}
          />
          <button
            type="button"
            className="quiet"
            aria-label={'Remove label ' + (i + 1)}
            onClick={() => onChange(labels.filter((_, index) => index !== i))}
          >
            <Close />
          </button>
        </div>
      ))}
      {error && <span className="field-hint">{error}</span>}
      {labels.length < 6 && (
        <button
          type="button"
          className="add-field quiet"
          disabled={!!error}
          onClick={() => onChange([...labels, { name: '', color: 'violet' }])}
        >
          <Plus size={14} /> Add label
        </button>
      )}
    </fieldset>
  )
}

export function CardOptions({
  value,
  onChange,
  roster,
  disabled,
}: {
  value: CardDetails
  onChange: (patch: Partial<CardDetails>) => void
  roster: Roster
  disabled: boolean
}) {
  return (
    <fieldset className="card-options" disabled={disabled}>
      <legend className="visually-hidden">Card details</legend>
      <div className="field-pair">
        <AssigneeSelect
          value={value.assigneeId}
          onChange={(assigneeId) => onChange({ assigneeId })}
          roster={roster}
        />
        <label className="edit-field">
          Due date
          <input
            type="date"
            min="0001-01-01"
            max="9999-12-31"
            value={value.dueDate ?? ''}
            onChange={(e) => onChange({ dueDate: e.currentTarget.value || null })}
          />
        </label>
      </div>
      <Labels labels={value.labels} onChange={(labels) => onChange({ labels })} />
      <CoverPicker value={value.cover} onChange={(cover) => onChange({ cover })} />
    </fieldset>
  )
}
