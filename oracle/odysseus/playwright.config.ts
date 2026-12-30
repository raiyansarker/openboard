import { defineConfig } from '@playwright/test'

// The UI suite runs against the real app: Vite serves the client, and Agamemnon
// answers the API. Start the API yourself (`go run . serve` in oracle/agamemnon)
// or point E2E_API_URL at a running one.
const baseURL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:5173'
const apiURL = process.env.E2E_API_URL ?? 'http://127.0.0.1:8000'

// The Worker version created sessions directly in D1. Agamemnon issues them
// through the provider sign-in flow, so a session is captured once by hand and
// reused, rather than minted by the suite:
//
//   bunx playwright codegen --save-storage=tests/e2e/.auth/member.json http://127.0.0.1:5173
//
// Sign in, close the window, and the specs that expect a member run against that
// storage. Without the file they run signed out.
const storage = process.env.E2E_STORAGE_STATE ?? 'tests/e2e/.auth/member.json'

export default defineConfig({
  testDir: './tests/e2e',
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
