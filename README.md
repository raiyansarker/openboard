<div align="center">

<img src="oracle/odysseus/public/favicon.svg" alt="Open Board" width="72" height="72">

# Open Board

**A real-time Kanban board for teams.**

</div>

Open Board is a multiplayer Kanban board. A board is a small domain with one
invariant: every accepted write advances its `revision` by exactly one, and every
open tab sees those revisions in order. Writes are serialized by a single SQLite
transaction, the event log replays what a reconnecting tab missed instead of
reloading, and presence tells you who else is looking at the board.

It is two apps: **Agamemnon**, the Laravel Go API that owns storage, permissions,
email and live boards, and **Odysseus**, the TanStack Start client. Run both on your own
server — the API plus one SQLite file.

## Features

- **Live collaboration** — changes fan out over one WebSocket per board, and the header shows how many people are viewing.
- **No lost updates** — the server stamps each board with a monotonic revision, and card edits carry a version, so a stale editor gets a clear conflict instead of silently overwriting a teammate.
- **Reconnecting resumes** — a bounded event log replays the gap; if the gap is too large, one snapshot read catches up.
- **Rich cards** — descriptions in a Tiptap editor, labels, covers, due dates, checklists, threaded comments and photo attachments.
- **Cheap ordering** — fractional indexes mean a drag rewrites a single row, not a whole column.
- **Teams** — organizations, roles, board guests, read-only share links, assignments and an inbox.
- **Agents** — an MCP server lets a connected agent read and propose changes, with a person approving each assignment.
- **Keyboard first** — `⌘K` / `Ctrl K` to search, `N` for a new card, `B` for boards, `?` for help.

## Stack

| Layer | Choice |
| --- | --- |
| API | Laravel Go 1.27 (Agamemnon) |
| Client | TanStack Start + React 19 |
| Database | SQLite (WAL) |
| Email | Loops transactional designs in `oracle/odysseus/emails` |
| Styling | Tailwind CSS v4 |
| Editor | Tiptap |
| Tooling | Bun, Vite, Oxc (oxlint + oxfmt), Vitest, Playwright |

## Deploy with Docker

Run **Actions → Release → Run workflow** on GitHub or push a tag like
`v1.0.0`. GitHub builds and publishes the image. You choose when to install
it on your server with Docker Compose. See the [first install and upgrade
commands](oracle/README.md#deploying).

## Quick start

Requires **Go 1.27**, **Bun 1.5+** and **Node 24+**.

```bash
cd oracle/agamemnon
[ -f .env ] || go run . key:generate
go run . migrate
go run . serve
```

```bash
cd oracle/odysseus
cp .env.example .env
bun install --frozen-lockfile
bun run dev
```

Open http://localhost:5173. The API answers on http://localhost:8000, and
`VITE_API_URL` in `oracle/odysseus/.env` must name it. The [setup guide](oracle/README.md)
covers sign-in providers, environment variables and verification.

## Scripts

Run these in `oracle/odysseus`:

| Command | Description |
| --- | --- |
| `bun run dev` | Vite dev server |
| `bun run build` | Production build into `dist/` |
| `bun run check` | Lint, format check, typecheck, unit tests and build |
| `bun run test` | Unit tests (Vitest) |
| `bun run test:e2e` | End-to-end tests (Playwright) |
| `bun run lint` / `bun run format` | Oxlint / Oxfmt |

API commands, run in `oracle/agamemnon`:

| Command | Description |
| --- | --- |
| `go run . migrate` | Apply the forward-only migrations |
| `go run . serve` | Start the API |
| `go run . queue:work` | Send queued mail |
| `go run . schedule:work` | Run scheduled work, including digests |
| `go test ./...` / `go vet ./...` | Test and vet the API |

## Documentation

- [Architecture](oracle/odysseus/docs/architecture.md) — how a write travels from the UI to SQLite and back out to every tab
- [HTTP and WebSocket API](oracle/odysseus/docs/api.md) — endpoints, commands, event stream
- [Data model](oracle/odysseus/docs/data-model.md) — schema, invariants, ordering
- [Development](oracle/odysseus/docs/development.md) — setup, tests, deployment, troubleshooting
- [Connecting an agent](oracle/odysseus/docs/mcp.md) — MCP setup, live activity and approvals
- [Migration ledger](oracle/MIGRATION.md) — what the rewrite changed and why
- [Deployment](oracle/README.md#deploying) — the container image and the checks that gate it

## Access model

Board access comes from three places: an organization membership, a guest grant on
one board, or a read-only public link for a published board. Admins and owners manage
boards, lists and invitations; members work on cards, comments and assignments.
Every write is checked again on the server inside its transaction, so the UI never
holds the last word.

## License

[MIT](LICENSE)
