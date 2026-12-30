import type { Command, CreateBoardInput } from '../domain/commands'
import type { GuestChange, GuestDirectory, GuestRequest } from '../domain/guests'
import type { Board, BoardEvent, CommentPage, Snapshot } from '../domain/model'

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export type PhotoFiles = { id: string; file: File }[]

async function request<T>(
  path: string,
  body?: Command | CreateBoardInput | GuestChange | GuestRequest,
  { files, organizationId }: { files?: PhotoFiles; organizationId?: string } = {},
): Promise<T> {
  let response: Response
  try {
    const headers = new Headers()
    if (organizationId) headers.set('X-OpenBoard-Organization', organizationId)
    const init: RequestInit = { cache: 'no-store', headers }
    if (body && files?.length) {
      // Multipart: the browser sets the boundary, so no Content-Type here.
      const form = new FormData()
      form.set('command', JSON.stringify(body))
      for (const photo of files) form.set(photo.id, photo.file)
      response = await fetch(path, { ...init, method: 'POST', body: form })
    } else if (body) {
      headers.set('Content-Type', 'application/json')
      response = await fetch(path, {
        ...init,
        method: 'POST',
        body: JSON.stringify(body),
      })
    } else {
      response = await fetch(path, init)
    }
  } catch {
    throw new ApiError(0, 'Connection lost. Check your network and try again.')
  }
  if (!response.ok) {
    const result = (await response.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(response.status, result?.error ?? 'Couldn’t reach OpenBoard. Try again.')
  }
  return (await response.json()) as T
}

export const api = {
  comments: (boardId: string, cardId: string, before?: number) =>
    request<CommentPage>(
      `/api/boards/${boardId}/cards/${cardId}/comments${before ? `?before=${before}` : ''}`,
    ),
  boards: (organizationId: string) =>
    request<Board[]>('/api/boards', undefined, { organizationId }),
  create: (input: CreateBoardInput, organizationId: string) =>
    request<Snapshot>('/api/boards', input, { organizationId }),
  read: (id: string) => request<Snapshot>(`/api/boards/${id}`),
  change: (id: string, command: Command, files?: PhotoFiles) =>
    request<BoardEvent>(`/api/boards/${id}`, command, { files }),
  guests: (boardId: string) => request<GuestDirectory>(`/api/boards/${boardId}/guests`),
  manageGuest: (boardId: string, input: GuestChange) =>
    request<{ mail?: 'queued' | 'disabled' | 'limited' | 'failed' }>(
      `/api/boards/${boardId}/guests`,
      input,
    ),
  respondToBoard: (key: string, input: GuestRequest) =>
    request<{ ok: true }>(`/api/shared/${key}`, input),
}

export function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Try again.'
}
