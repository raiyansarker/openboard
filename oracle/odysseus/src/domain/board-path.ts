// Sign-in may return to a board, one specific card or the board settings.
// Agamemnon mints ULIDs; the UUID shape stays so a link written before the move
// still resolves instead of being answered with the sign-in screen.
const ulid = '[0-7][0-9a-hjkmnp-tv-z]{25}'
const uuid = '[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}'
const key = `(?:${ulid}|${uuid})`
// The API lowercases URL parameters, so either letter case is a valid link.
const boardLink = new RegExp(
  `^/(?:b/${key}(?:/(?:settings|archive(?:[?]card=${key})?)|[?]card=${key}(?:&comments=true)?|[?]chat=true)?|shared/${key})$`,
  'i',
)
const cardKey = new RegExp(`^${key}$`, 'i')

export function linkedCard(value: unknown) {
  return typeof value === 'string' && cardKey.test(value) ? value : undefined
}

export function boardPath(value: unknown) {
  return typeof value === 'string' && boardLink.test(value) ? value : undefined
}
