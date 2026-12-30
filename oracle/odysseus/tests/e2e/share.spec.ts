import { newId } from '../../src/client/id'
import { apiGet, apiPost, expect, memberId, required, state, test } from './fixtures'

test('share persists public viewing and manages guest roles independently', async ({
  page,
  initial,
  api,
  url,
  snapshot,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (value: string) => {
          document.body.dataset.copied = value
        },
      },
    })
  })
  await page.goto(`/b/${initial.board.id}`)
  const trigger = page.getByRole('button', { name: 'Share board' })
  await expect(trigger).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const resting = await trigger.boundingBox()
  await trigger.click()
  const popup = page.getByRole('dialog', { name: 'Share board' })
  await expect(popup).toBeVisible()
  expect(await trigger.boundingBox()).toEqual(resting)
  const selector = popup.getByRole('combobox', { name: 'New guest role' })
  await selector.click()
  await expect(page.getByRole('option', { name: /Editor/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(selector).toHaveAttribute('aria-expanded', 'false')
  await expect(popup).toBeVisible()
  await expect(popup).not.toContainText(page.url())
  await expect(popup.locator('input')).toHaveCount(1)
  const email = popup.getByLabel('Guest email')
  await expect(email.locator('..')).toHaveCSS('height', '40px')
  await email.fill('alex@example.com')
  await popup.getByRole('button', { name: 'Add guest' }).click()
  const role = popup.getByLabel('Role for alex@example.com')
  await expect(role).toHaveText('Viewer')
  await role.click()
  await page.getByRole('option', { name: /Editor/ }).click()
  await expect(role).toHaveText('Editor')
  const viewing = popup.getByRole('switch', { name: 'Public viewing' })
  await expect(viewing).not.toBeChecked()
  await popup.getByRole('button', { name: 'Copy link' }).click()
  await expect(page.locator('body')).toHaveAttribute('data-copied', page.url())
  await viewing.click()
  await expect(viewing).toBeChecked()
  await expect(popup).toContainText('View only')
  await popup.getByRole('button', { name: 'Copy link' }).click()
  expect((await snapshot()).board.published).toBe(true)
  const { publicKey: key } = await (await api.get(url + '/sharing')).json()
  expect(key).toBeTruthy()
  const preview = popup.getByRole('link', { name: 'Preview public board' })
  await expect(preview).toHaveAttribute('href', `/public/${key}`)
  await expect(page.locator('body')).toHaveAttribute(
    'data-copied',
    new URL(`/public/${key}`, page.url()).href,
  )
  await expect(popup).not.toContainText('/public/')
  await expect(popup.getByRole('button', { name: 'Copied' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await page.reload()
  await trigger.click()
  await expect(viewing).toBeChecked()
  await expect(role).toHaveText('Editor')
  await viewing.click()
  await expect(viewing).not.toBeChecked()
  await expect(preview).toHaveCount(0)
  expect((await snapshot()).board.published).toBe(false)
  await expect(popup.getByText('Organization link')).toBeVisible()
  await expect(role).toHaveText('Editor')
  await popup.getByRole('button', { name: 'Copy guest link' }).click()
  await expect(page.locator('body')).toHaveAttribute('data-copied', /\/shared\/[a-z0-9]{26}$/i)
  await popup.getByRole('button', { name: 'Remove alex@example.com' }).click()
  await popup.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(role).toHaveCount(0)
  await page.mouse.click(8, 8)
  await expect(popup).toHaveCount(0)
})

test('mobile share keeps the link hidden when copying fails', async ({ page, initial }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'clipboard', { value: undefined }),
  )
  await page.goto(`/b/${initial.board.id}`)
  await page.getByRole('button', { name: 'Share board' }).click()
  const popup = page.getByRole('dialog', { name: 'Share board' })
  await popup.getByRole('button', { name: 'Copy link' }).click()
  await expect(popup.getByRole('status')).toContainText('Couldn’t copy')
  await expect(popup).not.toContainText(page.url())
  await expect(popup.locator('input')).toHaveCount(1)
  expect(await popup.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
})

test('signed-out readers see published content only, including photos, until revocation', async ({
  browser,
  initial,
  api,
  url,
  request,
  change,
}) => {
  const guest = await browser.newContext({
    storageState: { cookies: [], origins: [] },
    viewport: { width: 375, height: 700 },
  })
  try {
    const page = await guest.newPage()
    const card = await change({
      type: 'card.create',
      title: 'Published card',
      listId: required(initial.lists[0]).id,
      assigneeId: memberId('member'),
    })
    if (card.change.kind !== 'card.put') throw new Error('Expected a card')
    const cardId = card.change.card.id
    const imageId = newId()
    const cardCover = newId()
    const png = {
      name: imageId,
      mimeType: 'image/png',
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64',
      ),
    }
    for (const command of [
      { type: 'board.cover' },
      {
        type: 'card.update',
        id: cardId,
        version: card.change.card.version,
        fields: { photoCover: cardCover },
      },
      {
        type: 'comment.create',
        cardId,
        body: {
          type: 'doc',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'Shared discussion' }] },
            { type: 'image', attrs: { id: imageId, alt: 'Attachment' } },
          ],
        },
      },
    ]) {
      expect(
        (
          await apiPost(request, url, {
            multipart: {
              command: JSON.stringify(command),
              photos: command.type === 'card.update' ? { ...png, name: cardCover } : png,
            },
          })
        ).status(),
      ).toBe(200)
    }
    expect(initial.board.published).toBe(false)
    expect((await apiGet(guest.request, `/api/public/${initial.board.id}`)).status()).toBe(404)
    const publish = async (enabled: boolean) => {
      const { board } = await change({ type: 'board.publish', enabled })
      expect(board.published).toBe(enabled)
      return (await (await api.get(url + '/sharing')).json()).publicKey
    }
    const key = await publish(true)
    expect(key).toBeTruthy()
    const link = `/public/${key}`
    const response = await apiGet(page.request, '/api' + link)
    expect(response.status()).toBe(200)
    expect(response.headers()['cache-control']).toContain('no-store')
    const html = await response.text()
    await page.goto(link)
    expect(html).not.toContain('member@example.com')
    expect(html).not.toContain('assigneeId')
    await expect(page.getByRole('heading', { name: initial.board.title })).toBeVisible()
    await expect(page.getByText('View only')).toBeVisible()
    const cover = page.locator('header > img')
    await expect(cover).toHaveJSProperty('naturalWidth', 1)
    await expect(page.locator(`img[src$="/media/${cardCover}"]`)).toHaveJSProperty(
      'naturalWidth',
      1,
    )
    await expect(page.getByRole('button', { name: 'Share board' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Find cards' }).click()
    const filter = page.getByRole('searchbox', { name: 'Find cards' })
    await expect(filter).toBeFocused()
    await filter.fill('Missing card')
    await expect(page.getByRole('button', { name: 'Published card' })).toHaveCount(0)
    await filter.press('Escape')
    await page.getByRole('button', { name: 'Published card' }).click()
    await expect(page.getByText('Shared discussion')).toBeVisible()
    await expect(page.locator(`img[src$="/media/${imageId}"]`)).toHaveJSProperty('naturalWidth', 1)
    await expect(page.getByRole('textbox')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /delete|reply|post/i })).toHaveCount(0)
    expect((await apiGet(page.request, url)).status()).toBe(401)
    expect((await apiGet(page.request, url + '/live')).status()).toBe(401)
    expect(
      (
        await apiPost(page.request, url, { data: { type: 'board.rename', title: 'Denied' } })
      ).status(),
    ).toBe(401)
    for (const file of ['cover', imageId, cardCover]) {
      const media = await apiGet(page.request, `/api/public/${key}/media/${file}`)
      expect(media.status()).toBe(200)
      expect(await media.body()).toEqual(png.buffer)
    }
    await change({ type: 'board.rename', title: 'Updated title' })
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Updated title' })).toBeVisible()
    await publish(false)
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await expect(page.getByText('Board unavailable')).toBeVisible()
    expect((await apiGet(page.request, '/api' + link)).status()).toBe(404)
    for (const file of ['cover', imageId, cardCover]) {
      expect((await apiGet(page.request, `/api/public/${key}/media/${file}`)).status()).toBe(404)
    }
    const next = await publish(true)
    expect(next).not.toBe(key)
    expect((await apiGet(page.request, '/api' + link)).status()).toBe(404)
    expect((await apiGet(page.request, `/api/public/${next}`)).status()).toBe(200)
  } finally {
    await guest.close()
  }
})

test('a member cannot publish a board', async ({ browser, url, initial, snapshot, change }) => {
  const member = await browser.newContext({ storageState: state('peer') })
  try {
    const page = await member.newPage()
    await page.goto(`/b/${initial.board.id}`)
    await page.getByRole('button', { name: 'Share board' }).click()
    await expect(page.getByRole('switch', { name: 'Public viewing' })).toBeDisabled()
    await expect(page.getByLabel('Guest email')).toHaveCount(0)
    expect((await apiGet(member.request, url + '/guests')).status()).toBe(403)
    expect(
      (
        await apiPost(member.request, url + '/guests', {
          data: { type: 'invite', email: 'other@example.com', role: 'editor' },
        })
      ).status(),
    ).toBe(403)
    expect(
      (
        await apiPost(member.request, url, { data: { type: 'board.publish', enabled: true } })
      ).status(),
    ).toBe(403)
    expect(await snapshot()).toEqual(initial)
    await change({ type: 'board.publish', enabled: true })
    await page.reload()
    await page.getByRole('button', { name: 'Share board' }).click()
    const viewing = page.getByRole('switch', { name: 'Public viewing' })
    await expect(viewing).toBeChecked()
    await expect(viewing).toBeDisabled()
    await expect(page.getByRole('link', { name: 'Preview public board' })).toHaveCount(0)
  } finally {
    await member.close()
  }
})
