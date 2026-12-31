import { maxPhotoBytes, maxPhotos, photoPath, photosIn } from '../../src/domain/rich-text'
import { newId } from '../../src/client/id'
import { apiGet, apiPost, apiURL, expect, required, state, test } from './fixtures'

const png = {
  name: 'pixel.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  ),
}

test('photo previews survive typing, and descriptions and comments own their photos separately', async ({
  page,
  initial,
  change,
  snapshot,
  request,
}) => {
  await change({
    type: 'card.create',
    title: 'Travel notes',
    listId: required(initial.lists[0]).id,
  })
  await page.goto(`/b/${initial.board.id}`)
  const open = page.getByRole('button', { name: 'Travel notes', exact: true })
  const editor = page.getByRole('textbox', { name: 'Description' })
  const images = editor.locator('img[data-photo]')
  const add = page.getByLabel('Add photo', { exact: true })
  const save = page.getByRole('button', { name: 'Save changes' })
  await open.click()
  await add.setInputFiles(png)
  await expect(images).toHaveAttribute('src', /^blob:/)
  await expect(editor).toBeFocused()
  await page.keyboard.type('View from the train')
  await expect(editor).toContainText('View from the train')
  await add.setInputFiles(png)
  await expect(images).toHaveCount(2)
  const removedId = required((await images.first().getAttribute('data-photo')) ?? undefined)
  await editor.getByRole('button', { name: 'Remove photo' }).first().click()
  await expect(images).toHaveCount(1)

  await page.getByLabel('Add comment photo').setInputFiles(png)
  await page.getByRole('button', { name: 'Post', exact: true }).click()
  const posted = page.getByRole('dialog').locator('article img[src*="/photos/"]')
  await expect(posted).toHaveJSProperty('naturalWidth', 1)
  const commentUrl = required((await posted.getAttribute('src')) ?? undefined)
  await save.click()
  await expect(editor).not.toBeVisible()
  const card = required((await snapshot()).cards[0])
  expect(card.description).toContain('View from the train')
  const photos = photosIn(card.descriptionDoc)
  expect(photos).toHaveLength(1)
  const path = photoPath(initial.board.id, card.id, required(photos[0]).attrs.id)
  // The picture is addressed on the API origin, so the browser asks Agamemnon
  // rather than the dev server it was served from.
  const url = `${apiURL}${path}`
  expect((await apiGet(request, photoPath(initial.board.id, card.id, removedId))).status()).toBe(
    404,
  )
  await page.reload()
  await open.click()
  await expect(images).toHaveAttribute('src', url)
  await expect(images).toHaveJSProperty('naturalWidth', 1)
  await expect(posted).toHaveJSProperty('naturalWidth', 1)
  const view = editor.getByRole('button', { name: 'View photo' })
  await view.press('Enter')
  const preview = page.getByRole('dialog', { name: 'Photo preview' })
  await expect(preview.locator('img')).toHaveAttribute('src', url)
  await page.keyboard.press('Escape')
  await expect(view).toBeFocused()
  await editor.getByRole('button', { name: 'Remove photo' }).click()
  await save.click()
  await expect(editor).not.toBeVisible()
  expect((await apiGet(request, path)).status()).toBe(404)
  expect((await apiGet(request, commentUrl)).status()).toBe(200)
  await open.click()
  await page.getByRole('button', { name: 'Delete comment' }).click()
  await page.getByRole('button', { name: 'Delete for everyone' }).click()
  await expect(posted).toHaveCount(0)
  await expect.poll(async () => (await apiGet(request, commentUrl)).status()).toBe(404)
})

test('the editor validates images, handles drop and paste, and reduces large files before upload', async ({
  page,
  initial,
  change,
  snapshot,
  request,
}) => {
  await change({ type: 'card.create', title: 'Gallery', listId: required(initial.lists[0]).id })
  await page.goto(`/b/${initial.board.id}`)
  await page.getByRole('button', { name: 'Gallery', exact: true }).click()
  const editor = page.getByRole('textbox', { name: 'Description' })
  const add = page.getByLabel('Add photo', { exact: true })
  await add.setInputFiles({ ...png, buffer: Buffer.from('not an image') })
  await expect(page.getByText(/could not be opened/)).toBeVisible()
  await add.setInputFiles(Array.from({ length: maxPhotos + 1 }, () => png))
  await expect(page.getByText(`Add up to ${maxPhotos} photos.`)).toBeVisible()
  const images = editor.locator('img[data-photo]')
  await expect(images).toHaveCount(0)
  const size = await editor.evaluate(async (node) => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 640
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Missing canvas')
    const data = ctx.createImageData(640, 640)
    for (let i = 0; i < data.data.length; i += 65536)
      crypto.getRandomValues(data.data.subarray(i, i + 65536))
    ctx.putImageData(data, 0, 0)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve))
    if (!blob) throw new Error('Missing image')
    const clipboardData = new DataTransfer()
    clipboardData.items.add(new File([blob], 'photo.png', { type: blob.type }))
    node.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
    )
    return blob.size
  })
  expect(size).toBeGreaterThan(maxPhotoBytes)
  await expect
    .poll(() => images.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0)
  await editor.evaluate(
    (node, bytes) => {
      const dataTransfer = new DataTransfer()
      dataTransfer.items.add(new File([new Uint8Array(bytes)], 'pixel.png', { type: 'image/png' }))
      node.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }))
    },
    [...png.buffer],
  )
  await expect(images).toHaveCount(2)
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(editor).not.toBeVisible()
  const card = required((await snapshot()).cards[0])
  const photos = photosIn(card.descriptionDoc)
  expect(photos).toHaveLength(2)
  const image = await apiGet(
    request,
    photoPath(initial.board.id, card.id, required(photos[0]).attrs.id),
  )
  expect(image.headers()['content-type']).toBe('image/webp')
  expect((await image.body()).byteLength).toBeLessThanOrEqual(maxPhotoBytes)
})

test('upload validation, scoped cache hits, revalidation and deletion protect the saved bytes', async ({
  initial,
  browser,
  url,
  request,
  change,
  snapshot,
  page,
}) => {
  const created = await change({
    type: 'card.create',
    title: 'Attachment',
    listId: required(initial.lists[0]).id,
  })
  if (created.change.kind !== 'card.put') throw new Error('Expected a card')
  const id = created.change.card.id
  const photo = newId()
  const path = photoPath(initial.board.id, id, photo)
  const description = {
    type: 'doc',
    content: [{ type: 'image', attrs: { id: photo, alt: 'Pixel' } }],
  }
  const command = (version: number) => ({
    type: 'card.update',
    id,
    version,
    fields: { description },
  })
  // One field named photos[] carries every file, and the file name is the photo
  // id the document references.
  const upload = (version: number, file = png, key: string = photo) =>
    apiPost(request, url, {
      multipart: {
        command: JSON.stringify(command(version)),
        'photos[]': { ...file, name: key },
      },
    })
  expect((await upload(1, { ...png, buffer: Buffer.alloc(32) })).status()).toBe(415)
  expect((await upload(1, { ...png, buffer: Buffer.alloc(maxPhotoBytes + 1) })).status()).toBe(413)
  expect((await upload(1, png, newId())).status()).toBe(400)
  expect((await apiPost(request, url, { data: command(1) })).status()).toBe(400)
  expect((await snapshot()).board.revision).toBe(1)
  expect((await apiGet(request, path)).status()).toBe(404)

  // The bytes decide the type. A part that mislabels itself is still stored as
  // what it is, and the read reports that type.
  expect((await upload(1, { ...png, mimeType: 'image/jpeg' })).status()).toBe(200)
  expect((await upload(2)).status()).toBe(409)
  const borrowed = { type: 'comment.create', cardId: id, body: description }
  expect((await apiPost(request, url, { data: borrowed })).status()).toBe(400)
  expect((await snapshot()).board.revision).toBe(2)
  // Storage owns the bytes. The private local driver issues signed URLs
  // on the API host, while the bucket serves them from its own origin.
  const hit = await apiGet(request, path, { maxRedirects: 0 })
  expect(hit.status()).toBe(302)
  expect(await hit.body()).toHaveLength(0)
  const link = required(hit.headers().location)
  expect(link).toMatch(/^https?:\/\//)
  const target = new URL(link)
  if (target.origin === new URL(apiURL).origin) {
    expect(target.pathname).toMatch(/^\/storage\/private\/.+\/photos\//)
    expect(target.searchParams.get('signature')).toBeTruthy()
    expect(Number(target.searchParams.get('expires'))).toBeGreaterThan(Date.now() / 1000)
  }
  // A signed link can be fetched without sending the session or CSRF token.
  const reader = await browser.newContext({ storageState: { cookies: [], origins: [] } })
  const served = await reader.request.get(link)
  expect(served.status()).toBe(200)
  expect(served.headers()['content-type']).toBe('image/png')
  expect(await served.body()).toEqual(png.buffer)
  await reader.close()

  const outsider = await browser.newContext({
    storageState: state('policyOwner'),
  })
  try {
    expect((await apiGet(outsider.request, path)).status()).toBe(404)
  } finally {
    await outsider.close()
  }
  expect((await apiGet(request, photoPath(newId(), id, photo))).status()).toBe(404)
  expect((await apiGet(request, photoPath(initial.board.id, newId(), photo))).status()).toBe(404)
  expect((await apiPost(request, url, { data: command(2) })).status()).toBe(200)
  expect((await apiGet(request, path, { maxRedirects: 0 })).status()).toBe(302)
  await change({ type: 'card.update', id, version: 3, fields: { description: '' } })
  expect((await apiGet(request, path)).status()).toBe(404)

  const replacement = Buffer.from(
    await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 2
      return canvas.toDataURL().split(',')[1] ?? ''
    }),
    'base64',
  )
  expect((await upload(4, { ...png, buffer: replacement })).status()).toBe(200)
  const fresh = await apiGet(request, path, { maxRedirects: 0 })
  const replaced = required(fresh.headers().location)
  expect(replaced).not.toBe(link)
  expect(await (await apiGet(request, replaced)).body()).toEqual(replacement)
  await change({ type: 'card.delete', id })
  expect((await apiGet(request, path)).status()).toBe(404)
})

test('cover drafts, replacements, preset changes and removal leave inline photos alone', async ({
  initial,
  page,
  change,
  snapshot,
  request,
  url,
}) => {
  const listId = required(initial.lists[0]).id
  await change({ type: 'card.create', listId, title: 'Summer plans' })
  await page.setViewportSize({ width: 360, height: 720 })
  await page.goto(`/b/${initial.board.id}`)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const open = button('Summer plans')
  const save = async () => {
    await button('Save changes').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    return required((await snapshot()).cards[0])
  }
  const upload = async () => {
    await button('Cover').click()
    await page.getByLabel('Upload cover photo').setInputFiles(png)
    await expect(page.getByRole('dialog').locator('img[src^="blob:"]').first()).toHaveJSProperty(
      'naturalWidth',
      1,
    )
  }
  await open.click()
  await upload()
  await page.getByLabel('Add photo', { exact: true }).setInputFiles(png)
  await expect(page.locator('img[data-photo]')).toHaveCount(1)
  const first = await save()
  const src = (id: string | null) =>
    photoPath(initial.board.id, first.id, required(id ?? undefined))
  const inline = src(required(photosIn(first.descriptionDoc)[0]).attrs.id)
  const cover = src(first.photoCover)
  expect(cover).not.toEqual(inline)
  expect((await apiGet(request, cover)).status()).toBe(200)
  expect((await apiGet(request, inline)).status()).toBe(200)
  const command = {
    type: 'card.update',
    id: first.id,
    version: first.version,
    fields: { photoCover: crypto.randomUUID() },
  }
  expect((await apiPost(request, url, { data: command })).status()).toBe(400)
  expect((await snapshot()).board.revision).toBe(2)
  await open.click()
  await upload()
  await button('Cancel').click()
  expect((await snapshot()).cards[0]).toEqual(first)
  await open.click()
  await upload()
  const second = await save()
  expect(second.photoCover).not.toBe(first.photoCover)
  expect((await apiGet(request, cover)).status()).toBe(404)
  expect((await apiGet(request, src(second.photoCover))).status()).toBe(200)
  await open.click()
  await button('Cover').click()
  await button('Choose tide cover').click()
  expect(await save()).toMatchObject({ cover: 'tide', photoCover: null })
  expect((await apiGet(request, src(second.photoCover))).status()).toBe(404)
  await open.click()
  await upload()
  const third = await save()
  expect(third.cover).toBeNull()
  await open.click()
  await button('Cover').click()
  await button('Remove cover').click()
  expect(await save()).toMatchObject({ cover: null, photoCover: null })
  expect((await apiGet(request, src(third.photoCover))).status()).toBe(404)
  expect((await apiGet(request, inline)).status()).toBe(200)
})
