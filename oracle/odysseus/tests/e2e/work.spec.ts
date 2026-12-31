import { apiPost, create, expect, memberId, required, test } from './fixtures'

test('My work groups personal assignments and links to the right card across boards', async ({
  request,
  page,
  change,
  initial,
  snapshot,
}) => {
  const other = await create(request, 'Field research')
  try {
    const listId = required(initial.lists[0]).id
    await change({
      type: 'card.create',
      listId,
      title: 'Pick a location',
      assigneeId: memberId('member'),
      dueDate: '2020-01-01',
    })
    await change({
      type: 'card.create',
      listId,
      title: 'Ask another Robin',
      assigneeId: memberId('peer'),
    })
    const assigned = required(
      (await snapshot()).cards.find((card) => card.assigneeId === memberId('member')),
    )
    const second = await apiPost(request, `/api/boards/${other.board.id}`, {
      data: {
        type: 'card.create',
        listId: required(other.lists[2]).id,
        title: 'Invite volunteers',
        assigneeId: memberId('member'),
      },
    })
    expect(second.ok()).toBe(true)
    await page.setViewportSize({ width: 320, height: 740 })
    await page.goto('/')
    await page.getByRole('button', { name: 'Workspace tools' }).click()
    await page
      .getByRole('navigation', { name: 'Workspace actions' })
      .getByRole('link', { name: 'My work' })
      .click()
    await expect(page.getByRole('heading', { name: 'My work' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Overdue' })).toContainText('Pick a location')
    await expect(page.getByRole('region', { name: 'No due date' })).toContainText(
      'Invite volunteers',
    )
    await expect(page.getByText('Ask another Robin')).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
    const search = page.getByRole('searchbox', { name: 'Search my work' })
    await search.fill('research')
    const link = page.getByRole('link', { name: /Pick a location/ })
    await expect(link).toHaveCount(0)
    await search.clear()
    await link.click()
    const location = `/b/${initial.board.id}?card=${assigned.id}`
    await expect(page).toHaveURL(location)
    await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue(
      assigned.title,
    )
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))
    await page.getByRole('button', { name: 'Copy card link' }).click()
    await expect(page.getByLabel('Card link', { exact: true })).toHaveValue(page.url())
    await page.keyboard.press('Escape')
    await expect(page).toHaveURL(`/b/${initial.board.id}`)
    await expect(page.getByRole('button', { name: 'Pick a location', exact: true })).toBeFocused()
    await page.goBack()
    await expect(page).toHaveURL('/work')
    const notice = page.getByRole('main').getByRole('status')
    // Back updates the URL before the board's identically named button unmounts.
    await page
      .getByRole('region', { name: 'Overdue' })
      .getByRole('button', { name: 'Mark Pick a location complete' })
      .click()
    await expect(notice).toHaveText('Pick a location marked complete.')
    await expect(link).toHaveCount(0)
    const completed = page.getByRole('button', { name: /Completed [1-9]/ })
    await completed.click()
    await expect(completed).toHaveAttribute('aria-pressed', 'true')
    await expect(link).toBeVisible()
    await page.getByRole('button', { name: 'Mark Pick a location incomplete' }).click()
    await expect(notice).toHaveText('Pick a location marked incomplete.')
    await expect(link).toHaveCount(0)
    expect((await snapshot()).cards.find((card) => card.id === assigned.id)).toMatchObject({
      completed: false,
      version: 3,
    })
    await page.goto(`/b/${other.board.id}?card=${assigned.id}`)
    await expect(page.getByRole('dialog', { name: 'Item removed' })).toBeVisible()
    await expect(page.getByText('Pick a location')).toHaveCount(0)
  } finally {
    await apiPost(request, `/api/boards/${other.board.id}`, { data: { type: 'board.delete' } })
  }
})

test('a reassigned card cannot be completed from a stale personal list', async ({
  page,
  change,
  initial,
  snapshot,
}) => {
  await change({
    type: 'card.create',
    listId: required(initial.lists[0]).id,
    title: 'Choose a venue',
    assigneeId: memberId('member'),
  })
  const card = required((await snapshot()).cards[0])
  await page.goto('/work')
  const toggle = page.getByRole('button', { name: 'Mark Choose a venue complete' })
  await expect(toggle).toBeVisible()
  await change({
    type: 'card.update',
    id: card.id,
    version: 1,
    fields: { assigneeId: memberId('peer') },
  })
  await toggle.click()
  await expect(page.getByRole('alert')).toContainText('card or your access changed')
  await expect(toggle).toHaveCount(0)
  expect((await snapshot()).cards[0]).toMatchObject({
    completed: false,
    assigneeId: memberId('peer'),
    version: 2,
  })
})
