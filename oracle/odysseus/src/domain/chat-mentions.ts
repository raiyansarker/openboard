import type { ChatMention } from './model'

// Ranges use the same UTF-16 offsets as textarea.selectionStart and String.slice.
export function mentionQuery(text: string, caret: number, mentions: ChatMention[]) {
  const match = /(?:^|[\s([{])@([^@\s]+@[^@\s]*|[^@\n]{0,80})$/u.exec(text.slice(0, caret))
  if (!match) return
  const query = match[1] ?? ''
  const start = caret - query.length - 1
  if (mentions.some((hit) => hit.start <= start && start < hit.end)) return
  return { start, end: caret, query: query.toLowerCase() }
}

// Preserve selected identities across edits outside their text. Limiting the
// common prefix by the caret disambiguates deletion of repeated names.
export function editMentions(text: string, next: string, caret: number, mentions: ChatMention[]) {
  const delta = next.length - text.length
  let start = 0
  while (start < caret && start < text.length && text[start] === next[start]) start++
  let end = text.length
  while (end > start && end + delta > caret && text[end - 1] === next[end + delta - 1]) end--
  return mentions.flatMap((hit) => {
    if (hit.end <= start) return [hit]
    if (hit.start >= end) return [{ ...hit, start: hit.start + delta, end: hit.end + delta }]
    return []
  })
}

export function trimChat(text: string, mentions: ChatMention[]) {
  const offset = text.length - text.trimStart().length
  const trimmed = text.trim().slice(0, 500)
  return {
    text: trimmed,
    mentions: mentions.map(({ memberId, start, end }) => ({
      memberId,
      start: start - offset,
      end: end - offset,
    })),
  }
}

// A stale selection can still be sent as plain text. Only grant mention
// styling and unread indicators to current members with matching names.
export function verifiedMentions(
  text: string,
  mentions: ChatMention[],
  names: Map<string, string>,
) {
  let cursor = 0
  return mentions.filter(({ memberId, start, end }) => {
    const name = names.get(memberId)
    if (!name || start < cursor || end > text.length || end <= start) return false
    if (text.slice(start, end) !== '@' + name) return false
    cursor = end
    return true
  })
}
