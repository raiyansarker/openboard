import { env } from 'cloudflare:workers'
import { createServerFn } from '@tanstack/react-start'
import { desc } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { loadBoard } from '../db/boards'
import { boards } from '../db/schema'
import { id } from '../domain/commands'

export const recentBoardId = createServerFn({ method: 'GET' }).handler(async () => {
  const row = await drizzle(env.DB)
    .select({ id: boards.id })
    .from(boards)
    .orderBy(desc(boards.updatedAt), desc(boards.id))
    .limit(1)
    .get()
  return row?.id ?? null
})

export const boardSnapshot = createServerFn({ method: 'GET' })
  .validator((boardId: string) => boardId)
  .handler(({ data }) => (id.safeParse(data).success ? loadBoard(drizzle(env.DB), data) : null))
