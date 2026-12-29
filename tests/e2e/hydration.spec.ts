import { expect, required, test } from './fixtures'

for (const action of ['open', 'add'] as const) {
  test(`first ${action} click survives delayed hydration`, async ({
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
    await page.route('**/*', async (route) => {
      if (route.request().resourceType() === 'script') await ready
      await route.continue()
    })
    try {
      await page.goto(`/b/${initial.board.id}`, { waitUntil: 'commit' })
      const name = action === 'open' ? 'First impression' : 'Add card to To do'
      await page.getByRole('button', { name, exact: true }).click()
      await expect(page.locator('[data-status]')).toHaveAttribute('data-status', 'connecting')
    } finally {
      release()
    }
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
