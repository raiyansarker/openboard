import { describe, expect, it } from 'vitest'
import { boardPath, linkedCard } from '../src/domain/board-path'
import { id } from '../src/domain/ids'

// The shape the API really returns, taken from a local database.
const board = '01mb3yhtmh7n5a27rxxcaatjdp'
const card = '01mb3yhtmh7n5a27rxxcaatjdq'

describe('identifiers', () => {
  it('accepts the ULIDs Agamemnon mints, in either letter case', () => {
    expect(id.safeParse(board).success).toBe(true)
    expect(id.safeParse(board.toUpperCase()).success).toBe(true)
  })

  it('rejects the shapes a ULID cannot have', () => {
    expect(id.safeParse(board.slice(0, 25)).success).toBe(false)
    expect(id.safeParse('81mb3yhtmh7n5a27rxxcaatjdp').success).toBe(false)
    expect(id.safeParse('01mb3yhtmh7n5a27rxxcaatjdi').success).toBe(false)
  })

  it('keeps the UUIDs the browser mints for photos and checklist items', () => {
    expect(id.safeParse('0b5c1d3e-6f7a-4b8c-9d0e-1f2a3b4c5d6e').success).toBe(true)
  })
})

describe('board links a visitor may be sent back to', () => {
  it('accepts every board route the app serves', () => {
    expect(boardPath(`/b/${board}`)).toBe(`/b/${board}`)
    expect(boardPath(`/b/${board}/archive?card=${card}`)).toBe(`/b/${board}/archive?card=${card}`)
    expect(boardPath(`/b/${board}/archive`)).toBe(`/b/${board}/archive`)
    expect(boardPath(`/b/${board}/settings`)).toBe(`/b/${board}/settings`)
    expect(boardPath(`/b/${board}?card=${card}`)).toBe(`/b/${board}?card=${card}`)
    expect(boardPath(`/b/${board}?card=${card}&comments=true`)).toBe(
      `/b/${board}?card=${card}&comments=true`,
    )
    expect(boardPath(`/b/${board}?chat=true`)).toBe(`/b/${board}?chat=true`)
    expect(boardPath(`/shared/${board}`)).toBe(`/shared/${board}`)
  })

  it('refuses everything else, so a stray path cannot become a redirect', () => {
    expect(boardPath('/b/not-an-id')).toBeUndefined()
    expect(boardPath(`/b/${board}/cards`)).toBeUndefined()
    expect(boardPath(`/invitations/${board}`)).toBeUndefined()
    expect(boardPath('https://example.com/b/' + board)).toBeUndefined()
  })

  it('recognises the card a link opens', () => {
    expect(linkedCard(card)).toBe(card)
    expect(linkedCard('nope')).toBeUndefined()
  })
})
