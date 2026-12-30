import { ulid } from 'ulid'
import type { CheckItem } from '../api'
import { Close, Plus } from './icons'

export function Checklist({
  items,
  onChange,
}: {
  items: CheckItem[]
  onChange: (items: CheckItem[]) => void
}) {
  const done = items.filter((item) => item.done).length
  function patch(id: string, update: Partial<CheckItem>) {
    onChange(items.map((item) => (item.id === id ? { ...item, ...update } : item)))
  }
  function add() {
    if (items.length < 50 && items.every((item) => item.text.trim())) {
      onChange([...items, { id: ulid().toLowerCase(), done: false, text: '' }])
    }
  }
  return (
    <fieldset className="checklist">
      <legend>
        Checklist{' '}
        {items.length > 0 && (
          <span className="subtle">
            {done}/{items.length}
          </span>
        )}
      </legend>
      {items.length > 0 && (
        <progress value={done} max={items.length} aria-label="Checklist progress" />
      )}
      {items.map((item, i) => (
        <div key={item.id}>
          <input
            type="checkbox"
            checked={item.done}
            aria-label={'Complete item ' + (i + 1)}
            onChange={(event) => patch(item.id, { done: event.currentTarget.checked })}
          />
          <input
            type="text"
            aria-label={'Item ' + (i + 1)}
            value={item.text}
            placeholder="Describe this step"
            autoFocus={!item.text}
            required
            maxLength={240}
            onChange={(event) => patch(item.id, { text: event.currentTarget.value })}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault()
                if (!event.repeat) add()
              }
            }}
          />
          <button
            className="quiet"
            type="button"
            aria-label={'Remove item ' + (i + 1)}
            onClick={() => onChange(items.filter((other) => other.id !== item.id))}
          >
            <Close />
          </button>
        </div>
      ))}
      {items.length < 50 && (
        <button
          className="quiet add-field"
          type="button"
          disabled={items.some((item) => !item.text.trim())}
          onClick={add}
        >
          <Plus size={14} /> Add item
        </button>
      )}
    </fieldset>
  )
}
