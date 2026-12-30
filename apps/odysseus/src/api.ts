export type Board = { id: string; title: string; revision: number }
export type Snapshot = {
  board: Board
  lists: { id: string; title: string }[]
  cards: { id: string; listId: string; title: string }[]
}

export class Unauthorized extends Error {}

export async function api<T = void>(
  path: string,
  body?: object,
  method = body ? 'POST' : 'GET',
): Promise<T> {
  const headers = new Headers({ Accept: 'application/json' })
  if (body) {
    const cookie = document.cookie.split('; ').find((item) => item.startsWith('XSRF-TOKEN='))
    headers.set('X-XSRF-TOKEN', decodeURIComponent(cookie?.slice('XSRF-TOKEN='.length) ?? ''))
    headers.set('Content-Type', 'application/json')
  }
  const response = await fetch('/api/' + path, {
    method,
    headers,
    body: JSON.stringify(body),
  })
  if (response.status === 401) throw new Unauthorized('Please sign in.')
  if (!response.ok) {
    const problem = await response.json().catch(() => ({}))
    throw new Error(problem.error || problem.message || 'Could not complete the request.')
  }
  return response.status === 204 ? (undefined as T) : response.json()
}
