import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:8791'
const storage = '.wrangler/test-state'
export default defineConfig({
  testDir: './tests/e2e',
  timeout: 35000,
  workers: 2,
  use: {
    baseURL,
    storageState: `${storage}/member.json`,
    viewport: { width: 1440, height: 900 },
    channel: process.env.PLAYWRIGHT_CHANNEL,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: [
      'bun run build',
      `wrangler d1 migrations apply DB --config wrangler.jsonc --local --persist-to ${storage}`,
      'bun tests/e2e/setup-auth.ts',
      `wrangler d1 execute DB --config wrangler.jsonc --local --persist-to ${storage} --file ${storage}/sessions.sql`,
      // Never send mail from a fixture, even if the developer has a live key.
      `wrangler dev --config dist/server/wrangler.json --local --port 8791 --var BETTER_AUTH_SECRET:$TEST_AUTH_SECRET --var BETTER_AUTH_URL:${baseURL} --var GITHUB_CLIENT_ID:test --var GITHUB_CLIENT_SECRET:test --var GOOGLE_CLIENT_ID:test --var GOOGLE_CLIENT_SECRET:test --var LOOPS_DISABLED:true --inspector-port 0 --persist-to ${storage}`,
    ].join(' && '),
    env: { WRANGLER_HIDE_BANNER: 'true', TEST_AUTH_SECRET: crypto.randomUUID() },
    url: `${baseURL}/login`,
    timeout: 120000,
  },
})
