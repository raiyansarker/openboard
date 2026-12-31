import { defineConfig } from '@playwright/test'

// The UI suite runs against the real app: Vite serves the client, and Agamemnon
// answers the API. Start the API yourself (`go run . serve` in oracle/agamemnon)
// or point E2E_API_URL at a running one.
// localhost, not 127.0.0.1: Vite listens on the loopback name, and the
// session cookie is SameSite=Lax, so the page and the API must agree on the host.
const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:5173'
const apiURL = process.env.E2E_API_URL ?? 'http://localhost:8000'

// Before any spec runs, global-setup seeds the fixture accounts and signs each
// one in through the local-only /api/dev/session route, writing a storage state
// per actor into tests/e2e/.auth. Set E2E_SKIP_SEED to reuse them.
//
// A spec that acts as someone else sets its own: test.use({ storageState: state('peer') }).
const storage = process.env.E2E_STORAGE_STATE ?? 'tests/e2e/.auth/member.json'

export default defineConfig({
  testDir: './tests/e2e',
  globalSetup: './tests/e2e/global-setup.ts',
  timeout: 35000,
  workers: 2,
  use: {
    baseURL,
    storageState: storage,
    viewport: { width: 1440, height: 900 },
    channel: process.env.PLAYWRIGHT_CHANNEL,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'bun run dev',
    // VITE_API_URL is what the browser uses, so the suite exercises the same
    // cross-origin path a developer does.
    env: { VITE_API_URL: apiURL },
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120000,
  },
})
