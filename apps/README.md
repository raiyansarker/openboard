# Oracle

Agamemnon is the Laravel Go JSON API. Odysseus is the TanStack Start client in SPA mode. The original Worker application remains at the repository root for comparison. Run commands inside the relevant app folder.

## Start Agamemnon

Use Go 1.27 and a separate local PostgreSQL database. The default connection expects an empty database named `openboard` on 127.0.0.1 as the postgres user. Adjust `DATABASE_URL` in `apps/agamemnon/.env` for your local credentials. Keep this separate from any existing application database.

From the worktree root, run these commands to prepare the local environment.

```sh
cd apps/agamemnon
[ -f .env ] || go run . key:generate
```

Set DATABASE_URL and configure at least one provider in .env. Register the corresponding callback URL with the provider. Keep secrets out of the frontend.

| Credentials | Local callback |
| --- | --- |
| GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET | http://localhost:5173/api/auth/google/callback |
| GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET | http://localhost:5173/api/auth/github/callback |

Use your deployed HTTPS origin for APP_URL, GOOGLE_REDIRECT_URI and GITHUB_REDIRECT_URI outside development. Run migrations against the new database and start the API on port 8000.

```sh
go run . migrate
go run . serve
```

## Start Odysseus

In another terminal at the worktree root, using Bun 1.5+ and Node 24:

```sh
cd apps/odysseus
bun install --frozen-lockfile
bun run dev
```

Open http://localhost:5173, sign in with a verified provider account, then create an organization. Odysseus proxies /api to Agamemnon on 127.0.0.1:8000. A static deployment should serve dist/client with _shell.html as the SPA fallback and forward /api to Agamemnon on the same origin, including WebSocket upgrades.

## Current contract

GET /api/auth/providers lists configured providers. Navigate to /api/auth/{provider}/redirect to sign in. Accounts are keyed by provider and subject. A second provider with an existing email cannot sign into the first account. GET /api/session returns the current identity. Odysseus requests GET /api/csrf-cookie before writes. Send the decoded XSRF-TOKEN cookie as X-XSRF-TOKEN on writes. POST /api/logout ends the current session.

| Request | Result |
| --- | --- |
| GET /api/organizations | Memberships, roles and active organization |
| POST /api/organizations | Create and activate an organization with the caller as owner |
| POST /api/organizations/{id}/activate | Switch the active organization for this account across sessions |
| PATCH /api/organizations/{id} | Owners and admins can rename an organization |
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

Each write locks one board and commits the change, revision and event together in PostgreSQL. The event table is currently append-only. Odysseus reloads the snapshot after a card write. GET /api/boards/{id}/live upgrades to a same-origin WebSocket. Each connection receives the current revision and subsequent revision changes. The client fetches a fresh authorized snapshot. The server checks database sessions and active membership before sending revisions and every 20 seconds. Other API instances pick up changes on the heartbeat. Presence and incremental replay remain pending.

## Migration scope

This is a first implementation of the board flow. Existing D1 data, Better Auth accounts and sessions are separate. Membership administration, invitations, advanced card fields, edits and moves, comments, uploads, sharing, notifications, presence and MCP remain on the migration roadmap. Compare against ../../src/domain/commands.ts and ../../docs/architecture.md before adding commands.
