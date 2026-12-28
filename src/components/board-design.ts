import { type Board, type BoardPattern, type BoardTone, type Cover, covers } from '../domain/model'

// Paper tones are warm and cool greys plus two tints, chosen to keep the white
// cards and the charcoal chrome readable. No greens, by request.
export const toneColors: Record<BoardTone, string> = {
  paper: '#f7f6f3',
  sand: '#f7f0e3',
  blush: '#f9eef0',
  mist: '#eef2f6',
  sky: '#eaf1fb',
  lilac: '#f3eefb',
}

export const toneLabels: Record<BoardTone, string> = {
  paper: 'Paper',
  sand: 'Sand',
  blush: 'Blush',
  mist: 'Mist',
  sky: 'Sky',
  lilac: 'Lilac',
}

export const patternLabels: Record<BoardPattern, string> = {
  dots: 'Dots',
  grid: 'Grid',
  rules: 'Rules',
  cross: 'Cross',
  none: 'Plain',
}

const ink = 'rgba(37, 37, 35, 0.16)'

// One helper paints both the board itself and every swatch in settings, so a
// preview can never drift from the real surface. The picture goes into the same
// background stack as the pattern, under a translucent paper veil: that way it
// always fills the element edge to edge, however tall or wide the screen is,
// and no separate layer can be clipped or stacked away.
export function boardSurface(pattern: BoardPattern, tone: BoardTone, picture?: string, veil = 0.8) {
  const images: string[] = []
  const sizes: string[] = []
  const positions: string[] = []
  const toneColor = toneColors[tone]
  if (picture) {
    const tint = `${toneColor}${Math.round(Math.min(1, Math.max(0, veil)) * 255)
      .toString(16)
      .padStart(2, '0')}`
    images.push(`linear-gradient(${tint}, ${tint})`, `url(${picture})`)
    sizes.push('auto', 'cover')
    positions.push('center', 'center')
  }
  if (pattern === 'dots') {
    images.push(`radial-gradient(circle, ${ink} 0.9px, transparent 1.2px)`)
    sizes.push('21px 21px')
    positions.push('center')
  }
  if (pattern === 'grid') {
    images.push(
      `linear-gradient(to right, ${ink} 1px, transparent 1px)`,
      `linear-gradient(to bottom, ${ink} 1px, transparent 1px)`,
    )
    sizes.push('26px 26px', '26px 26px')
    positions.push('center', 'center')
  }
  if (pattern === 'rules') {
    images.push(`linear-gradient(to bottom, ${ink} 1px, transparent 1px)`)
    sizes.push('100% 26px')
    positions.push('center')
  }
  if (pattern === 'cross') {
    images.push(
      `repeating-linear-gradient(45deg, ${ink} 0 1px, transparent 1px 15px)`,
      `repeating-linear-gradient(-45deg, ${ink} 0 1px, transparent 1px 15px)`,
    )
    sizes.push('auto', 'auto')
    positions.push('center', 'center')
  }
  return {
    backgroundColor: toneColor,
    backgroundImage: images.length ? images.join(', ') : undefined,
    backgroundSize: sizes.length ? sizes.join(', ') : undefined,
    backgroundPosition: positions.length ? positions.join(', ') : undefined,
  }
}

// A board without a chosen picture still needs an identifier, so derive one from
// the id: the switcher and the board page agree without storing anything.
export function coverOf(board: { id: string; cover: Cover | null }): Cover {
  if (board.cover) return board.cover
  const slice = Number.parseInt(board.id.slice(-4), 16)
  return covers[Number.isFinite(slice) ? slice % covers.length : 0] ?? 'tide'
}

export const coverLabels: Record<Cover, string> = {
  fold: 'Fold',
  bloom: 'Bloom',
  orbit: 'Orbit',
  tide: 'Tide',
  summit: 'Summit',
  weave: 'Weave',
}

export function pictureUrl(board: Board) {
  // An upload wins over the preset, and its timestamp keeps the URL fresh.
  if (board.coverVersion) return `/api/boards/${board.id}/cover?v=${board.coverVersion}`
  return `/covers/${coverOf(board)}.svg`
}
