// Renders docs/how-it-works.pdf: a mostly-pictures explainer of the board.
// Usage: node scripts/how-it-works.mjs [--pngs]
import { chromium } from '@playwright/test'
import { mkdir } from 'node:fs/promises'

const pngs = process.argv.includes('--pngs')

const c = {
  ink: '#252523',
  muted: '#6f706e',
  line: '#dddcd4',
  accent: '#443968',
  accentSoft: '#ece8f7',
  green: '#479e75',
  greenSoft: '#e4f1ea',
  amber: '#b07808',
  amberSoft: '#fdf3dc',
  soft: '#f1f1ec',
  paper: '#fafaf6',
  white: '#ffffff',
}

const defs = `
<defs>
  <marker id="a" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
    <path d="M0 0 L10 5 L0 10 z" fill="${c.ink}"/>
  </marker>
  <marker id="aa" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
    <path d="M0 0 L10 5 L0 10 z" fill="${c.accent}"/>
  </marker>
  <marker id="ag" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
    <path d="M0 0 L10 5 L0 10 z" fill="${c.green}"/>
  </marker>
</defs>`

const label = (x, y, text, cls = 's', anchor = 'middle') =>
  `<text x="${x}" y="${y}" text-anchor="${anchor}" class="${cls}">${text}</text>`

const arrow = (x1, y1, x2, y2, marker = 'a', cls = 'wire') =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="${cls}" marker-end="url(#${marker})"/>`

// Frame: an outlined container whose title sits at the top, children drawn inside.
const frame = (x, y, w, h, title, fill = c.white, stroke = c.ink) => `
  <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>
  ${label(x + w / 2, y + 28, title, 't')}`

const chip = (x, y, w, text, h = 30) => `
  <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="7" fill="${c.soft}" stroke="${c.line}"/>
  ${label(x + w / 2, y + h / 2 + 4, text, 'chip')}`

// Card: centered title above a short list of lines.
const card = (x, y, w, h, title, lines = [], fill = c.white, stroke = c.ink) => {
  const step = 18
  const startY = y + h / 2 - (lines.length * step) / 2 + (lines.length ? -2 : 5)
  return `
  <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>
  ${label(x + w / 2, startY, title, 't')}
  ${lines.map((line, i) => label(x + w / 2, startY + step * (i + 1) + 2, line, 's')).join('')}`
}

const page = (n, title, kicker, caption, svg) => `
<section class="page" data-page="${n}">
  <header class="head">
    <span class="mark">▮▮▮</span>
    <span class="kicker">${kicker}</span>
    <h2>${title}</h2>
    <span class="num">${String(n).padStart(2, '0')}</span>
  </header>
  <p class="note">${caption}</p>
  <div class="art"><svg viewBox="0 0 1011 400">${defs}${svg}</svg></div>
</section>`

const pages = [
  page(
    1,
    'One board, one room, one truth',
    'topology',
    'reads go straight to D1 · every write goes through the board’s room',
    `${frame(40, 70, 190, 230, 'Browser')}
     ${chip(56, 108, 158, 'SSR page')}
     ${chip(56, 146, 158, 'HTTP API')}
     ${chip(56, 184, 158, 'WebSocket')}
     ${label(135, 244, 'local profile', 's')}
     ${arrow(234, 130, 330, 130)}${label(282, 120, 'command', 's')}
     ${arrow(330, 190, 234, 190, 'a', 'wire')}${label(282, 208, 'event', 's')}
     ${frame(334, 60, 240, 300, 'Worker · TanStack Start')}
     ${chip(350, 96, 208, 'validate + limits')}
     ${chip(350, 134, 208, 'reads: one D1 batch')}
     ${chip(350, 172, 208, 'writes: room RPC')}
     ${chip(350, 210, 208, 'photo cache')}
     ${chip(350, 248, 208, 'WebSocket upgrade')}
     ${arrow(578, 130, 660, 130, 'aa')}${label(619, 120, 'serialized', 's')}
     ${card(664, 90, 250, 100, 'BoardRoom', ['one per board', 'gate · log · sockets'], c.accentSoft, c.accent)}
     ${arrow(789, 194, 789, 250, 'aa')}
     ${card(664, 254, 250, 96, 'D1', ['boards · lists · cards', 'comments · photos'])}
     ${label(505, 388, 'D1 is the source of truth. The room is the ordering authority in front of it.', 's')}`
  ),
  page(
    2,
    'The write path',
    'one command, one revision',
    'the HTTP response and the socket frame race — applying is idempotent by revision',
    `${card(30, 110, 150, 84, 'POST command', ['one board'])}
     ${arrow(184, 152, 210, 152)}
     ${card(214, 100, 160, 104, 'parse', ['origin · 128 KiB', 'zod schema'])}
     ${arrow(378, 152, 404, 152, 'aa')}
     ${frame(408, 70, 200, 210, 'BoardRoom.apply', c.accentSoft, c.accent)}
     ${label(508, 150, 'blockConcurrencyWhile', 's')}
     ${label(508, 174, 'writes serialized per board', 's')}
     ${label(508, 198, 'one gate, no interleaving', 's')}
     ${arrow(612, 110, 648, 110, 'aa')}
     ${card(652, 76, 230, 68, 'mutate', ['positions + version'])}
     ${arrow(612, 196, 648, 196, 'aa')}
     ${card(652, 162, 230, 68, 'D1 batch', ['revision bump + rows, atomically'])}
     ${arrow(767, 148, 767, 158)}
     ${card(652, 248, 230, 68, 'replay log', ['newest 100 events'])}
     ${arrow(652, 282, 612, 282, 'aa', 'wire')}
     ${label(505, 344, 'the same change arrives twice — anything ≤ the local revision is ignored', 's')}
     ${label(505, 368, 'a failed batch never consumes a revision', 's')}`
  ),
  page(
    3,
    'Revisions, replay, refresh',
    'the only clock the client trusts',
    'joining happens under the write gate: no event slips between the check and the socket',
    `${label(30, 52, 'board.revision', 's', 'start')}
     ${Array.from({ length: 25 }, (_, i) => {
       const x = 60 + i * 37
       const inWindow = i >= 9
       return `<line x1="${x}" y1="96" x2="${x}" y2="126" stroke="${c.line}" stroke-width="2"/>
         <rect x="${x - 14}" y="70" width="28" height="22" rx="5" fill="${inWindow ? c.accentSoft : c.soft}" stroke="${inWindow ? c.accent : c.line}"/>
         ${label(x, 85, String(i), 'n')}`
     }).join('')}
     <rect x="${60 + 9 * 37 - 18}" y="62" width="${16 * 37 + 36}" height="76" rx="10" fill="none" stroke="${c.accent}" stroke-width="1.5" stroke-dasharray="5 4"/>
     ${label(60 + 9 * 37 - 14, 56, 'replay window · newest 100', 's2', 'start')}
     ${label(60 + 24 * 37 + 16, 158, 'now', 's', 'end')}
     ${card(40, 176, 290, 110, 'gap ≤ 100', ['contiguous rows only', 'replay, then ready'], c.greenSoft, c.green)}
     ${card(360, 176, 290, 110, 'gap > 100, or unknown', ['no safe history', 'refresh: read a snapshot'], c.amberSoft, c.amber)}
     ${card(680, 176, 290, 110, 'deleted', ['close the socket', 'status turns deleted'])}
     ${label(505, 336, 'a snapshot is one D1 batch: revision, lists and cards always agree', 's')}`
  ),
  page(
    4,
    'The client socket loop',
    'use-board.ts',
    'online · offline · pagehide · visibilitychange pause or resume the loop',
    `${card(30, 90, 170, 70, 'connecting', ['since = revision'], c.soft, c.line)}
     ${card(250, 90, 170, 70, 'live', ['replay or snapshot'], c.greenSoft, c.green)}
     ${arrow(204, 125, 244, 125, 'ag')}${label(224, 112, 'ready', 's')}
     ${card(30, 200, 170, 70, 'offline', ['backoff ≤ 15 s + jitter'], c.amberSoft, c.amber)}
     ${card(250, 200, 170, 70, 'deleted', ['404 or close 1000'])}
     ${arrow(115, 196, 115, 166, 'a', 'wire')}${label(105, 184, 'retry', 's', 'end')}
     ${arrow(252, 162, 200, 198, 'a', 'wire')}${label(236, 188, 'close', 's')}
     ${arrow(335, 162, 335, 196, 'a', 'wire')}${label(345, 184, 'gone', 's', 'start')}
     ${card(500, 74, 470, 84, 'ping every 20 s', ['auto-response keeps the room asleep, no wake per beat'], c.soft, c.line)}
     ${card(500, 176, 470, 84, 'silence > 50 s', ['drop the socket, reconnect from the held revision'], c.soft, c.line)}
     ${card(500, 278, 470, 84, 'every 3rd failure', ['re-read over HTTP: tells a deleted board from a bad network'], c.soft, c.line)}
     ${label(240, 360, 'an event at or below the local revision is ignored', 's')}`
  ),
  page(
    5,
    'Two locks, no lost edits',
    'conflicts',
    'unrelated edits stay independent: content, discussion and position move on separate counters',
    `${card(40, 90, 300, 200, 'cards.version', ['content lock', 'an edit sends the version it read', 'a mismatch returns 409', 'nothing is overwritten'], c.accentSoft, c.accent)}
     ${card(360, 90, 300, 200, 'cards.commentsRevision', ['discussion lock', 'commenting bumps only this', 'open editors stay valid', 'the thread moves freely'], c.greenSoft, c.green)}
     ${card(680, 90, 300, 200, 'card.move', ['position only', 'writes listId + position', 'version is untouched', 'a drag never discards', 'unsaved edits'])}
     ${label(505, 344, 'two counters, three kinds of edit, zero surprise overwrites', 's')}`
  ),
  page(
    6,
    'Photos, without stale bytes',
    'blobs and cache keys',
    'a reused upload id can never address a deleted photo’s bytes',
    `${card(24, 80, 160, 90, 'local blob', ['instant preview'])}
     ${arrow(188, 125, 214, 125)}
     ${card(218, 80, 180, 90, 'multipart save', ['only new, still referenced'])}
     ${arrow(402, 125, 428, 125, 'aa')}
     ${card(432, 80, 200, 90, 'D1 batch', ['document + bytes + revision'], c.accentSoft, c.accent)}
     ${arrow(636, 125, 662, 125, 'ag')}
     ${card(666, 80, 230, 90, 'Cache API', ['key = photo id + upload revision'], c.greenSoft, c.green)}
     ${card(24, 230, 440, 110, 'GET verifies ownership first', ['membership and revision are read from D1', 'then a cache hit, or a 304 on the ETag'])}
     ${card(494, 230, 402, 110, 'X-Photo-Cache', ['HIT skips the blob read', 'MISS fills the named cache']) }
     ${label(505, 366, 'deletion makes the old key unreachable, even in another data centre', 's')}`
  ),
]

const html = `<!doctype html>
<html><head><meta charset="utf-8"><style>
  @page { size: A4 landscape; margin: 0; }
  * { box-sizing: border-box; }
  body { margin: 0; background: ${c.paper}; color: ${c.ink};
    font-family: ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif; }
  .page { width: 1123px; height: 791px; padding: 44px 56px 0; position: relative; overflow: hidden; page-break-after: always; }
  .page:last-child { page-break-after: auto; }
  .head { display: flex; align-items: baseline; gap: 14px; border-bottom: 1.5px solid ${c.line}; padding-bottom: 12px; }
  .mark { color: ${c.accent}; letter-spacing: 2px; font-size: 15px; }
  .kicker { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; letter-spacing: .14em;
    text-transform: uppercase; color: ${c.muted}; }
  h2 { font-size: 26px; margin: 0; letter-spacing: -.02em; font-weight: 700; }
  .num { margin-left: auto; font-family: ui-monospace, monospace; font-size: 13px; color: ${c.muted}; }
  .note { margin: 14px 0 0; font-size: 13.5px; color: ${c.muted}; }
  .art { margin-top: 8px; display: flex; align-items: center; height: 610px; }
  .art svg { width: 100%; height: auto; display: block; }
  text.t { font-size: 15px; font-weight: 650; fill: ${c.ink}; }
  text.s { font-size: 12px; fill: ${c.muted}; }
  text.s2 { font-size: 12.5px; fill: ${c.accent}; }
  text.n { font-family: ui-monospace, monospace; font-size: 10.5px; fill: ${c.muted}; }
  text.cap { font-size: 13.5px; fill: ${c.muted}; }
  text.chip { font-size: 12px; font-weight: 550; fill: ${c.ink}; }
  .wire { stroke: ${c.ink}; stroke-width: 1.5; fill: none; }
</style></head><body>${pages.join('')}</body></html>`

await mkdir('docs', { recursive: true })
const browser = await chromium.launch()
const tab = await browser.newPage({ viewport: { width: 1123, height: 791 } })
await tab.setContent(html, { waitUntil: 'load' })

if (pngs) {
  const sections = await tab.locator('.page').all()
  for (const [i, section] of sections.entries()) {
    await section.screenshot({ path: `preview-${i + 1}.png` })
  }
}
await tab.pdf({ path: 'docs/how-it-works.pdf', format: 'A4', landscape: true, printBackground: true, margin: { top: '0', bottom: '0', left: '0', right: '0' } })
await browser.close()
console.log('docs/how-it-works.pdf written')
