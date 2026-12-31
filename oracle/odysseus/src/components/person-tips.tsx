import {
  createHoverCardController,
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
  type HoverCardController,
} from '@ui-sdk/react/hover-card'
import { createContext, useContext, useState, type ReactElement, type ReactNode } from 'react'
import { useWorkspace } from '../client/workspace'
import { avatarColor, type ListColor, listPalette } from '../domain/model'
import { Avatar } from './workspace-menus'

const roleNames: Record<string, string> = { owner: 'Owner', admin: 'Admin', member: 'Member' }

function roleLabel(role: string | undefined) {
  const names = (role ?? '')
    .split(',')
    .map((part) => roleNames[part])
    .filter(Boolean)
  return names.join(' · ')
}

// Whose avatar was hovered. The name travels with it so a comment keeps the
// name it was written under, even after the roster drops that member.
export type PersonTip = { memberId: string; name?: string; color?: ListColor }

const tips = createContext<HoverCardController<PersonTip> | undefined>(undefined)

// One card serves every member avatar on a board. Moving between two avatars
// moves the same card instead of closing one and opening another.
export function PersonTips({ children }: { children: ReactNode }) {
  const [controller] = useState(() => createHoverCardController<PersonTip>())
  return (
    <tips.Provider value={controller}>
      {children}
      <HoverCard controller={controller}>
        <HoverCardContent<PersonTip>
          side="bottom"
          align="center"
          sideOffset={8}
          className="popup-surface z-50 w-60 rounded-2xl bg-charcoal p-3 text-white shadow-panel ring-1 ring-inset ring-white/10"
        >
          {(state) => (state.payload ? <PersonTipCard tip={state.payload} /> : null)}
        </HoverCardContent>
      </HoverCard>
    </tips.Provider>
  )
}

// Renders the avatar itself as the trigger. Outside a board there is no card to
// open, so the avatar stays as it was.
export function PersonTipTrigger({ tip, render }: { tip: PersonTip; render: ReactElement }) {
  const controller = useContext(tips)
  if (!controller) return render
  return <HoverCardTrigger controller={controller} payload={tip} render={render} />
}

function PersonTipCard({ tip }: { tip: PersonTip }) {
  const { viewer, roster } = useWorkspace()
  const record = roster.members?.get(tip.memberId)
  const self = tip.memberId === viewer.id
  // A mention carries the name it was written with. Otherwise the roster
  // answers, including for a member it has already dropped.
  const name = tip.name ?? roster.name(tip.memberId)
  const role = roleLabel(record?.role)
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Avatar
        name={name}
        image={record?.image}
        className="size-10"
        style={{ backgroundColor: listPalette[tip.color ?? avatarColor(tip.memberId)] }}
      />
      <div className="min-w-0">
        <p className="truncate text-[13px] font-semibold" title={name}>
          {name}
          {self && <span className="ml-1.5 font-normal text-white/70">(you)</span>}
        </p>
        {role && <p className="text-xs text-white/70">{role}</p>}
        {record?.email && (
          <p className="wrap-anywhere text-xs text-white/70" title={record.email}>
            {record.email}
          </p>
        )}
      </div>
    </div>
  )
}
