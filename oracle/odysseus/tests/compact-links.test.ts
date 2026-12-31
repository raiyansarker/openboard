import { expect, it } from 'vitest'
import { compactLinks } from '../src/domain/compact-links'

it('keeps destinations and punctuation intact when shortening multiple references', () => {
  const issue = 'https://github.com/alpha/demo/issues/25#issuecomment-42'
  const video = 'https://youtu.be/abcdefghijk?t=90'
  expect(compactLinks(`See (${issue}), then ${video}.`)).toMatchObject([
    { href: issue, site: 'GitHub', label: 'alpha/demo #25' },
    { href: video, site: 'YouTube', label: 'Video · abcdefghijk' },
  ])
})
it('recognizes video and repository variants', () => {
  expect(
    compactLinks(
      'https://m.youtube.com/shorts/abc https://www.youtube.com/watch?v=xyz&list=foo https://github.com/a/b/pull/3/files',
    ).map((link) => link.label),
  ).toEqual(['Short · abc', 'Video · xyz', 'a/b PR #3'])
})
it('leaves unrelated URLs, credentials and lookalike hosts alone', () => {
  for (const url of [
    'https://example.com',
    'https://github.com.example.com/x',
    'https://github.com@other.org',
    'https://user@github.com',
    'https://notyoutube.com',
    'https://example.org/?next=https://github.com/a',
    'javascript:alert(1)',
    'https://github.com:8443/a',
  ]) {
    expect(compactLinks(url)).toEqual([])
  }
})
