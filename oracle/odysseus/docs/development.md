# Development

## Requirements

- **Go 1.27** — runs Agamemnon, the API. `go.mod` pins the toolchain and dependencies.
- **Bun 1.5+** — owns `bun.lock` and runs every client script; pinned by `packageManager`.
- **Node 24+** (see `.nvmrc`) — the `vitest` and `playwright` binaries execute on Node.

The API is a single Go process backed by a SQLite file; the client is a Vite build
that calls it over HTTP.

## Setup

Run the API and the client in two terminals. Start with the API.

```bash
cd oracle/agamemnon
[ -f .env ] || go run . key:generate
go run . migrate
go run . serve
```

`DATABASE_URL=sqlite:storage/database.sqlite` names the database file,
`SESSION_DRIVER=database` with `SESSION_TABLE=sessions` keeps sessions in it, and
`FRONTEND_URL=http://localhost:5173` allowlists the client origin. The driver enables
WAL, foreign keys and a five-second busy timeout; keep `storage/` on a persistent
local disk and back the file up with a SQLite-aware tool.

Then the client:

```bash
cd oracle/odysseus
cp .env.example .env
bun install --frozen-lockfile
bun run dev
```

`VITE_API_URL=http://localhost:8000` must name the API. Without it the app calls its
own dev server and every request answers `406`, because the dev server serves pages
and nothing else. Both `.env` files must use the same host as the address bar:
`localhost:5173` and `127.0.0.1:5173` are different sites to the browser, and the
`SameSite=Lax` session cookie does not travel between them.

To start from an empty database, stop the API, delete `storage/database.sqlite`
(and its `-wal`/`-shm` files) and run `go run . migrate` again. `go run . migrate:fresh`
drops and rebuilds instead.

## Authentication

Configure at least one provider pair in `agamemnon/.env`: `GOOGLE_CLIENT_ID` and
`GOOGLE_CLIENT_SECRET`, or `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`. The
callbacks are on the API's own origin, not the dev server's:

| Credentials                                 | Local callback                                   |
| ------------------------------------------- | ------------------------------------------------ |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | `http://localhost:8000/api/auth/callback/google` |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | `http://localhost:8000/api/auth/callback/github` |

Register those exact URLs in the provider consoles and restart the API after editing
`.env`. `GET /api/auth/providers` lists what is configured.

Sessions are database-backed and travel in the `agamemnon_session` cookie, which is
`HttpOnly`, `SameSite=Lax` and encrypted. Writes also need the CSRF token: the client
requests `GET /api/csrf-cookie` and sends the `XSRF-TOKEN` cookie value back as
`X-XSRF-TOKEN`. Pages start sign-in and read the session through `authClient` in
`src/client/auth-client.ts`.

The sign-in callback checks current membership. A signed-in user with no memberships
reviews invitations and opens shared boards from `/onboarding`, and an active
organization ID alone does not grant workspace access.

## Activity notifications

Run `go run . migrate` to apply the notification and email-consent tables. For email,
publish the Loops transactional designs and set their published IDs:

| Variable                   | Template                                         |
| -------------------------- | ------------------------------------------------ |
| `LOOPS_ACTIVITY_ID`        | [Activity](../emails/activity.lmx)               |
| `LOOPS_ACTIVITY_DIGEST_ID` | [Activity digest](../emails/activity-digest.lmx) |
| `LOOPS_CARD_ASSIGNMENT_ID` | [Card assignment](../emails/card-assignment.lmx) |

All of them share `LOOPS_API_KEY`, and `LOOPS_DISABLED=true` turns sending off. The
activity design receives `actorName`, `action`, `title`, `boardName`, `activityUrl`
and `appUrl`.

Delivery runs through the database queue, so a deployment needs a worker:
`go run . queue:work` sends queued mail, and `go run . schedule:work` runs the
schedule — `digests:send` every minute — which turns a person's chosen digest
timezone into one summary email. `scripts/dev.sh` starts the API, the queue worker
and the scheduler together.

Sending is best effort with one attempt and no retries; a failed send is logged and
skipped. Before sending, the server checks a verified email address, current board
access and the recipient's opt-in again. Both email preferences default to off.

## Invitation email

Run the migrations before enabling invitations. The in-app inbox and copied
invitation links work without an email service. For automatic delivery, publish two
[Loops transactional emails](https://loops.so/docs/api-reference/send-transactional-email)
in a team with a configured sender; the repository includes their LMX sources.

| Variable                           | Template                                              | Subject                         |
| ---------------------------------- | ----------------------------------------------------- | ------------------------------- |
| `LOOPS_ORGANIZATION_INVITATION_ID` | [Organization](../emails/organization-invitation.lmx) | Your Open Board team invitation |
| `LOOPS_BOARD_INVITATION_ID`        | [Board guest](../emails/board-invitation.lmx)         | A board was shared with you     |

Both templates receive `inviterName`, `organizationName`, `role`, `invitationUrl` and
`expiresAt` in UTC. The guest template also receives `boardName`. Use the published
transactional IDs; draft message IDs cannot be used for sending.

The templates use conditional sections for `viewer` and `editor` on a single board
and `member` and `admin` across a team. Use `{data.role}` in the displayed text too.
Loops can omit variables used only in conditions from the published variable list.
When editing a template, render both roles and keep link tracking off for the
invitation URL.

The [artwork](../emails/artwork/) uses the Open Board logo and sample card covers. If
moving to another Loops team, upload the files there and replace the static image
URLs.

Set `LOOPS_API_KEY` and the template IDs in the ignored `.env` on the API host, and
keep the key on the server. HTTP is allowed only on loopback addresses, so local
links are usable only on the development machine. Restart the API after changing the
variables.

Invitations reserve an attempt before the provider call, then record the result.
Loops receives `addToAudience: false`. Network errors, throttling and server errors
get up to two retries with the same idempotency key, and a new attempt is limited to
one per recipient per minute, ten per recipient per day and fifty per sender per hour
across both templates.

**Email sent** means Loops accepted the request. Delivery to the mailbox is a separate
event. If a worker stops before recording its result, the panel shows **Email status
unknown** after the next refresh beyond 35 seconds. Check the provider before
resending, or copy the link immediately. A delivery failure does not cancel access
already granted.

## Scripts

Client scripts, run in `oracle/odysseus`:

| Script            | What it does                                             |
| ----------------- | -------------------------------------------------------- |
| `dev`             | Vite dev server on port 5173                             |
| `build`           | Production build into `dist/`                            |
| `check`           | `lint` → `format:check` → `typecheck` → `test` → `build` |
| `lint` / `format` | `oxlint` / `oxfmt`, which rewrites files in place        |
| `format:check`    | `oxfmt --check`; fails when a file is not formatted      |
| `typecheck`       | `tsc --noEmit`                                           |
| `test`            | Vitest unit tests                                        |
| `test:e2e`        | Playwright end-to-end tests                              |

API commands, run in `oracle/agamemnon`: `go run . migrate`, `go run . serve`,
`go run . queue:work`, `go run . schedule:work`, `go run . digests:send`,
`go run . mail:test you@example.org` and `go run . seed:e2e`. Run the API's own checks
with `go test ./... && go vet ./...`.

## Testing

**Unit tests** cover the pure domain logic, which is where the tricky invariants live:

| File                                                          | Covers                                                            |
| ------------------------------------------------------------- | ----------------------------------------------------------------- |
| `tests/dates.test.ts`                                         | Calendar arithmetic, local dates and relative due date labels     |
| `tests/order.test.ts`                                         | Fractional index insertion and rejection of unordered input       |
| `tests/rich-text.test.ts`                                     | Document validation, depth limits, plain-text projection          |
| `tests/sync.test.ts`                                          | Event application, staleness, gaps, deletions, replay feasibility |
| `tests/permissions.test.ts`                                   | Board grants per role and the commands each allows                |
| `tests/card-assignees.test.ts`, `tests/chat-mentions.test.ts` | Assignee and mention projections                                  |
| `tests/compact-links.test.ts`, `tests/ids.test.ts`            | Link detection and identifier handling                            |

**End-to-end tests** run against the real API and a real browser:

```bash
bun run test:e2e
```

Playwright starts `bun run dev`, while `global-setup.ts` runs `go run . seed:e2e` and
signs every actor in through `POST /api/dev/session`, writing one storage state per
actor into `tests/e2e/.auth`. Set `E2E_SKIP_SEED=1` to reuse those states. The API
must be answering on `E2E_API_URL` — see [the suite notes](../tests/e2e/README.md) for
the database, port and origin rules, and for what changed from the old Worker harness.

Two workers share the browser suite. Run `bun run check` and then `bun run test:e2e`
in sequence because both build into `dist/`. To run just a couple of specs, use
`bun run test:e2e keyboard.spec.ts review.spec.ts`. When changing shortcuts, update
the [user guide](using-openboard.md) and the Help panel in `src/components/panels.tsx`
together. Set `PLAYWRIGHT_CHANNEL=chrome` to use an installed browser instead of the
bundled one.

## Code style

Oxc enforces formatting and lint rules: `oxfmt` reads `.oxfmtrc.json` (100-character
lines, single quotes, no semicolons, two-space indentation) and `oxlint` reads
`.oxlintrc.json` (correctness as errors, suspicious and performance rules as
warnings). Run `bun run format` before committing. `src/routeTree.gen.ts` is generated,
excluded from both tools, and should never be edited by hand.

TypeScript runs in `strict` mode with `noUncheckedIndexedAccess`, `noUnusedLocals`,
`noUnusedParameters` and `verbatimModuleSyntax`. Imports of types must use
`import type`. Go code is formatted with `gofmt`; run `go vet ./...` with the tests.

## Deploying

1. Build the client in `oracle/odysseus` with `bun run build` and serve `dist/client`
   from the API's own origin, using `_shell.html` as the SPA fallback. The API's static
   router serves files under its public directory, so one origin answers both pages
   and `/api`.
2. Put the API on a host with a persistent disk, keep `DATABASE_URL` pointing at that
   file, and run `go run . migrate` (or the shipped binary's `migrate`) before the
   first start.
3. Run `serve`, and run `queue:work` and `schedule:work` as separate long-lived
   processes so mail and digests are delivered.
4. Set `APP_URL`, `FRONTEND_URL`, the provider pairs and the `LOOPS_*` variables in
   the API's environment. Use an HTTPS origin for `APP_URL` and the provider
   redirect URIs outside development.

SQLite is single-writer: keep one API process per database file. Scale reads with a
replica if you need to, but do not point two writers at the same file over a network
filesystem.

## Troubleshooting

**Every request answers `406`** — `VITE_API_URL` is empty or names the client's own
origin. Copy `odysseus/.env.example` to `.env` and restart Vite.

**Signed in but immediately signed out, or the session does not stick** — the API and
the page must share the host name (`localhost` versus `127.0.0.1`), and
`FRONTEND_URL` must name the page origin so CORS and the `SameSite=Lax` cookie both
apply.

**The board list is empty after signing in** — migrations were not applied to the
database the API opened. Run `go run . migrate` and check `DATABASE_URL`.

**Port already in use** — the API expects `8000` and Vite picks the next free port when
`5173` is taken; update `VITE_API_URL` and `FRONTEND_URL` if it moves.

**A drag does nothing and the console shows a `409`** — the destination changed while
you were dragging (a collaborator moved or deleted the list). The snapshot is
authoritative; retry the drop.

**WebSocket stays `offline` behind a proxy** — the upgrade must reach the API. Check
that the platform forwards `Upgrade` and does not buffer the connection.

## Contributing

- Schema changes: add a forward-only file under `oracle/agamemnon/database/migrations`
  and register it; apply with `go run . migrate`.
- New commands: add the command to the validation and handlers in
  `oracle/agamemnon/handlers/boards`, give it a grant in `oracle/agamemnon/policies`,
  and extend `boardCommand` in `src/domain/commands.ts` — the switch in `applyEvent`
  fails to compile until the client handles the new change.
- Run `bun run check` in `oracle/odysseus` and `go test ./... && go vet ./...` in
  `oracle/agamemnon` before pushing. Keep domain logic in `src/domain/` free of React
  and network imports so it stays unit-testable.
