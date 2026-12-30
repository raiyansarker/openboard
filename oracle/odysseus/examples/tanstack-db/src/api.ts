import type { NewTask, Project, Task, TaskPatch } from './domain'

/**
 * A fake REST backend standing in for the real API.
 *
 * It exists so the examples can be run and tested with no server, while still
 * behaving like one: every call is async, has latency, and can be told to fail.
 * That failure switch is what makes optimistic rollback demonstrable.
 */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export type Api = ReturnType<typeof createApi>

const latency = () => new Promise((resolve) => setTimeout(resolve, 5))

export function createApi(seed?: { projects?: Project[]; tasks?: Task[] }) {
  const projects = new Map<string, Project>()
  const tasks = new Map<string, Task>()
  const failures = new Map<string, ApiError>()

  for (const project of seed?.projects ?? []) projects.set(project.id, project)
  for (const task of seed?.tasks ?? []) tasks.set(task.id, task)

  function assertNoFailure(operation: string) {
    const failure = failures.get(operation)
    if (failure) throw failure
  }

  return {
    /** Make the next call of `operation` fail. Used by the rollback tests. */
    failNext(operation: string, error: ApiError) {
      failures.set(operation, error)
    },

    clearFailures() {
      failures.clear()
    },

    async listProjects(): Promise<Project[]> {
      await latency()
      assertNoFailure('listProjects')
      return [...projects.values()]
    },

    async listTasks(): Promise<Task[]> {
      await latency()
      assertNoFailure('listTasks')
      return [...tasks.values()]
    },

    async createTask(input: NewTask): Promise<Task> {
      await latency()
      assertNoFailure('createTask')
      const now = new Date().toISOString()
      const task: Task = {
        id: input.id,
        projectId: input.projectId,
        title: input.title,
        status: input.status ?? 'todo',
        priority: input.priority ?? 0,
        updatedAt: now,
      }
      tasks.set(task.id, task)
      return task
    },

    async updateTask(id: string, patch: TaskPatch): Promise<Task> {
      await latency()
      assertNoFailure('updateTask')
      const current = tasks.get(id)
      if (!current) throw new ApiError(404, 'Task not found.')
      const next: Task = { ...current, ...patch, updatedAt: new Date().toISOString() }
      tasks.set(id, next)
      return next
    },

    async deleteTask(id: string): Promise<void> {
      await latency()
      assertNoFailure('deleteTask')
      if (!tasks.delete(id)) throw new ApiError(404, 'Task not found.')
    },

    /**
     * A paginated search endpoint, for the on-demand sync example: the client
     * sends the subset it needs instead of the server sending everything.
     *
     * `filters` arrives already parsed from the live query's `where`. A real
     * endpoint would translate them to SQL; here they are accepted and ignored.
     */
    async searchTasks(options: {
      limit: number
      offset?: number
      filters?: readonly unknown[]
    }): Promise<Task[]> {
      await latency()
      assertNoFailure('searchTasks')
      const offset = options.offset ?? 0
      return [...tasks.values()]
        .sort((a, b) => b.priority - a.priority)
        .slice(offset, offset + options.limit)
    },

    /** Test helper: read straight from the "server" without going through a collection. */
    snapshot() {
      return { projects: [...projects.values()], tasks: [...tasks.values()] }
    },
  }
}

export const demoSeed = {
  projects: [
    { id: 'p1', name: 'Atlas', color: 'violet', createdAt: '2026-01-04T09:00:00.000Z' },
    { id: 'p2', name: 'Sonder', color: 'orange', createdAt: '2026-01-06T09:00:00.000Z' },
  ] satisfies Project[],
  tasks: [
    {
      id: 't1',
      projectId: 'p1',
      title: 'Draft the schema',
      status: 'done',
      priority: 2,
      updatedAt: '2026-01-05T09:00:00.000Z',
    },
    {
      id: 't2',
      projectId: 'p1',
      title: 'Wire the live query',
      status: 'doing',
      priority: 3,
      updatedAt: '2026-01-06T09:00:00.000Z',
    },
    {
      id: 't3',
      projectId: 'p2',
      title: 'Collect references',
      status: 'todo',
      priority: 1,
      updatedAt: '2026-01-07T09:00:00.000Z',
    },
  ] satisfies Task[],
}
