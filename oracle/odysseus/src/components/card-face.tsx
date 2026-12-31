import { cardAssignees } from '../domain/model'
import { type ComponentProps, useState } from 'react'
import { twMerge } from 'tailwind-merge'
import { dueLabel } from '../client/dates'
import type { Person, Roster } from '../client/use-board-roster'
import { avatarColor, type Card, initials, listPalette } from '../domain/model'
import { photoPath, photosIn } from '../domain/rich-text'
import { Calendar, Check, Image as ImageIcon } from './icons'
import { PersonTipTrigger } from './person-tips'
import { Tag } from './primitives'

export function MemberMark({
  id,
  person,
  signature,
  ...rest
}: {
  id: string
  person?: Person
  signature?: string
} & Omit<ComponentProps<'span'>, 'className' | 'children'>) {
  const [broken, setBroken] = useState<string>()
  const image = person?.image
  const name = signature ?? person?.name
  return (
    <span
      {...rest}
      aria-hidden="true"
      data-member={id}
      className={twMerge(
        'grid size-5 shrink-0 place-items-center overflow-hidden rounded-full bg-muted text-[10px] font-semibold text-white',
        signature && 'size-7 text-[11px] sm:size-8',
      )}
      style={name ? { backgroundColor: listPalette[avatarColor(id)] } : undefined}
    >
      {image && image !== broken ? (
        <img
          alt=""
          referrerPolicy="no-referrer"
          src={image}
          className="size-full object-cover"
          onError={() => setBroken(image)}
        />
      ) : name ? (
        initials(name)
      ) : (
        '?'
      )}
    </span>
  )
}

type CardActions = {
  open: ComponentProps<'button'>
  toggle: () => void
  discuss: () => void
  // The assignee chip sits above the title's hit area, so it opens the card
  // itself instead of letting that overlay take the click.
  activate: () => void
}

// The tile, drag overlay and settings preview share the same layout. Only a
// live tile has controls. The title's hit area covers the whole card, leaving
// completion and discussion as independent buttons, outside the drag handle.
export function CardFace({
  card,
  roster,
  actions,
  today = '',
  photoUrl,
}: {
  card: Omit<Card, 'boardId' | 'position' | 'version' | 'assigneeId'> &
    Partial<Pick<Card, 'boardId' | 'assigneeId'>>
  roster?: Roster
  photoUrl?: (id: string) => string
  actions?: CardActions
  today?: string
}) {
  const {
    title,
    completed,
    cover,
    photoCover,
    labels,
    dueDate,
    checklist,
    commentCount,
    description,
  } = card
  const assigneeIds = cardAssignees(card)
  const checked = checklist.filter((item) => item.done).length
  const photos = photosIn(card.descriptionDoc).length
  const mark = (
    <Check
      size={16}
      strokeWidth={2.4}
      className={twMerge(
        'rounded-full border-[1.5px] border-stone-400/75 p-0.5 text-transparent transition-colors',
        completed && 'border-transparent bg-success text-white',
      )}
    />
  )
  const discussion = <span className="comment-count">{commentCount}</span>
  const commentLabel = `${commentCount} ${commentCount === 1 ? 'comment' : 'comments'}`
  const name = (
    <span
      className={twMerge(
        'block font-account text-[15px]/5 compact:text-sm font-[590] tracking-[-0.014em] text-pretty wrap-anywhere',
        completed && 'text-muted line-through decoration-stone-400',
      )}
    >
      {title}
    </span>
  )

  return (
    <>
      {photoCover ? (
        <img
          className="pointer-events-none mx-1.5 mt-1.5 aspect-[2.55] compact:h-14 compact:rounded-md w-[calc(100%-0.75rem)] rounded-[10px] object-cover"
          draggable={false}
          src={
            photoUrl
              ? photoUrl(photoCover)
              : card.boardId
                ? photoPath(card.boardId, card.id, photoCover)
                : undefined
          }
          alt=""
        />
      ) : (
        cover && (
          <img
            className="pointer-events-none mx-1.5 mt-1.5 aspect-[2.55] compact:h-8 compact:rounded-md w-[calc(100%-0.75rem)] rounded-[10px] object-cover"
            draggable={false}
            src={`/covers/${cover}.svg`}
            alt=""
          />
        )
      )}
      <div className="flex flex-col gap-2 px-3.5 py-3 compact:gap-1.5 compact:px-2.5 compact:py-2">
        <div className="grid grid-cols-[1rem_minmax(0,1fr)_auto] items-start gap-x-2.5 compact:gap-x-2">
          {actions ? (
            <button
              type="button"
              className={twMerge(
                'col-start-2 row-start-1 -my-3 cursor-grab py-3 compact:-my-1.5 compact:py-1.5 text-left select-none after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-accent active:cursor-grabbing [-webkit-touch-callout:none]',
                !commentCount && 'col-span-2',
              )}
              data-open-card
              aria-label={title}
              title={`${title} · Shift + Arrows move it`}
              {...actions.open}
            >
              {name}
            </button>
          ) : (
            <div className={twMerge('col-start-2 row-start-1', !commentCount && 'col-span-2')}>
              {name}
            </div>
          )}
          {actions ? (
            <button
              type="button"
              className="relative col-start-1 row-start-1 -mx-2 -my-1.5 grid size-8 place-items-center rounded-lg hover:bg-success/5 aria-[pressed=false]:hover:[&_svg]:border-success aria-[pressed=false]:hover:[&_svg]:text-success"
              aria-pressed={completed}
              title={completed ? 'Mark incomplete' : 'Mark complete'}
              aria-label={`Mark ${title} ${completed ? 'incomplete' : 'complete'}`}
              onClick={actions.toggle}
            >
              {mark}
            </button>
          ) : (
            <span className="col-start-1 row-start-1 mt-0.5">{mark}</span>
          )}
          {commentCount > 0 &&
            (actions ? (
              <button
                type="button"
                className="relative col-start-3 row-start-1 -mx-1.5 -my-1.5 flex h-8 items-center rounded-lg px-1.5"
                data-open-comments
                aria-label={`Open ${commentLabel} on ${title}`}
                title={`Open ${commentLabel}`}
                onClick={actions.discuss}
              >
                {discussion}
              </button>
            ) : (
              <span className="col-start-3 row-start-1">{discussion}</span>
            ))}
        </div>
        {description.trim() && (
          <p className="line-clamp-2 compact:hidden text-[13px]/4.5 text-muted wrap-anywhere">
            {description}
          </p>
        )}
        <div className="contents compact:flex compact:flex-wrap compact:items-center compact:gap-x-2 compact:gap-y-1 compact:empty:hidden">
          {labels.length > 0 && (
            <div className="flex flex-wrap gap-1.5 compact:contents compact:[&>span]:min-h-5 compact:[&>span]:rounded-md compact:[&>span]:px-1.5 compact:[&>span]:py-0 compact:[&>span]:text-[11px] compact:[&>span]:font-semibold">
              {labels.map((label) => (
                <Tag label={label} key={label.name} />
              ))}
            </div>
          )}
          {(dueDate ||
            checklist.length > 0 ||
            photos > 0 ||
            (roster && assigneeIds.length > 0)) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line/65 pt-2 compact:contents text-xs font-medium text-muted tabular-nums [&>span]:flex [&>span]:items-center [&>span]:gap-1">
              {dueDate && (
                <span
                  className={twMerge(
                    dueDate < today && !completed && 'font-semibold text-danger',
                    completed && 'text-success',
                  )}
                >
                  <Calendar size={14} />
                  <time dateTime={dueDate} title={dueDate}>
                    {dueLabel(dueDate, today)}
                  </time>
                </span>
              )}
              {checklist.length > 0 && (
                <span className={checked === checklist.length ? 'text-success' : undefined}>
                  <span
                    aria-hidden="true"
                    className="mr-0.5 h-1 w-9 compact:w-6 overflow-hidden rounded-full bg-stone-200"
                  >
                    <span
                      className={twMerge(
                        'block h-full rounded-full bg-accent',
                        checked === checklist.length && 'bg-success',
                      )}
                      style={{ width: `${(100 * checked) / checklist.length}%` }}
                    />
                  </span>
                  <span className="sr-only">Checklist</span>
                  {checked}/{checklist.length}
                </span>
              )}
              {photos > 0 && (
                <span title="Photos">
                  <ImageIcon size={14} />
                  {photos}
                </span>
              )}
              {roster && assigneeIds.length > 0 && (
                <div className="ml-auto flex max-w-full flex-wrap justify-end gap-1">
                  {assigneeIds.map((assigneeId) => (
                    <PersonTipTrigger
                      key={assigneeId}
                      tip={{ memberId: assigneeId, name: roster.members?.get(assigneeId)?.name }}
                      render={
                        <button
                          type="button"
                          // The title's hit area covers the card, so the chip lifts
                          // above it to keep the pointer and its own click. It stays
                          // out of the tab order: the title button already opens the
                          // card, and this one only restores the click it takes over.
                          tabIndex={-1}
                          className="relative z-10 shrink-0 cursor-grab rounded-full"
                          data-assignee={assigneeId}
                          onClick={actions?.activate}
                        >
                          <MemberMark id={assigneeId} person={roster.members?.get(assigneeId)} />
                          <span className="sr-only">Assigned to {roster.name(assigneeId)}</span>
                        </button>
                      }
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  )
}
