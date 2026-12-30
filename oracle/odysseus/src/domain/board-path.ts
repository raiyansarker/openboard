// Sign-in may return to a board, one specific card or the board settings.
const ulid = '[0-7][0-9a-hjkmnp-tv-z]{25}'
const boardLink = new RegExp(
  `^/(?:b/${ulid}(?:/settings|[?]card=${ulid}(?:&comments=true)?|[?]chat=true)?|shared/${ulid})$`,
  'i',
)
const cardKey = new RegExp(`^${ulid}$`, 'i')

export function linkedCard(value: unknown) {
  return typeof value === 'string' && cardKey.test(value) ? value.toLowerCase() : undefined
}

export function boardPath(value: unknown) {
  return typeof value === 'string' && boardLink.test(value) ? value : undefined
}
