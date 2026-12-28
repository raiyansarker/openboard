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

// One helper paints both the board itself and the swatches in settings, so the
// preview can never drift from the real surface.
export function boardSurface(pattern: BoardPattern, tone: BoardTone) {
  const backgroundImage =
    pattern === 'dots'
      ? `radial-gradient(circle, ${ink} 0.9px, transparent 1.2px)`
      : pattern === 'grid'
        ? `linear-gradient(to right, ${ink} 1px, transparent 1px), linear-gradient(to bottom, ${ink} 1px, transparent 1px)`
        : pattern === 'rules'
          ? `linear-gradient(to bottom, ${ink} 1px, transparent 1px)`
          : pattern === 'cross'
            ? `repeating-linear-gradient(45deg, ${ink} 0 1px, transparent 1px 15px), repeating-linear-gradient(-45deg, ${ink} 0 1px, transparent 1px 15px)`
            : undefined
  const backgroundSize =
    pattern === 'dots'
      ? '21px 21px'
      : pattern === 'grid'
        ? '26px 26px'
        : pattern === 'rules'
          ? '100% 26px'
          : undefined
  return { backgroundColor: toneColors[tone], backgroundImage, backgroundSize }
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
  return `/covers/${coverOf(board)}.svg`
}
