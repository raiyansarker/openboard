import { createFileRoute, notFound } from '@tanstack/react-router'
import { useLayoutEffect } from 'react'
import { BoardPage } from '../components/board'
import { BoardSwitch } from '../components/board-access'
import { linkedCard } from '../domain/board-path'
import { boardSnapshot } from '../server/queries'

// Cards are visible before the client bundle arrives. The parser runs this
// in the head on the first load only. Keep the last open request, never a
// mutation, and stop intercepting as soon as React owns the buttons.
const captureCardIntent = `
if (!document.body) {
  let pending
  const remember = event => {
    pending = event.target.closest?.('[data-open-card], [data-open-comments], [data-new-card]')
    if (pending) event.stopPropagation()
  }
  document.addEventListener('click', remember, true)
  document.addEventListener('openboard:ready', () => {
    document.removeEventListener('click', remember, true)
    if (pending?.isConnected) pending.click()
  }, { once: true })
}`

export const Route = createFileRoute('/b/$boardId')({
  validateSearch: (search): { card?: string; chat?: boolean; comments?: boolean } => ({
    card: linkedCard(search.card),
    chat: search.chat === true || undefined,
    comments: search.comments === true || undefined,
  }),
  // The mounted board already receives live changes. Browsing its cards
  // only changes the search string and needs no second board snapshot.
  shouldReload: ({ cause }) => cause !== 'stay',
  loader: async ({ params }) => {
    const state = await boardSnapshot({ data: params.boardId })
    if (!state) throw notFound()
    return state
  },
  head: ({ loaderData }) => ({
    scripts: [{ children: captureCardIntent }],
    meta: [
      {
        title:
          loaderData && 'board' in loaderData
            ? `${loaderData.board.title} · Open Board`
            : 'Open Board',
      },
    ],
  }),
  component: BoardRoute,
})

function BoardRoute() {
  const initial = Route.useLoaderData()
  const { card, comments, chat } = Route.useSearch()
  useLayoutEffect(() => {
    // Let the layout commit the board's rail handlers before replaying an early click.
    queueMicrotask(() => document.dispatchEvent(new Event('openboard:ready')))
  }, [])
  if ('switchTo' in initial) return <BoardSwitch organization={initial.switchTo} />
  return (
    <BoardPage
      key={initial.board.id}
      initial={initial}
      linkedCard={card}
      linkedComments={comments}
      linkedChat={chat}
    />
  )
}
