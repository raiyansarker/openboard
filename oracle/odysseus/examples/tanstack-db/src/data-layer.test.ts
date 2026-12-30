import { describe, expect, it } from 'vitest'
import { ApiError, createApi, demoSeed } from './api'
import { createDataLayer, type DataLayer } from './db'
import { createDraftCollection, memoryStorage } from './persistence'
import { createProjectSummary, createTaskBoard } from './queries'

function setup() {
  const api = createApi(demoSeed)
  const layer = createDataLayer(api)
  return { api, layer }
}

async function load(layer: DataLayer) {
  await layer.projects.preload()
  await layer.tasks.preload()
}

describe('collections', () => {
  it('loads REST data into typed collections', async () => {
    const { layer } = setup()
    await load(layer)
    expect(layer.projects.size).toBe(2)
    expect(layer.tasks.size).toBe(3)
    expect(layer.tasks.get('t2')?.title).toBe('Wire the live query')
  })
})

describe('live queries', () => {
  it('joins two collections and re-runs when one of them changes', async () => {
    const { layer } = setup()
    await load(layer)

    const board = createTaskBoard(layer)
    await board.preload()

    expect(board.size).toBe(3)
    const wired = [...board.values()].find((row) => row.id === 't2')
    expect(wired?.projectName).toBe('Atlas')

    // A write to the source collection re-runs the query: no invalidation call.
    layer.tasks.update('t3', (draft) => {
      draft.priority = 99
    })
    const top = [...board.values()][0]
    expect(top?.id).toBe('t3')
  })

  it('aggregates counts per project across a join', async () => {
    const { layer } = setup()
    await load(layer)

    const summary = createProjectSummary(layer)
    await summary.preload()

    const rows = [...summary.values()]
    const atlas = rows.find((row) => row.projectId === 'p1')
    expect(atlas?.taskCount).toBe(2)
  })
})

describe('optimistic mutations', () => {
  it('applies the change immediately, then confirms it', async () => {
    const { api, layer } = setup()
    await load(layer)

    const tx = layer.tasks.update('t2', (draft) => {
      draft.status = 'done'
    })

    // Optimistic: visible before the server has replied.
    expect(layer.tasks.get('t2')?.status).toBe('done')

    await tx.when('settled')

    expect(layer.tasks.get('t2')?.status).toBe('done')
    expect(api.snapshot().tasks.find((t) => t.id === 't2')?.status).toBe('done')
  })

  it('rolls an optimistic update back when the server rejects it', async () => {
    const { api, layer } = setup()
    await load(layer)

    api.failNext('updateTask', new ApiError(409, 'This card was edited elsewhere.'))

    const tx = layer.tasks.update('t2', (draft) => {
      draft.status = 'done'
    })
    expect(layer.tasks.get('t2')?.status).toBe('done')

    await expect(tx.when('settled')).rejects.toThrow('This card was edited elsewhere.')

    // Rolled back to the value before the optimistic write.
    expect(layer.tasks.get('t2')?.status).toBe('doing')
    expect(api.snapshot().tasks.find((t) => t.id === 't2')?.status).toBe('doing')
  })

  it('rolls an optimistic insert back out when the server rejects it', async () => {
    const { api, layer } = setup()
    await load(layer)

    api.failNext('createTask', new ApiError(500, 'nope'))

    const tx = layer.tasks.insert({
      id: 't-new',
      projectId: 'p1',
      title: 'Optimistic row',
      status: 'todo',
      priority: 5,
      updatedAt: new Date().toISOString(),
    })
    expect(layer.tasks.get('t-new')).toBeTruthy()

    await expect(tx.when('settled')).rejects.toThrow('nope')

    expect(layer.tasks.get('t-new')).toBeUndefined()
    expect(api.snapshot().tasks.some((t) => t.id === 't-new')).toBe(false)
  })
})

describe('persistence', () => {
  it('persists a local collection through the injected storage', async () => {
    const storage = memoryStorage()
    const drafts = createDraftCollection(storage)
    await drafts.preload()

    drafts.insert({
      id: 'd1',
      projectId: 'p1',
      title: 'Write the migration guide',
      updatedAt: new Date().toISOString(),
    })

    await new Promise((resolve) => setTimeout(resolve, 20))

    const raw = Object.values(storage.dump())[0] ?? ''
    expect(raw).toContain('Write the migration guide')
  })
})
