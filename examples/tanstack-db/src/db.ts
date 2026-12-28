import { BasicIndex, createCollection } from '@tanstack/db'
import { QueryClient } from '@tanstack/query-core'
import { queryCollectionOptions } from '@tanstack/query-db-collection'
import type { Api } from './api'
import type { NewTask, Project, Task, TaskPatch } from './domain'

/**
 * The data layer.
 *
 * Two collections replace what used to be a hand-written store plus a pile of
 * `useQuery` calls. Each collection owns one API resource, is fully typed, and
 * knows how to write itself back.
 *
 * `queryCollectionOptions` reuses TanStack Query underneath, so caching, dedupe
 * and refetching behave exactly as they already do — the difference is that
 * reads become collections you can join and mutate, not opaque cache entries.
 */

export type DataLayer = ReturnType<typeof createDataLayer>

/** Only send the fields that changed, so an optimistic write maps to a minimal PATCH. */
function patchFrom(original: Task, modified: Task): TaskPatch {
  const patch: TaskPatch = {}
  if (modified.title !== original.title) patch.title = modified.title
  if (modified.status !== original.status) patch.status = modified.status
  if (modified.priority !== original.priority) patch.priority = modified.priority
  return patch
}

export function createDataLayer(api: Api, queryClient = new QueryClient()) {
  const projects = createCollection(
    queryCollectionOptions<Project>({
      id: 'projects',
      queryKey: ['projects'],
      queryClient,
      queryFn: () => api.listProjects(),
      getKey: (project) => project.id,
    }),
  )

  const tasks = createCollection(
    queryCollectionOptions<Task>({
      id: 'tasks',
      queryKey: ['tasks'],
      queryClient,
      queryFn: () => api.listTasks(),
      getKey: (task) => task.id,
      // Required before `createIndex` below can build an index.
      defaultIndexType: BasicIndex,

      // Insert: the row is already in the collection optimistically. If this
      // rejects, TanStack DB rolls the row back out again and the transaction
      // lands in the `failed` state.
      onInsert: async ({ transaction, collection }) => {
        for (const mutation of transaction.mutations) {
          const task = mutation.modified as Task
          await api.createTask({
            id: task.id,
            projectId: task.projectId,
            title: task.title,
            status: task.status,
            priority: task.priority,
          } satisfies NewTask)
        }
        await collection.utils.refetch()
      },

      onUpdate: async ({ transaction, collection }) => {
        for (const mutation of transaction.mutations) {
          const patch = patchFrom(mutation.original as Task, mutation.modified as Task)
          if (Object.keys(patch).length) await api.updateTask(String(mutation.key), patch)
        }
        await collection.utils.refetch()
      },

      onDelete: async ({ transaction, collection }) => {
        for (const mutation of transaction.mutations) {
          await api.deleteTask(String(mutation.key))
        }
        await collection.utils.refetch()
      },
    }),
  )

  // Joins look up `projectId` on every re-run; without an index TanStack DB warns
  // and falls back to scanning the collection.
  tasks.createIndex((task) => task.projectId)

  return { api, queryClient, projects, tasks }
}
