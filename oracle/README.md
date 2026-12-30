# Oracle

Agamemnon is the Laravel Go JSON API. Odysseus is the TanStack Start client in SPA mode. The original Worker application remains at the repository root for comparison. Run commands inside the relevant app folder.

## Start Agamemnon

Use Go 1.27 and a separate local PostgreSQL database. The default connection expects an empty database named `openboard` on 127.0.0.1 as the postgres user. Adjust `DATABASE_URL` in `oracle/agamemnon/.env` for your local credentials. Keep this separate from any existing application database.

From the worktree root, run these commands to prepare the local environment.

```sh
cd oracle/agamemnon
[ -f .env ] || go run . key:generate
```

Set DATABASE_URL and configure at least one provider in .env. Keep SESSION_DRIVER=database and SESSION_TABLE=sessions on the same PostgreSQL connection as the workspace tables. Register the corresponding callback URL with the provider. Keep secrets out of the frontend.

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

Use Bun 1.5+ and Node 24 in another terminal at the worktree root.

```sh
cd oracle/odysseus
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
| POST /api/organizations/{id}/activate | Switch the active organization for this browser session, including other tabs |
| PATCH /api/organizations/{id} | Owners and admins can rename an organization |
| GET /api/organizations/{id}/members | Roster for organization members |
| PATCH or DELETE /api/organizations/{id}/members/{member} | Change a role or remove another member |
| POST /api/organizations/{id}/leave | Leave with at least one owner remaining |
| GET or POST /api/organizations/{id}/invitations | List pending invitations or invite a member or admin |
| DELETE /api/organizations/{id}/invitations/{invitation} | Revoke an invitation |
| GET /api/invitations | Inbox for the verified account email |
| POST /api/invitations/{id}/accept or /decline | Consume an invitation. Acceptance activates the organization |
| GET /api/boards | Active organization's board directory |
| POST /api/boards | 201 snapshot with board, lists and cards |
| GET /api/boards/{id} | Consistent snapshot |
| POST /api/boards/{id} | Change event with board revision and change |

Owners and admins can manage people. Only owners can change ownership. An invitation lasts 48 hours and expires early if the issuer loses manager access. Share the link from the People page or have the recipient open their inbox. There is no outgoing invitation email. Signing in from a board, organization or invitation link returns to that page.

Create a board with `{"title":"Launch","template":"kanban"}`. The template defaults to kanban. A blank template creates no lists.

These JSON commands illustrate the board write endpoint.

```json
{"type":"board.rename","title":"Release"}
{"type":"list.create","title":"Ideas","color":"violet","icon":"none"}
{"type":"card.create","listId":"<UUID from the snapshot>","title":"Review release notes"}
```

## Live boards

Each write locks one board and commits the change, revision and event together in PostgreSQL. The API keeps the last 100 events per board. Open a same-origin WebSocket at `/api/boards/{id}/live?since={revision}` with the snapshot revision. All edits use HTTP. The server sends the following frames.

| Frame | Meaning |
| --- | --- |
| access | This connection's membership ID and role |
| presence | Connected members by ID and name, with multiple tabs counted once |
| change | The same revisioned change returned by the write endpoint |
| ready | Caught up through this revision, also sent every 20 seconds |
| refresh | Fetch a new snapshot and reconnect because the cursor is outside the replay window |

Without a cursor the server sends revision numbers in place of changes. Odysseus ignores duplicate acknowledgments and reloads on gaps. The server rechecks access when the board changes and on each heartbeat. A dropped connection disappears when closed or when its 60-second lease expires.

One Agamemnon process wakes local connections after a write. For multiple processes, set LIVE_LISTEN_URL on each instance to a PostgreSQL URL for the same database that supports a persistent LISTEN connection. Each instance opens one listener while it has connected users. Notifications contain only the board ID. The heartbeat still picks up remote changes when the listener is off or reconnecting. Keep the same APP_KEY across instances and forward WebSocket upgrades with the original Host and Origin.

## Migration scope

Existing D1 data, Better Auth accounts and sessions are separate. Advanced card fields, edits and moves, comments, uploads, sharing, notifications and MCP remain on the migration roadmap. Compare against `../src/domain/commands.ts` and `../docs/architecture.md` before adding commands.
