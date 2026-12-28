import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:8791'
const storage = '.wrangler/test-state'
export default defineConfig({
  testDir: './tests/e2e',
  timeout: 35000,
  workers: 2,
  use: {
    baseURL,
    viewport: { width: 1440, height: 900 },
    channel: process.env.PLAYWRIGHT_CHANNEL,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: [
      'npm run build',
      `wrangler d1 migrations apply DB --config wrangler.jsonc --local --persist-to ${storage}`,
      `wrangler dev --config dist/server/wrangler.json --local --port 8791 --inspector-port 0 --persist-to ${storage}`,
    ].join(' && '),
    env: { WRANGLER_HIDE_BANNER: 'true' },
    url: `${baseURL}/api/boards`,
    timeout: 120000,
  },
})
