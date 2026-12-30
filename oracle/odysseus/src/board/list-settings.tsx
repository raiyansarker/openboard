import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import type { BoardList } from '../api'
import { Confirm } from '../confirm'
import { Dialog } from '../dialog'
import type { Submit } from '../board-events'
import { Check, MoreHorizontal, Trash } from './icons'
import { listColors, listIcons, listPalette } from './palette'
import { ListIconGlyph, listIconLabels } from './list-icons'

type Props = { list: BoardList; count: number; canDelete: boolean; submit: Submit }

export function ListSettings(props: Props) {
  const [editing, setEditing] = useState(false)
  return (
    <>
      <button
        type="button"
        title="List settings"
        aria-label={'Settings for ' + props.list.title}
        className="quiet list-settings"
        onClick={() => setEditing(true)}
      >
        <MoreHorizontal />
      </button>
      {editing && <EditList {...props} close={() => setEditing(false)} />}
    </>
  )
}

function EditList({ list, count, canDelete, submit, close }: Props & { close: () => void }) {
  const [initial] = useState(list)
  const [title, setTitle] = useState(list.title)
  const [color, setColor] = useState(list.color)
  const [icon, setIcon] = useState(list.icon)
  const [removing, setRemoving] = useState(false)
  const patch = {
    ...(initial.title !== title.trim() ? { title: title.trim() } : {}),
    ...(initial.color !== color ? { color } : {}),
    ...(initial.icon !== icon ? { icon } : {}),
  }
  const save = useMutation({
    mutationFn: () => submit({ type: 'list.update', id: list.id, ...patch }),
    onSuccess: close,
  })
  const remove = useMutation({
    mutationFn: () => submit({ type: 'list.delete', id: list.id }),
    onSuccess: close,
  })
  const ready = title.trim().length > 0 && Object.keys(patch).length > 0 && !save.isPending
  return (
    <>
      <Dialog
        title="List settings"
        onClose={close}
        busy={save.isPending || remove.isPending}
        className="list-dialog"
      >
        <form
          className="edit-form"
          onSubmit={(e) => {
            e.preventDefault()
            if (ready) save.mutate()
          }}
        >
          <label>
            List name
            <input
              value={title}
              onChange={(e) => setTitle(e.currentTarget.value)}
              required
              maxLength={100}
              readOnly={save.isPending}
            />
          </label>
          <label>
            Icon
            <span className="icon-select">
              <ListIconGlyph icon={icon} size={20} />
              <select
                value={icon}
                disabled={save.isPending}
                onChange={(e) => setIcon(e.currentTarget.value as BoardList['icon'])}
              >
                {listIcons.map((key) => (
                  <option key={key} value={key}>
                    {listIconLabels[key]}
                  </option>
                ))}
              </select>
            </span>
          </label>
          <fieldset disabled={save.isPending}>
            <legend>List color</legend>
            <div className="swatches">
              {listColors.map((key) => (
                <button
                  type="button"
                  key={key}
                  title={key}
                  aria-label={key}
                  aria-pressed={color === key}
                  style={{ backgroundColor: listPalette[key] }}
                  onClick={() => setColor(key)}
                >
                  {color === key && <Check />}
                </button>
              ))}
            </div>
          </fieldset>
          {save.error && <p role="alert">{save.error.message}</p>}
          <div className="toolbar">
            {canDelete && (
              <button
                type="button"
                className="quiet remove"
                disabled={save.isPending}
                onClick={() => setRemoving(true)}
              >
                <Trash /> Delete list
              </button>
            )}
            <button type="button" className="quiet" disabled={save.isPending} onClick={close}>
              Cancel
            </button>
            <button disabled={!ready}>Save</button>
          </div>
        </form>
      </Dialog>
      {canDelete && removing && (
        <Confirm
          title="Delete list?"
          action="Delete list"
          danger
          busy={remove.isPending}
          error={remove.error}
          onConfirm={() => remove.mutate()}
          onCancel={() => {
            remove.reset()
            setRemoving(false)
          }}
        >
          <p>
            “{list.title}”
            {count > 0 ? ' and ' + count + ' ' + (count === 1 ? 'card' : 'cards') : ''} will be
            permanently deleted.
          </p>
        </Confirm>
      )}
    </>
  )
}
