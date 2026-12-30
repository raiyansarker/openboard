import { expect, test } from 'vitest'
import { editMentions, mentionQuery, trimChat, verifiedMentions } from '../src/domain/chat-mentions'

const hit = { memberId: 'a', start: 0, end: 6 }
test('mention suggestions start at a word boundary outside selected names', () => {
  expect(mentionQuery('Hi @Ma', 6, [])).toEqual({ start: 3, end: 6, query: 'ma' })
  expect(mentionQuery('me@foo', 6, [])).toBeUndefined()
  expect(mentionQuery('@me@foo', 7, [])?.query).toBe('me@foo')
  expect(mentionQuery('@Robin ', 7, [hit])).toBeUndefined()
  expect(mentionQuery('@Robin and @M', 13, [hit])?.query).toBe('m')
  expect(mentionQuery('@Robin @', 8, [hit])).toEqual({ start: 7, end: 8, query: '' })
})
test('edits move untouched mentions and remove edited ones', () => {
  const second = { memberId: 'b', start: 7, end: 13 }
  expect(editMentions('@Robin @Robin', '@Robin', 0, [hit, second])).toEqual([
    { ...hit, memberId: 'b' },
  ])
  expect(editMentions('@Robin', '@Rob', 4, [hit])).toEqual([])
  expect(editMentions('@Robin', '😀 @Robin', 3, [hit])).toEqual([{ ...hit, start: 3, end: 9 }])
  expect(trimChat('   @Robin ', [{ ...hit, start: 3, end: 9 }])).toEqual({
    text: '@Robin',
    mentions: [hit],
  })
})
test('only valid, non-overlapping mentions matching the current roster count', () => {
  const names = new Map([
    ['a', 'Robin'],
    ['b', 'Maya'],
  ])
  expect(
    verifiedMentions(
      '@Robin',
      [{ ...hit, memberId: 'unknown' }, { ...hit, memberId: 'b' }, { ...hit, end: 9 }, hit, hit],
      names,
    ),
  ).toEqual([hit])
})
