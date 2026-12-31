import {
  Menu,
  MenuContent,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from '@ui-sdk/react/menu'
import type { KeyboardEvent, ReactNode } from 'react'
import { errorText } from '../client/api'
import { useWorkspace } from '../client/workspace'
import {
  type BoardList,
  type ListColor,
  type ListIcon,
  listColors,
  listIcons,
  listPalette,
} from '../domain/model'
import { can } from '../domain/permissions'
import {
  AddCard,
  Archive,
  Eye,
  Ban,
  Check,
  ChevronDown,
  ChevronRight,
  EditList,
  MoreHorizontal,
  MoveColumn,
  Shapes,
  Trash,
} from './icons'
import { ListIconGlyph, listIconLabels } from './list-icons'
import { paletteInk } from './primitives'
import { buttonStyle } from './ui'

type Appearance = Pick<BoardList, 'color' | 'icon'>
type Options = Appearance & { change: (patch: Partial<Appearance>) => void }

// The menu handles typeahead, Enter and Escape. Arrow keys follow the visual
// rows of the palette, leaving Left at the first column to exit the submenu.
function navigateGrid(event: KeyboardEvent, columns: number) {
  const items = Array.from(
    event.currentTarget.querySelectorAll<HTMLElement>('[role=menuitemradio]'),
  )
  const index = items.indexOf(event.target as HTMLElement)
  if (
    index < 0 ||
    event.defaultPrevented ||
    event.nativeEvent.isComposing ||
    event.nativeEvent.keyCode === 229 ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey
  )
    return
  const step = { ArrowUp: -columns, ArrowDown: columns, ArrowLeft: -1, ArrowRight: 1 }[event.key]
  if (!step || (step === -1 && index % columns === 0)) return
  event.preventDefault()
  event.stopPropagation()
  items[index + step]?.focus()
}

const colorColumns = 8
const iconColumns = 6

function ColorChoices({ color, change }: Options) {
  return (
    <MenuRadioGroup<ListColor>
      aria-label="List color"
      value={color}
      onValueChange={(color) => change({ color })}
      className="grid gap-[3px]"
      style={{ gridTemplateColumns: `repeat(${colorColumns}, minmax(0, 1fr))` }}
      onKeyDownCapture={(event) => navigateGrid(event, colorColumns)}
    >
      {listColors.map((value) => (
        <MenuRadioItem
          key={value}
          value={value}
          label={value}
          title={value}
          aria-label={value}
          closeOnSelect
          className="grid aspect-square cursor-pointer place-items-center rounded-[3px] ring-1 ring-black/5 ring-inset data-highlighted:outline-2 data-highlighted:outline-offset-1 data-highlighted:outline-ink"
          style={{ backgroundColor: listPalette[value], color: paletteInk(value) }}
        >
          {value === color && <Check size={17} strokeWidth={2} />}
        </MenuRadioItem>
      ))}
    </MenuRadioGroup>
  )
}

function IconChoices({ icon, change }: Options) {
  return (
    <MenuRadioGroup<ListIcon>
      aria-label="List icon"
      value={icon}
      onValueChange={(icon) => change({ icon })}
      className="grid gap-1"
      style={{ gridTemplateColumns: `repeat(${iconColumns}, minmax(0, 1fr))` }}
      onKeyDownCapture={(event) => navigateGrid(event, iconColumns)}
    >
      {listIcons.map((value) => (
        <MenuRadioItem
          key={value}
          value={value}
          label={value}
          aria-label={listIconLabels[value]}
          title={listIconLabels[value]}
          closeOnSelect
          className="grid aspect-square cursor-pointer place-items-center rounded-lg text-muted data-highlighted:bg-soft data-highlighted:text-ink data-checked:bg-accent/10 data-checked:text-accent data-checked:ring-1 data-checked:ring-accent/40"
        >
          {value === 'none' ? <Ban size={16} /> : <ListIconGlyph icon={value} size={20} />}
        </MenuRadioItem>
      ))}
    </MenuRadioGroup>
  )
}

function Picker({
  label,
  preview,
  nested,
  children,
}: {
  label: string
  preview: ReactNode
  nested: boolean
  children: ReactNode
}) {
  const content = (
    <>
      <div className="mb-2 px-0.5 text-xs font-semibold text-muted">{label}</div>
      {children}
    </>
  )
  if (nested)
    return (
      <MenuSub>
        <MenuSubTrigger className="list-action">
          {preview}
          {label}
          <ChevronRight size={15} className="ml-auto" />
        </MenuSubTrigger>
        <MenuSubContent
          className="list-menu w-68 p-3"
          aria-label={label}
          sideOffset={6}
          collisionPadding={8}
        >
          {content}
        </MenuSubContent>
      </MenuSub>
    )
  return (
    <Menu>
      <MenuTrigger className={buttonStyle('secondary', 'flex-1 justify-start px-2.5')}>
        {preview}
        {label}
        <ChevronDown size={15} className="ml-auto text-muted" />
      </MenuTrigger>
      <MenuContent
        className="list-menu w-68 p-3"
        aria-label={label}
        sideOffset={6}
        collisionPadding={8}
      >
        {content}
      </MenuContent>
    </Menu>
  )
}

export function ListAppearance({ nested = false, ...options }: Options & { nested?: boolean }) {
  const { color, icon } = options
  return (
    <>
      <Picker
        label="List color"
        nested={nested}
        preview={
          <span
            aria-hidden="true"
            className="size-[18px] shrink-0 rounded-full border-2 border-white ring-1 ring-ink/20"
            style={{ backgroundColor: listPalette[color] }}
          />
        }
      >
        <ColorChoices {...options} />
      </Picker>
      <Picker
        label="List icon"
        nested={nested}
        preview={icon === 'none' ? <Shapes size={18} /> : <ListIconGlyph icon={icon} size={18} />}
      >
        <IconChoices {...options} />
      </Picker>
    </>
  )
}

export function ListMenu({
  completed,
  list,
  add,
  move,
  disabled,
}: {
  completed: number
  list: BoardList
  add: () => void
  move: (index: number) => void
  disabled: boolean
}) {
  const { show, lists, submit, notify, viewer, filter, setFilter } = useWorkspace()
  const index = lists.findIndex((entry) => entry.id === list.id)
  function change(patch: Partial<Appearance>) {
    void submit({ type: 'list.update', id: list.id, ...patch }).catch((error) =>
      notify(errorText(error)),
    )
  }

  return (
    <Menu modal={false}>
      <MenuTrigger
        aria-label={`List actions for ${list.title}`}
        title="List actions"
        className={buttonStyle(
          'icon',
          'group/more rounded-full aria-expanded:bg-charcoal aria-expanded:text-white enabled:aria-expanded:hover:bg-charcoal enabled:aria-expanded:hover:text-white',
        )}
      >
        <MoreHorizontal
          size={17}
          className="motion-safe:transition-transform motion-safe:duration-150 group-aria-expanded/more:rotate-90"
        />
      </MenuTrigger>
      <MenuContent
        className="list-menu w-64 p-1.5 font-account"
        align="end"
        sideOffset={5}
        collisionPadding={8}
        aria-label={`List actions for ${list.title}`}
      >
        <MenuItem className="list-action" onSelect={add}>
          <AddCard size={18} /> Add card
        </MenuItem>
        <MenuItem className="list-action" onSelect={() => show({ kind: 'list', id: list.id })}>
          <EditList size={18} /> Edit list
        </MenuItem>
        <MenuSeparator className="mx-2 my-1 h-px bg-line/75" />
        <MenuItem
          className="list-action"
          onSelect={() => setFilter({ ...filter, done: filter.done === 'open' ? 'all' : 'open' })}
        >
          <Eye size={18} />{' '}
          {filter.done === 'open' ? 'Show completed on board' : 'Hide completed on board'}
        </MenuItem>
        {completed > 0 && can(viewer.role, 'list.archive-completed') && (
          <MenuItem
            className="list-action"
            disabled={disabled}
            onSelect={() => {
              void submit({ type: 'list.archive-completed', id: list.id })
                .then(({ board, change }) => {
                  if (change.kind === 'cards.archived')
                    notify(
                      `Archived ${change.ids.length} ${change.ids.length === 1 ? 'card' : 'cards'}`,
                      () => {
                        void submit({ type: 'cards.undo-archive', revision: board.revision }).catch(
                          (error) => notify(errorText(error)),
                        )
                      },
                    )
                })
                .catch((error) => notify(errorText(error)))
            }}
          >
            <Archive size={18} /> Archive completed cards ({completed})
          </MenuItem>
        )}
        <MenuSeparator className="mx-2 my-1 h-px bg-line/75" />
        <ListAppearance nested color={list.color} icon={list.icon} change={change} />
        {lists.length > 1 && (
          <>
            <MenuSeparator className="mx-2 my-1 h-px bg-line/75" />
            <MenuItem
              className="list-action"
              disabled={disabled || index === 0}
              onSelect={() => move(index - 1)}
            >
              <MoveColumn size={18} className="-scale-x-100" /> Move left
            </MenuItem>
            <MenuItem
              className="list-action"
              disabled={disabled || index === lists.length - 1}
              onSelect={() => move(index + 1)}
            >
              <MoveColumn size={18} /> Move right
            </MenuItem>
          </>
        )}
        {can(viewer.role, 'list.delete') && (
          <>
            <MenuSeparator className="mx-2 my-1 h-px bg-line/75" />
            <MenuItem
              className="list-action text-danger data-highlighted:bg-rose-50"
              destructive
              onSelect={() => show({ kind: 'delete-list', id: list.id })}
            >
              <Trash size={18} fill="currentColor" fillOpacity={0.09} /> Delete list
            </MenuItem>
          </>
        )}
      </MenuContent>
    </Menu>
  )
}
