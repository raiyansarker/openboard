import { request } from './http'

type Grant = {
  publisher?: string
  id: string
  client: string
  boardId: string
  title: string
  scope: string
  expiresAt: number
  lastUsedAt: number | null
}

type AgentChange = {
  boardId: string
  title: string
  revision: number
  client: string
  tool:
    | 'create_card'
    | 'update_card'
    | 'move_card'
    | 'claim_card'
    | 'assign_card'
    | 'post_comment'
    | 'post_handoff'
    | 'report_blocker'
  card: string | null
  createdAt: number
}

export type AssignmentRequest = {
  id: string
  grantId: string
  client: string
  publisher?: string
  organization: string
  boardId: string
  board: string
  cardId: string
  card: string
  version: number
  previousId: string | null
  previous: string
  assigneeId: string
  assignee: string
  expiresAt: number
}

export function decideAssignment(id: string, approve: boolean) {
  if (window.self !== window.top) throw new Error('Open the request in its own tab.')
  return request('/api/agents/assignments/' + encodeURIComponent(id), { approve })
}

type Directory = {
  assignments: AssignmentRequest[]
  changes: AgentChange[]
  serverUrl: string
  boards: { id: string; title: string }[]
  grants: Grant[]
}
type Consent = {
  boards: { id: string; title: string; organizationId: string; memberId: string }[]
  publisher?: string
  client: string
  scope: string
  redirectUri: string
}

export const agentDirectory = () => request<Directory>('/api/agents')
export const disconnectAgent = (id: string) =>
  request('/api/agents/' + encodeURIComponent(id), undefined, 'DELETE')

export async function agentRequest(search: string) {
  if (window.self !== window.top) throw new Error('Open the request in its own tab.')
  const query = search || sessionStorage.getItem('openboard.agent.request')
  if (!query?.startsWith('?')) throw new Error('Missing authorization request.')
  const path = '/api/agents/authorize' + query
  return { ...(await request<Consent>(path)), path }
}

export async function decideAgent(
  path: string,
  approve: boolean,
  organizationId: string | undefined,
  memberId: string | undefined,
  boardIds: string[],
  write: boolean,
  comment: boolean,
  assign: boolean,
) {
  const scope = [
    'board:read',
    write && 'board:write',
    comment && 'board:comment',
    assign && write && 'board:assign',
  ]
    .filter(Boolean)
    .join(' ')
  const { redirect } = await request<{ redirect: string }>(path, {
    approve,
    organizationId,
    memberId,
    ...(boardIds.length === 1 ? { boardId: boardIds[0] } : { boardIds }),
    scope,
  })
  sessionStorage.removeItem('openboard.agent.request')
  window.location.replace(redirect)
}
