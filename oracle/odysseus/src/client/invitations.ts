import type { Delivery, GuestRole } from '../domain/guests'
import { teamPath } from './auth-client'
import { optional, request } from './http'

export function boardInbox() {
  return request<
    { id: string; organization: string; title: string; role: GuestRole; accepted: boolean }[]
  >('/api/shared')
}

export function organizationMail({ data }: { data: string }) {
  return optional(
    request<{ enabled: boolean; deliveries: { id: string; status: Delivery }[] }>(
      teamPath(data) + '/invitations/mail',
    ),
  )
}
