export type CompactLink = {
  start: number
  href: string
  site: 'GitHub' | 'YouTube'
  label: string
}

function identify(href: string) {
  if (!URL.canParse(href)) return
  const url = new URL(href)
  if (url.username || url.password || url.port) return
  const host = url.hostname.replace(/^www\./, '')
  const [first, second, kind, id] = url.pathname.split('/').slice(1)
  if (host === 'github.com') {
    let label = [first, second].filter(Boolean).join('/')
    if (kind === 'issues' && id && /^\d+$/.test(id)) label += ' #' + id
    if (kind === 'pull' && id && /^\d+$/.test(id)) label += ' PR #' + id
    if (kind === 'commit' && id) label += ' · ' + id.slice(0, 7)
    return { site: 'GitHub' as const, label }
  }
  if (!['youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be'].includes(host)) return
  const video =
    host === 'youtu.be'
      ? first
      : first === 'watch'
        ? url.searchParams.get('v')
        : ['shorts', 'live', 'embed'].includes(first ?? '')
          ? second
          : undefined
  const type = first === 'shorts' ? 'Short' : first === 'live' ? 'Live' : 'Video'
  const label =
    video && /^[\w-]+$/.test(video)
      ? type + ' · ' + video
      : first === 'playlist'
        ? 'Playlist'
        : first?.startsWith('@')
          ? first
          : ''
  return { site: 'YouTube' as const, label }
}

// Only standalone web URLs qualify. Keep sentence punctuation outside the link.
export function compactLinks(text: string): CompactLink[] {
  const links: CompactLink[] = []
  for (const match of text.matchAll(/(?<![^\s([<"'“])https?:\/\/[^\s<>"'“”]+/gi)) {
    let href = match[0].replace(/[.,!?;:\]}]+$/, '')
    if (href.endsWith(')') && !href.includes('(')) href = href.replace(/\)+$/, '')
    const details = identify(href)
    if (details) links.push({ start: match.index, href, ...details })
  }
  return links
}
