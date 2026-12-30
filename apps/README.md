# Oracle

Agamemnon is the Laravel Go JSON API. Odysseus is the TanStack Start client in SPA mode. The original Worker application remains at the repository root for comparison. Run commands inside the relevant app folder.

## Start Agamemnon

Use Go 1.27 and a separate local PostgreSQL database. The default connection expects an empty database named `openboard` on 127.0.0.1 as the postgres user. Adjust `DATABASE_URL` in `apps/agamemnon/.env` for your local credentials. Keep this separate from any existing application database.

From the worktree root, in zsh:

```sh
cd apps/agamemnon
# On a fresh clone only, generate the local environment and key.
[ -f .env ] || go run . key:generate
go run . migrate

# Once per new database, create one developer and their organization.
read "AGAMEMNON_EMAIL?Developer email: "
read -s "AGAMEMNON_PASSWORD?Password (at least 12 characters): "
AGAMEMNON_EMAIL="$AGAMEMNON_EMAIL" AGAMEMNON_PASSWORD="$AGAMEMNON_PASSWORD" go run . db:seed
unset AGAMEMNON_EMAIL AGAMEMNON_PASSWORD

go run . serve
```

The installer already generated the ignored .env for the initial worktree. The API listens on port 8000. Laravel provides database sessions and CSRF protection. No Inertia, Redis, WebSocket server or queue worker is needed for these endpoints.

## Start Odysseus

In another terminal at the worktree root, using Bun 1.5+ and Node 24:

```sh
cd apps/odysseus
bun install --frozen-lockfile
bun run dev
```

Open the Vite URL and sign in with the seeded credentials. Odysseus proxies /api to Agamemnon on 127.0.0.1:8000. A static deployment should serve dist/client with _shell.html as the SPA fallback and forward /api to Agamemnon on the same origin.

## Current contract

Odysseus requests GET /api/csrf-cookie before POST /api/login. Send the decoded XSRF-TOKEN cookie as X-XSRF-TOKEN on writes. POST /api/logout ends the current session.

| Request | Result |
| --- | --- |
| GET /api/boards | Active organization's board directory |
| POST /api/boards | 201 snapshot with board, lists and cards |
| GET /api/boards/{id} | Consistent snapshot |
| POST /api/boards/{id} | Change event with board revision and change |

Create a board with `{"title":"Launch","template":"kanban"}`. The template defaults to kanban. A blank template creates no lists.

Supported commands include

```json
{"type":"board.rename","title":"Release"}
{"type":"list.create","title":"Ideas","color":"violet","icon":"none"}
{"type":"card.create","listId":"<UUID from the snapshot>","title":"Review release notes"}
```

Each write locks one board and commits the change, revision and event together in PostgreSQL. The event table is currently append-only. Odysseus reloads the snapshot after a card write. Live broadcasting and event replay are pending.

## Migration scope

This is a first implementation of the board flow. Existing D1 data, Better Auth accounts and sessions are separate. Social login, organization switching, advanced card fields, edits and moves, comments, uploads, sharing, notifications, presence and MCP remain on the migration roadmap. Compare against ../../src/domain/commands.ts and ../../docs/architecture.md before adding commands.
