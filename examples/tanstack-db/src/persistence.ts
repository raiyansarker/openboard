import { createCollection, localStorageCollectionOptions, type StorageApi } from '@tanstack/db'

/**
 * Persistence.
 *
 * `localStorageCollectionOptions` (like `indexedDBCollectionOptions`) is a
 * storage-backed collection creator shipped in `@tanstack/db`: it is a separate
 * options creator, not a flag on `queryCollectionOptions`.
 *
 * This is the right tool for state the server does not own — drafts, filters,
 * "last board opened". Durable offline support for the *synced* collections is a
 * different mechanism: `persistedCollectionOptions(...)` over the sync layer.
 */

export type Draft = {
  id: string
  projectId: string
  title: string
  updatedAt: string
}

export const draftsKey = 'openboard.tanstack-db.drafts'

export function createDraftCollection(storage?: StorageApi) {
  return createCollection(
    localStorageCollectionOptions<Draft>({
      id: 'drafts',
      storageKey: draftsKey,
      getKey: (draft) => draft.id,
      // `storage` is injectable, which is what lets the tests run without a browser.
      ...(storage ? { storage } : {}),
    }),
  )
}

/** A tiny in-memory StorageApi for tests and non-browser runtimes. */
export function memoryStorage(seed: Record<string, string> = {}): StorageApi & {
  dump: () => Record<string, string>
} {
  const map = new Map(Object.entries(seed))
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
    dump: () => Object.fromEntries(map),
  }
}
