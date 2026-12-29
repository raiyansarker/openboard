import { createFileRoute, notFound } from '@tanstack/react-router'
import { useLayoutEffect } from 'react'
import { BoardPage } from '../components/board'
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
  loader: async ({ params }) => {
    const state = await boardSnapshot({ data: params.boardId })
    if (!state) throw notFound()
    return state
  },
  head: ({ loaderData }) => ({
    scripts: [{ children: captureCardIntent }],
    meta: [{ title: loaderData ? `${loaderData.board.title} · OpenBoard` : 'OpenBoard' }],
  }),
  component: BoardRoute,
})

function BoardRoute() {
  const initial = Route.useLoaderData()
  useLayoutEffect(() => {
    document.dispatchEvent(new Event('openboard:ready'))
  }, [])
  return <BoardPage key={initial.board.id} initial={initial} />
}
