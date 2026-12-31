# UI suite

These specs drive the real app: Vite serves the client and Agamemnon answers the
API. The suite seeds its own people and signs each of them in, so it runs without
anyone signing in by hand.

## Running it

```shell
cd oracle/agamemnon && go run . migrate     # once
cd ../odysseus && bun run test:e2e          # starts the dev server itself
```

`global-setup.ts` runs `go run . seed:e2e` in the API folder and then signs every
actor in through `POST /api/dev/session` — a route that exists only when
`APP_ENV` is not `production`. Each session becomes a Playwright storage state in
`tests/e2e/.auth`, the same shape the Worker fixtures produced.

| Variable                  | Default                 | Meaning                            |
| ------------------------- | ----------------------- | ---------------------------------- |
| `E2E_BASE_URL`            | `http://localhost:5173` | where the app is served            |
| `E2E_API_URL`             | `http://localhost:8000` | where the API answers              |
| `E2E_DATABASE_URL`        | the API's own           | database the seed writes to        |
| `E2E_STATE_DIR`           | `tests/e2e/.auth`       | where sessions are written         |
| `E2E_SKIP_SEED`           | unset                   | reuse the sessions already on disk |
| `E2E_AGAMEMNON`, `E2E_GO` | derived                 | the API folder and the Go binary   |

Both origins are `localhost`, not `127.0.0.1`: the session cookie is
`SameSite=Lax`, so the page and the API must agree on the host name.

## What changed from the Worker harness

- `setup-auth.ts` is replaced by `global-setup.ts` plus `go run . seed:e2e`. The
  Worker version inserted Better Auth sessions straight into D1; sessions now
  live in a cookie, so they are minted through the app's own login path.
- The `api` fixture opens its own request context at `E2E_API_URL`. The dev
  server has no `/api` proxy, so a request pointed at the page origin answers 406. It also sends the CSRF token read from the same storage state, which is
  what the browser client does.
- `expired-guest.json` is written from the seed's output, and `member.json` is
  duplicated onto `127.0.0.1` for the photo cache test.
- Session paths moved from `.wrangler/test-state/` to `tests/e2e/.auth/`, read
  through the shared `state()` helper in `fixtures.ts`.
- `playwright.config.ts` starts `bun run dev` with `VITE_API_URL`, instead of
  applying D1 migrations and starting `wrangler dev`.
- `invitation-delivery.spec.ts` was deleted: it inspected the D1
  `invitation_mail` table through miniflare. Delivery is covered where it now
  happens, by `oracle/agamemnon/tests/feature/mail_test.go`.

## Initial board interactions

The client resolves the signed-in account and loads the board in the
browser. The first-interaction tests in `hydration.spec.ts` delay the live
socket after the initial snapshot, then check that the selected card or the
new-card form stays open when the connection becomes live.
