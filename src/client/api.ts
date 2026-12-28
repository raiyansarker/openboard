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

async function request<T>(path: string, body?: Command | CreateBoardInput): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api/boards${path}`, {
      cache: 'no-store',
      ...(body && {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    })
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
  boards: () => request<Board[]>(''),
  create: (input: CreateBoardInput) => request<Snapshot>('', input),
  read: (id: string) => request<Snapshot>(`/${id}`),
  change: (id: string, command: Command) => request<BoardEvent>(`/${id}`, command),
}

export function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Try again.'
}
