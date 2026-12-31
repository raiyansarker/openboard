import { expect, required, test } from './fixtures'

for (const action of ['open', 'add'] as const) {
  test(`first ${action} click survives delayed live synchronization`, async ({
    initial,
    page,
    change,
    snapshot,
  }) => {
    const listId = required(initial.lists[0]).id
    await change({ type: 'card.create', title: 'First impression', listId })
    let release!: () => void
    const ready = new Promise<void>((resolve) => {
      release = resolve
    })
    // Board content now loads in the browser after it resolves the signed-in
    // account. Hold the separate live channel until the first interaction.
    await page.routeWebSocket(`**/api/boards/${initial.board.id}/live?*`, async (socket) => {
      await ready
      socket.connectToServer()
    })
    try {
      await page.goto(`/b/${initial.board.id}`, { waitUntil: 'commit' })
      const name = action === 'open' ? 'First impression' : 'Add card to To do'
      await page.getByRole('button', { name, exact: true }).click()
      await expect(page.locator('[data-status]')).toHaveAttribute('data-status', 'connecting')
    } finally {
      release()
    }
    await expect(page.locator('[data-status]')).toHaveAttribute('data-status', 'live')
    if (action === 'open') {
      await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue(
        'First impression',
      )
    } else {
      await expect(page.getByRole('textbox', { name: 'Card title', exact: true })).toBeFocused()
    }
    expect((await snapshot()).cards).toHaveLength(1)
  })
}
