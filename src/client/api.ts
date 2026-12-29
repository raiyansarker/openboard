import type { Command, CreateBoardInput } from '../domain/commands'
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
  body?: Command | CreateBoardInput,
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
      response = await fetch(`/api/boards${path}`, { ...init, method: 'POST', body: form })
    } else if (body) {
      headers.set('Content-Type', 'application/json')
      response = await fetch(`/api/boards${path}`, {
        ...init,
        method: 'POST',
        body: JSON.stringify(body),
      })
    } else {
      response = await fetch(`/api/boards${path}`, init)
    }
  } catch {
    throw new ApiError(0, 'Connection lost. Check your network and try again.')
  }
  if (!response.ok) {
    const result = await response.json<{ error?: string }>().catch(() => null)
    throw new ApiError(response.status, result?.error ?? 'Couldn’t reach OpenBoard. Try again.')
  }
  return response.json<T>()
}

export const api = {
  comments: (boardId: string, cardId: string, before?: number) =>
    request<CommentPage>(
      `/${boardId}/cards/${cardId}/comments${before ? `?before=${before}` : ''}`,
    ),
  boards: (organizationId: string) => request<Board[]>('', undefined, { organizationId }),
  create: (input: CreateBoardInput, organizationId: string) =>
    request<Snapshot>('', input, { organizationId }),
  read: (id: string) => request<Snapshot>(`/${id}`),
  change: (id: string, command: Command, files?: PhotoFiles) =>
    request<BoardEvent>(`/${id}`, command, { files }),
}

export function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Try again.'
}
