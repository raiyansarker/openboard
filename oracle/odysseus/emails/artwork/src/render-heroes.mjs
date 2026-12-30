// Renders every email hero to emails/artwork/openboard-*.png.
//
// Each hero is 1088x360, which is 2x of the 544x180 slot in the emails. The
// shadow check re-renders with the decorative swirl hidden and fails when any
// ink touches the frame, because a clipped drop shadow is invisible in a
// thumbnail and obvious in an inbox. The swirl is excluded because it is meant
// to bleed off the edges, as in the original brand art.
//
// Usage: node render-heroes.mjs
import { chromium } from 'playwright'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const outDir = resolve(here, '..')

const HEROES = [
  ['welcome', 'openboard-welcome.png'],
  ['role', 'openboard-role-change.png'],
  ['due', 'openboard-due-date.png'],
  ['digest', 'openboard-weekly-digest.png'],
  ['card-assignment', 'openboard-card-assignment.png'],
  ['mention', 'openboard-mention.png'],
]

const WIDTH = 1088
const HEIGHT = 360
const SHADOW_PROBE = resolve(here, '.shadow-probe.png')

mkdirSync(outDir, { recursive: true })
const browser = await chromium.launch()

/** Counts pixels with real alpha on each border of a PNG, read through a canvas. */
async function borderInk(path) {
  const base64 = readFileSync(path).toString('base64')
  const page = await browser.newPage()
  await page.setContent('<html><body></body></html>')
  const ink = await page.evaluate(async (src) => {
    const img = new Image()
    img.src = src
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.width
    canvas.height = img.height
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0)
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const alpha = (x, y) => data[(y * canvas.width + x) * 4 + 3]
    let top = 0
    let bottom = 0
    let left = 0
    let right = 0
    for (let x = 0; x < canvas.width; x++) {
      if (alpha(x, 0) > 8) top++
      if (alpha(x, canvas.height - 1) > 8) bottom++
    }
    for (let y = 0; y < canvas.height; y++) {
      if (alpha(0, y) > 8) left++
      if (alpha(canvas.width - 1, y) > 8) right++
    }
    return { top, bottom, left, right }
  }, 'data:image/png;base64,' + base64)
  await page.close()
  return ink
}

for (const [rig, output] of HEROES) {
  const url = pathToFileURL(resolve(here, `${rig}.html`)).href
  const page = await browser.newPage({
    viewport: { width: WIDTH, height: HEIGHT },
    deviceScaleFactor: 1,
  })
  await page.goto(url)
  await page.waitForTimeout(300)

  const missing = await page.evaluate(() =>
    [...document.images]
      .filter((img) => !(img.complete && img.naturalWidth > 0))
      .map((img) => img.getAttribute('src')),
  )
  if (missing.length) throw new Error(`${rig}: images failed to load: ${missing.join(', ')}`)

  const target = resolve(outDir, output)
  await page.screenshot({ path: target, omitBackground: true })

  const hasSwirl = await page.evaluate(() => Boolean(document.querySelector('.swirl')))
  if (hasSwirl) {
    await page.evaluate(() => {
      document.querySelector('.swirl').style.display = 'none'
    })
    await page.screenshot({ path: SHADOW_PROBE, omitBackground: true })
    const ink = await borderInk(SHADOW_PROBE)
    const clipped = ink.top + ink.bottom + ink.left + ink.right
    if (clipped > 0) {
      throw new Error(
        `${rig}: content or shadow is clipped at the frame edge ${JSON.stringify(ink)}`,
      )
    }
  }

  await page.close()
  console.log(`${rig} -> ${output}${hasSwirl ? ' (no clipping)' : ''}`)
}

rmSync(SHADOW_PROBE, { force: true })
await browser.close()
