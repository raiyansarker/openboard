/**
 * The shape of the API we are modelling.
 *
 * TanStack DB collections are typed, so these types are the single source of
 * truth for both the REST client and every live query.
 */

export type Project = {
  id: string
  name: string
  color: string
  createdAt: string
}

export type TaskStatus = 'todo' | 'doing' | 'done'

export type Task = {
  id: string
  projectId: string
  title: string
  status: TaskStatus
  priority: number
  updatedAt: string
}

export type NewTask = Pick<Task, 'id' | 'projectId' | 'title'> & {
  status?: TaskStatus
  priority?: number
}

export type TaskPatch = Partial<Pick<Task, 'title' | 'status' | 'priority'>>
