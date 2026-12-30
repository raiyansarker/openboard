import { request } from './http'

type Grant = {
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
    | 'post_comment'
    | 'post_handoff'
    | 'report_blocker'
  card: string | null
  createdAt: number
}

type Directory = {
  changes: AgentChange[]
  serverUrl: string
  boards: { id: string; title: string }[]
  grants: Grant[]
}
type Consent = { client: string; scope: string; redirectUri: string }

export const agentDirectory = () => request<Directory>('/api/agents')
export const disconnectAgent = (id: string) =>
  request('/api/agents/' + encodeURIComponent(id), undefined, 'DELETE')

export async function agentRequest(search: string) {
  if (window.self !== window.top) throw new Error('Open the request in its own tab.')
  const query = search || sessionStorage.getItem('openboard.agent.request')
  if (!query?.startsWith('?')) throw new Error('Missing authorization request.')
  const path = '/api/agents/authorize' + query
  const [consent, { boards }] = await Promise.all([request<Consent>(path), agentDirectory()])
  return { ...consent, path, boards }
}

export async function decideAgent(
  path: string,
  approve: boolean,
  boardId: string,
  write: boolean,
  comment: boolean,
) {
  const scope = ['board:read', write && 'board:write', comment && 'board:comment']
    .filter(Boolean)
    .join(' ')
  const { redirect } = await request<{ redirect: string }>(path, { approve, boardId, scope })
  sessionStorage.removeItem('openboard.agent.request')
  window.location.replace(redirect)
}
