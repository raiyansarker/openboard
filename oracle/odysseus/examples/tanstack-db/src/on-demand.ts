import { createCollection } from '@tanstack/db'
import type { QueryClient } from '@tanstack/query-core'
import { parseLoadSubsetOptions, queryCollectionOptions } from '@tanstack/query-db-collection'
import type { Api } from './api'
import type { Task } from './domain'

/**
 * Step 3 of the migration: on-demand, query-driven sync.
 *
 * Steps 1–2 (`db.ts`) load whole resources eagerly. That is the right default:
 * an eager collection is one request and every live query reads from memory.
 *
 * Once a resource outgrows that — thousands of tasks, a search endpoint, a
 * paginated feed — you switch that one collection to `syncMode: 'on-demand'`.
 * The queries you write are then pushed down: the live query's `where`, `orderBy`
 * and `limit` reach `queryFn` as `ctx.meta.loadSubsetOptions`, and you forward
 * them to the server. TanStack DB tracks which subsets have been loaded and only
 * asks for the ones it is missing.
 *
 * Nothing above the collection changes: the same `createLiveQueryCollection`
 * calls now resolve against whatever subsets have arrived.
 */

export function createTaskSearchCollection(api: Api, queryClient: QueryClient) {
  return createCollection(
    queryCollectionOptions<Task>({
      id: 'task-search',
      queryClient,
      getKey: (task) => task.id,
      syncMode: 'on-demand',
      // The subset is part of the cache identity, so two different filters do not
      // overwrite each other.
      queryKey: (options) => ['task-search', options],
      queryFn: async (context) => {
        const { filters, limit } = parseLoadSubsetOptions(context.meta?.loadSubsetOptions as never)
        return api.searchTasks({ limit: limit ?? 50, offset: 0, filters })
      },
    }),
  )
}
