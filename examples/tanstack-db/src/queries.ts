import { count, createLiveQueryCollection, eq } from '@tanstack/db'
import type { DataLayer } from './db'

/**
 * Live queries.
 *
 * The point of a live query is that it is derived state: you never invalidate it
 * and you never refetch it. It re-runs when any collection it reads changes,
 * whether that change came from this tab, another tab, or a server sync.
 *
 * These are created with `createLiveQueryCollection` so they can be exercised in
 * tests. Inside React, `useLiveQuery({ query })` from `@tanstack/react-db` takes
 * the same builder and adds the subscription plus `isLoading`/`status` flags.
 */

/** Tasks joined to their project, newest first — one query, two collections. */
export function createTaskBoard({ projects, tasks }: DataLayer) {
  return createLiveQueryCollection({
    query: (q) =>
      q
        .from({ task: tasks })
        .join({ project: projects }, ({ task, project }) => eq(project.id, task.projectId), 'inner')
        .select(({ task, project }) => ({
          id: task.id,
          title: task.title,
          status: task.status,
          priority: task.priority,
          projectName: project.name,
          projectColor: project.color,
        }))
        .orderBy(({ task }) => task.priority, 'desc'),
  })
}

/** Per-project task counts — a groupBy with an aggregate across two collections. */
export function createProjectSummary({ projects, tasks }: DataLayer) {
  return createLiveQueryCollection({
    query: (q) =>
      q
        .from({ project: projects })
        .join({ task: tasks }, ({ project, task }) => eq(task.projectId, project.id), 'left')
        // Every non-aggregate field in the select must also be grouped on.
        .groupBy(({ project }) => [project.id, project.name])
        .select(({ project, task }) => ({
          projectId: project.id,
          projectName: project.name,
          taskCount: count(task?.id),
        })),
  })
}
