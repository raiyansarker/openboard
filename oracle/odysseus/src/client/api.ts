import type { Command, CreateBoardInput } from '../domain/commands'
import type { GuestChange, GuestDirectory, GuestRequest } from '../domain/guests'
import type { Board, BoardEvent, CommentPage, Snapshot } from '../domain/model'
import { type PhotoFiles, request } from './http'

export { ApiError, type PhotoFiles } from './http'

export const api = {
  comments: (boardId: string, cardId: string, before?: number) =>
    request<CommentPage>(
      `/api/boards/${boardId}/cards/${cardId}/comments${before ? `?before=${before}` : ''}`,
    ),
  boards: (organizationId: string) =>
    request<Board[]>('/api/boards', undefined, { organizationId }),
  create: (input: CreateBoardInput, organizationId: string) =>
    request<Snapshot>('/api/boards', input, { organizationId }),
  createInOrganization: (input: CreateBoardInput, organizationId: string) =>
    request<Snapshot>(`/api/organizations/${organizationId}/boards`, input),
  read: (id: string) => request<Snapshot>(`/api/boards/${id}`),
  change: (id: string, command: Command, files?: PhotoFiles) =>
    request<BoardEvent>(`/api/boards/${id}`, command, { files }),
  sharing: (boardId: string) =>
    request<{ publicKey: string | null }>(`/api/boards/${boardId}/sharing`),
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
