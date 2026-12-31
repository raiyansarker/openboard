# TanStack DB data layer

A runnable reference for modelling a REST API as typed TanStack DB collections:
cross-collection live queries, optimistic mutations with rollback, persistence,
and query-driven on-demand sync.

Self-contained — it does not touch the Open Board app. `src/api.ts` is a fake REST
backend with real latency and a failure switch, so optimistic rollback is
demonstrable in tests rather than by clicking around.

```bash
bun install
bun run test       # 7 tests
bun run typecheck
```

Pinned to `@tanstack/db@1.0.0-rc.1.10`, `@tanstack/query-db-collection@1.5.5`,
`@tanstack/offline-transactions@1.2.1`.

## The three steps

### 1. Collections first — do this before anything else

Keep your REST calls exactly as they are. Wrap each resource in a collection and
every `useQuery` in a component becomes a collection read.

```ts
const tasks = createCollection(
  queryCollectionOptions<Task>({
    id: 'tasks',
    queryKey: ['tasks'],
    queryClient, // reuse your existing TanStack Query cache
    queryFn: () => api.listTasks(),
    getKey: (task) => task.id,
  }),
)
```

`queryCollectionOptions` sits on TanStack Query, so caching, dedupe and retry
still work. What changes: the data is now a normalised, typed, _mutable_ store
instead of an opaque cache entry. This step alone is worth it — it removes
endpoint sprawl and lets components read the same rows without prop drilling.

Nothing here requires the backend to change.

### 2. Live queries — query across collections

```ts
const board = createLiveQueryCollection({
  query: (q) =>
    q
      .from({ task: tasks })
      .join({ project: projects }, ({ task, project }) => eq(project.id, task.projectId), 'inner')
      .select(({ task, project }) => ({ id: task.id, title: task.title, project: project.name }))
      .orderBy(({ task }) => task.priority, 'desc'),
})
```

In React, replace it with `useLiveQuery({ query })` — same builder, plus
`isLoading` / `status` / `isReady` flags.

A live query is derived state: no invalidation, no refetch, no dependency array.
Write to `tasks` and `board` re-runs. Aggregates work too:

```ts
.from({ project: projects })
.join({ task: tasks }, ({ project, task }) => eq(task.projectId, project.id), 'left')
.groupBy(({ project }) => [project.id, project.name])   // ← every non-aggregate field
.select(({ project, task }) => ({ projectId: project.id, projectName: project.name, taskCount: count(task?.id) }))
```

### 3. On-demand sync — when the backend supports it

Steps 1–2 load whole resources. That is the right default. When one resource
outgrows it, switch _that_ collection to on-demand and the live query's
predicates get pushed down:

```ts
queryCollectionOptions<Task>({
  id: 'task-search',
  queryClient,
  getKey: (task) => task.id,
  syncMode: 'on-demand',
  queryKey: (options) => ['task-search', options], // subset is part of cache identity
  queryFn: async (ctx) => {
    const { filters, limit } = parseLoadSubsetOptions(ctx.meta.loadSubsetOptions)
    return api.searchTasks({ limit: limit ?? 50, filters })
  },
})
```

TanStack DB tracks which subsets are loaded and asks only for missing ones. Your
components keep writing the same live queries — they just resolve against partial
data now.

For a custom transport (WebSocket, SSE) the equivalent is a `sync` option that
returns `{ loadSubset }`, paired with `syncMode: 'on-demand'`.

## Optimistic mutations and rollback

Every `insert` / `update` / `delete` applies instantly, then persists:

```ts
const tx = tasks.update('t2', (draft) => {
  draft.status = 'done'
})
// 'done' is already visible here, before the network
await tx.when('settled')
```

If the handler throws, **rollback is automatic** — from the docs: _"If the handler
throws an error during persistence, the optimistic state is automatically rolled
back."_ The transaction moves to `failed`, and `when('settled')` rejects with the
original error.

Two consequences worth knowing:

- **No automatic retry.** _"TanStack DB does not automatically retry failed
  mutations… This is by design."_ Retry is your policy, or `@tanstack/offline-transactions`'.
- **Transient vs permanent is a distinction of the outbox**, not of core handlers.
  There, a temporary error is retried and `throw new NonRetriableError(...)` marks
  a permanent failure that rolls back.

`src/data-layer.test.ts` covers both directions: the optimistic value is asserted
_inside_ the transaction, and the reverted value after it settles.

## Persistence — two different things

| Need                                                               | Mechanism                                                                                         |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| Local state the server does not own (drafts, filters, preferences) | `localStorageCollectionOptions` / `indexedDBCollectionOptions` alongside `queryCollectionOptions` |
| Local durability for a _synced_ collection                         | `persistedCollectionOptions(...)` wrapping the sync layer                                         |

`persistence.ts` uses the first, with an injectable `StorageApi` so tests need no
browser. The second needs a runtime package (`@tanstack/browser-db-sqlite-persistence`)
and is not wired up here.

For an offline write queue, `@tanstack/offline-transactions` supplies a durable
outbox (`startOfflineExecutor`, `createOfflineAction`) attached through a
`collections` registry plus `mutationFns`. Also not wired up here — it needs a real
server to be meaningful.

## Gotchas found while building this

- `groupBy` rejects a select that mixes an aggregate with a field that is not
  grouped. Group on `[project.id, project.name]`, not just the id.
- Joins warn and fall back to a scan without an index. Needs **both**
  `defaultIndexType: BasicIndex` on the collection _and_ `createIndex(...)`.
- `parseLoadSubsetOptions` returns `{ filters, sorts, limit }` — not `where`/`offset`.
- An optimistic insert needs a client-generated key, or the server-assigned id
  will not match the optimistic row.
- `collection.preload()` is required before reading in a non-React context;
  without it collections are empty in tests.

## File map

| File                     | What it shows                                                   |
| ------------------------ | --------------------------------------------------------------- |
| `src/domain.ts`          | The API's types — the source of truth for every collection      |
| `src/api.ts`             | Fake REST backend with latency and failure injection            |
| `src/db.ts`              | Typed collections + optimistic `onInsert`/`onUpdate`/`onDelete` |
| `src/queries.ts`         | Cross-collection join and a grouped aggregate                   |
| `src/persistence.ts`     | `localStorageCollectionOptions` with injectable storage         |
| `src/on-demand.ts`       | `syncMode: 'on-demand'` with `loadSubsetOptions` push-down      |
| `src/data-layer.test.ts` | Rollback in both directions, joins, aggregate, persistence      |

## What this says about migrating Open Board

The board already is server-authoritative with revision-ordered deltas, which is
the shape TanStack DB expects. A migration would replace `use-board.ts` (175),
`sync.ts` (40) and `api.ts` (47) with collections, and keep the command API and its
revision-ordered events untouched. The open design question is unchanged: what to do
when a queued write replays into a `409`.
