import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // No browser here: the local collection is given an in-memory StorageApi.
    environment: 'node',
  },
})
