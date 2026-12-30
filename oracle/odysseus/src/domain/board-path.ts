// Sign-in may return to a board, one specific card or the board settings.
const uuid = '[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}'
const boardLink = new RegExp(
  `^/(?:b/${uuid}(?:/settings|[?]card=${uuid}(?:&comments=true)?|[?]chat=true)?|shared/${uuid})$`,
  'i',
)
const cardKey = new RegExp(`^${uuid}$`, 'i')

export function linkedCard(value: unknown) {
  return typeof value === 'string' && cardKey.test(value) ? value : undefined
}

export function boardPath(value: unknown) {
  return typeof value === 'string' && boardLink.test(value) ? value : undefined
}
