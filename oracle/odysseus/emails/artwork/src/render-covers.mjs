// Renders the board covers to wide strips for the weekly digest email.
// 1088x192 is 2x of the 544x96 slot in the email, so the crop matches the
// preview exactly at any DPI. Usage: node render-covers.mjs
import { chromium } from 'playwright'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const repo = resolve(here, '../../..')
const outDir = resolve(here, '../covers')

const WIDTH = 1088
const HEIGHT = 192
const covers = ['tide', 'fold', 'orbit', 'bloom', 'summit', 'weave']

mkdirSync(outDir, { recursive: true })

const browser = await chromium.launch()

for (const name of covers) {
  const source = pathToFileURL(resolve(repo, `public/covers/${name}.svg`)).href
  const page = resolve(here, `.${name}.html`)
  writeFileSync(
    page,
    `<html><body style="margin:0"><img src="${source}" style="width:${WIDTH}px;height:${HEIGHT}px;object-fit:cover;display:block"></body></html>`,
  )
  const tab = await browser.newPage({
    viewport: { width: WIDTH, height: HEIGHT },
    deviceScaleFactor: 1,
  })
  await tab.goto(pathToFileURL(page).href)
  const loaded = await tab.evaluate(() => {
    const img = document.querySelector('img')
    return Boolean(img?.complete && img.naturalWidth > 0)
  })
  if (!loaded) throw new Error(`${name}.svg failed to load`)
  await tab.screenshot({ path: resolve(outDir, `${name}.png`) })
  await tab.close()
  rmSync(page, { force: true })
  console.log(`${name} -> covers/${name}.png`)
}

// Neutral strip used when a card has no cover, so another card's art never shows.
const neutral = resolve(here, '.neutral.html')
writeFileSync(
  neutral,
  `<html><body style="margin:0"><div style="width:${WIDTH}px;height:${HEIGHT}px;background:#efeaff"></div></body></html>`,
)
const tab = await browser.newPage({
  viewport: { width: WIDTH, height: HEIGHT },
  deviceScaleFactor: 1,
})
await tab.goto(pathToFileURL(neutral).href)
await tab.screenshot({ path: resolve(outDir, 'neutral.png') })
await tab.close()
rmSync(neutral, { force: true })
console.log('neutral -> covers/neutral.png')

await browser.close()
