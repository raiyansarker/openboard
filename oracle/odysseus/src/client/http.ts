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
  let response: Response
  try {
    response = await fetch(path, {
      method,
      headers,
      cache: 'no-store',
      credentials: 'same-origin',
      body: body instanceof FormData ? body : JSON.stringify(body),
    })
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
