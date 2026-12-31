import type { ReactNode } from 'react'
import type { BoardList, Card } from '../domain/model'
import { listStyle } from './board-design'
import { ChevronRight, Message } from './icons'
import { PhotoPreview } from './photo-viewer'
import { ListMark } from './primitives'
import { Button } from './ui'

export function CardHeader({
  card,
  lists,
  siblings,
  index,
  browse,
  locked,
  changed,
  comments,
  setComments,
  children,
}: {
  card: Card
  lists: BoardList[]
  siblings: Card[]
  index: number
  browse: (step: number) => void
  locked: boolean
  changed?: boolean
  comments: boolean
  setComments: (visible: boolean) => void
  children: ReactNode
}) {
  const list = lists.find((entry) => entry.id === card.listId)
  return (
    <>
      <div className="flex h-12 shrink-0 items-center gap-2 bg-soft pr-12 pl-3 sm:h-14 sm:gap-3 sm:pr-16 sm:pl-5">
        <div
          style={list ? listStyle(list) : undefined}
          className="list-heading flex min-w-0 items-center gap-2 rounded-full px-3 py-1.5 text-[13px] font-semibold ring-1 ring-ink/5"
        >
          {list && (
            <ListMark
              color={list.color}
              icon={list.icon}
              stage={{ index: lists.indexOf(list), count: lists.length }}
            />
          )}
          <span className="truncate">{list?.title}</span>
        </div>
        {index >= 0 && siblings.length > 1 && (
          <nav
            aria-label="Browse cards"
            className="flex shrink-0 items-center gap-1 rounded-full bg-white px-0.5 shadow-card"
          >
            <Button
              variant="icon"
              aria-label="Previous card"
              aria-keyshortcuts="ArrowLeft"
              title={changed ? 'Save changes before browsing' : siblings[index - 1]?.title}
              disabled={locked || changed || index === 0}
              onClick={() => browse(-1)}
            >
              <ChevronRight className="rotate-180" />
            </Button>
            <span aria-live="polite" className="text-xs font-medium tabular-nums text-muted">
              {index + 1} of {siblings.length}
            </span>
            <Button
              variant="icon"
              aria-label="Next card"
              aria-keyshortcuts="ArrowRight"
              title={changed ? 'Save changes before browsing' : siblings[index + 1]?.title}
              disabled={locked || changed || index === siblings.length - 1}
              onClick={() => browse(1)}
            >
              <ChevronRight />
            </Button>
          </nav>
        )}
        {children}{' '}
      </div>
      <div className="mx-2 mb-2 flex h-11 shrink-0 items-stretch gap-1 rounded-xl bg-soft p-1 sheet:hidden">
        <button
          type="button"
          className="flex-1 rounded-[9px] text-[13px] font-semibold text-muted aria-pressed:bg-white aria-pressed:text-ink aria-pressed:shadow-card"
          aria-pressed={!comments}
          onClick={() => setComments(false)}
        >
          Details
        </button>
        <button
          type="button"
          className="flex-1 rounded-[9px] text-[13px] font-semibold text-muted aria-pressed:bg-white aria-pressed:text-ink aria-pressed:shadow-card"
          aria-pressed={comments}
          onClick={() => setComments(true)}
        >
          Comments ({card.commentCount})
        </button>
      </div>
    </>
  )
}

export function CardBody({
  photo,
  cover,
  children,
}: {
  photo: string
  cover: Card['cover']
  children: ReactNode
}) {
  return (
    <div className="mx-2 min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain rounded-2xl bg-white p-3.5 [scrollbar-width:thin] sm:mx-3 sm:p-4 sheet:mr-0 sheet:ml-4 sheet:rounded-[20px]">
      {photo ? (
        <PhotoPreview cover src={photo} alt="Cover photo" />
      ) : (
        cover && (
          <img
            src={`/covers/${cover}.svg`}
            alt=""
            className="h-28 w-full rounded-xl object-cover sm:h-36"
          />
        )
      )}
      {children}
    </div>
  )
}

export function DiscussionHeading({ card }: { card: Card }) {
  return (
    <>
      <h3 className="hidden shrink-0 items-center gap-2 px-6 pt-1 pb-3 text-base font-[660] tracking-tight sheet:flex">
        <Message size={17} className="text-muted" /> Comments
        <span className="comment-count font-sans">{card.commentCount}</span>
      </h3>
      <h3 className="line-clamp-2 shrink-0 px-4 pt-3 font-display text-base font-semibold tracking-tight wrap-anywhere sheet:hidden">
        {card.title}
      </h3>
    </>
  )
}
