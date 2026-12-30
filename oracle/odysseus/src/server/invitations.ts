import { ApiError, request } from '../client/http'
import type { Delivery } from '../domain/guests'

type Received = {
  id: string
  title: string
  organization: string
  role: string
  accepted: boolean
}
type DeliveryRow = { id: string; status: Delivery | null }

// Board invitations the signed-in account can still act on. An unverified
// address sees nothing, which the API already enforces, so an empty list is the
// honest answer rather than an error the caller has to special-case.
export const boardInbox = () => request<Received[]>('/api/shared')

// Organization settings can target an inactive team, so the API rechecks that
// team's membership before revealing delivery state. A viewer without
// invitation rights gets nothing rather than a partial answer.
export async function organizationMail({ data }: { data: string }) {
  try {
    return await request<{ enabled: boolean; deliveries: DeliveryRow[] }>(
      '/api/organizations/' + encodeURIComponent(data) + '/invitations/mail',
    )
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return null
    throw error
  }
}
