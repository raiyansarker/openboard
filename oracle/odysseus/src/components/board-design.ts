import type { CSSProperties } from 'react'
import { apiUrl } from '../client/http'
import {
  type Board,
  type BoardList,
  type BoardPattern,
  type BoardTone,
  type Cover,
  covers,
  listPalette,
} from '../domain/model'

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

export function listStyle(list: Pick<BoardList, 'color'>) {
  return { '--list-color': listPalette[list.color] } as CSSProperties
}

// CSS paints the first background on top. Overlay the pattern lightly on a
// picture, or use full ink on a plain paper swatch.
export function boardSurface(pattern: BoardPattern, tone: BoardTone, picture?: string) {
  const strength = !picture ? 0.16 : pattern === 'cross' ? 0.035 : 0.055
  const ink = `rgba(37, 37, 35, ${strength})`
  const images: string[] = []
  const sizes: string[] = []
  const positions: string[] = []
  const toneColor = toneColors[tone]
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
  if (picture) {
    const tint = `${toneColor}cc`
    images.push(`linear-gradient(${tint}, ${tint})`, `url(${picture})`)
    sizes.push('auto', 'cover')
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

export function pictureUrl(
  board: Pick<Board, 'id' | 'cover' | 'coverVersion'>,
  organizationId?: string,
) {
  // An upload wins over the preset, and its timestamp keeps the URL fresh.
  if (board.coverVersion) {
    const scope = organizationId ? `/api/organizations/${organizationId}` : '/api'
    return apiUrl(`${scope}/boards/${board.id}/cover?v=${board.coverVersion}`)
  }
  return `/covers/${coverOf(board)}.svg`
}
