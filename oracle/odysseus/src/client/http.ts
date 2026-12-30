// The API origin. Empty in a deployment, where Agamemnon serves the built SPA
// and every request is same-origin. VITE_API_URL names another origin in
// development, so the dev server answers the page and never proxies /api: what
// the browser does in development is what it does in production, and CORS,
// cookies and redirects are exercised the whole time.
const configured = (import.meta.env.VITE_API_URL ?? '').trim().replace(/\/+$/, '')
export const apiOrigin = configured

// The dev server has no /api proxy, so an unset VITE_API_URL sends every call
// back to the dev server, which answers "Only HTML requests are supported here"
// with a 406. That reads like a broken board, so name the missing setting.
if (import.meta.env.DEV && !configured) {
  console.error(
    '[OpenBoard] VITE_API_URL is empty, so the app is calling its own dev server instead of Agamemnon. Copy oracle/odysseus/.env.example to .env, then restart the dev server.',
  )
}

// apiUrl places a path on the API origin.
export function apiUrl(path: string) {
  return apiOrigin + path
}

// socketUrl builds a WebSocket URL for path on the API origin, keeping any
// query the caller set.
export function socketUrl(path: string, query: Record<string, string> = {}) {
  const url = new URL(apiUrl(path), window.location.href)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value)
  return url
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message)
  }
}

function csrfToken() {
  const prefix = 'XSRF-TOKEN='
  const cookie = document.cookie.split('; ').find((item) => item.startsWith(prefix))
  return decodeURIComponent(cookie?.slice(prefix.length) ?? '')
}

let initializing: Promise<void> | undefined

export async function request<T = void>(
  path: string,
  body?: object,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = body ? 'POST' : 'GET',
): Promise<T> {
  const headers = new Headers({ Accept: 'application/json' })
  if (method !== 'GET') {
    if (!navigator.onLine) throw new ApiError(0, 'You’re offline. Reconnect and try again.')
    if (!csrfToken()) {
      initializing ??= request('/api/csrf-cookie').finally(() => {
        initializing = undefined
      })
      await initializing
    }
    headers.set('X-XSRF-TOKEN', csrfToken())
  }
  if (body && !(body instanceof FormData)) headers.set('Content-Type', 'application/json')
  const init: RequestInit = {
    method,
    headers,
    cache: 'no-store',
    // Cookies travel to another origin too, which is how a dev server on its
    // own port keeps the session it was given.
    credentials: 'include',
  }
  // A GET carries no body at all, rather than an explicit undefined one.
  if (body !== undefined) init.body = body instanceof FormData ? body : JSON.stringify(body)
  let response: Response
  try {
    response = await fetch(apiUrl(path), init)
  } catch {
    throw new ApiError(0, 'Connection lost. Check your network and try again.')
  }
  if (!response.ok) {
    const result = await response.json().catch(() => null)
    const message = result?.error ?? result?.message
    throw new ApiError(
      response.status,
      typeof message === 'string' && response.status < 500
        ? message
        : 'Couldn’t reach OpenBoard. Try again.',
      result?.code,
    )
  }
  return response.status === 204 ? (undefined as T) : response.json()
}

// Deduplicate simultaneous reads without keeping personal data across navigations.
export function singleFlight<T>(read: () => Promise<T>) {
  let current: Promise<T> | undefined
  return () =>
    (current ??= read().finally(() => {
      current = undefined
    }))
}

export async function optional<T>(read: Promise<T>) {
  try {
    return await read
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null
    throw error
  }
}
