import { env } from 'cloudflare:workers'
import { getRequest } from '@tanstack/react-start/server'
import { and, eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { boards } from '../db/schema'
import { workspaceAccess } from './auth'

export async function currentWorkspace() {
  const access = await workspaceAccess(getRequest(), env)
  if (typeof access === 'string')
    throw new Response(null, { status: access === 'guest' ? 401 : 403 })
  return access
}

export async function canAccessBoard(boardId: string) {
  const { organizationId } = await currentWorkspace()
  return !!(await drizzle(env.DB)
    .select({ id: boards.id })
    .from(boards)
    .where(and(eq(boards.id, boardId), eq(boards.organizationId, organizationId)))
    .get())
}
