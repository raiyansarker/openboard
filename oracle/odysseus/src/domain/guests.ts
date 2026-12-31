import { z } from 'zod'
import { boardCommand, type Command, id } from './commands'

const role = z.enum(['viewer', 'editor'])
export type GuestRole = z.infer<typeof role>
export const guestChange = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('invite'),
    email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
    role,
  }),
  z.strictObject({ type: z.literal('role'), id, role }),
  z.strictObject({ type: z.literal('resend'), id }),
  z.strictObject({ type: z.literal('revoke'), id }),
])
export type GuestChange = z.input<typeof guestChange>

export const guestRequest = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('accept'), role }),
  z.strictObject({ type: z.literal('decline') }),
  z.strictObject({ type: z.literal('edit'), command: boardCommand }),
])
export type GuestRequest = z.input<typeof guestRequest>

// Deliberately separate from organization roles. An editor can contribute to
// lists and cards but cannot assign people, delete content or manage access.
export function canEditAsGuest(role: string, command: Command) {
  if (role !== 'editor') return false
  switch (command.type) {
    case 'list.create':
    case 'list.update':
    case 'card.move':
      return true
    case 'card.create':
      return command.assigneeId === undefined && command.assigneeIds === undefined
    case 'card.update':
      return Object.keys(command.fields).every((field) =>
        ['title', 'completed', 'dueDate', 'checklist'].includes(field),
      )
    default:
      return false
  }
}

export type Delivery = 'queued' | 'sent' | 'failed' | 'unknown'
export const deliveryLabel: Record<Delivery, string> = {
  queued: 'Sending email…',
  sent: 'Email sent',
  failed: 'Email failed',
  unknown: 'Email status unknown',
}
// Continue past the background execution window so a canceled Worker task
// doesn't leave the resend button permanently disabled.
export const deliveryPollDelays = [1000, 2000, 4000, 8000, 22000]
export type Guest = {
  id: string
  email: string
  role: GuestRole
  accepted: boolean
  expiresAt: number
  delivery: Delivery | null
}
export type GuestDirectory = { guests: Guest[]; mailEnabled: boolean }
