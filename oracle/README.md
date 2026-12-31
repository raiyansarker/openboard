# Open Board

Agamemnon is the Laravel Go JSON API. Odysseus is the TanStack Start client in SPA mode: the whole original frontend project, moved here and adapted to this API. Run commands inside the relevant app folder.

## Start Agamemnon

Use Go 1.27. Agamemnon stores its data in a local SQLite file at `oracle/agamemnon/storage/database.sqlite` by default. The Laravel Go driver enables WAL, foreign keys and a five-second busy timeout. Keep the storage directory on a persistent local disk and back up the database with a SQLite-aware tool.

From the worktree root, run these commands to prepare the local environment.

```sh
cd oracle/agamemnon
[ -f .env ] || go run . key:generate
```

Use `DATABASE_URL=sqlite:storage/database.sqlite`, `SESSION_DRIVER=database` and `SESSION_TABLE=sessions` in `.env`. Apply the migrations and start the API on port 8000.

```sh
go run . migrate
go run . serve
```

If you use the [Laravel Go CLI](https://github.com/laravel/cli/blob/main/README.md), `laravel dev` runs the same API server. The CLI calls `npm run dev`. The small `package.json` in `agamemnon` keeps npm from picking up the client's Vite script in `odysseus`. No npm install or frontend process is needed. If your shell finds the PHP installer first, use `~/.laravel/bin/laravel dev` or the Go command above.

Check `http://127.0.0.1:8000/api/version` for a JSON response. The API handles board WebSockets on this same port.

## Optional browser sign-in

Configure at least one sign-in provider in `.env` to log in. The provider calls the API, so the registered redirect URI is on the API's own origin, not the dev server's. Keep secrets out of the frontend.

When reusing an existing Open Board checkout, transfer only the two provider ID and secret pairs from its ignored `.dev.vars` to Agamemnon’s ignored `.env`. Keep Agamemnon’s own `APP_KEY`. Restart the API after changing the environment. `GET /api/auth/providers` lists the configured providers by name.

| Credentials | Local callback |
| --- | --- |
| GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET | http://localhost:8000/api/auth/callback/google |
| GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET | http://localhost:8000/api/auth/callback/github |

Register those exact URLs in the provider consoles. A checkout that used the dev server's origin until now has the wrong one registered, and the provider says so before any code runs: Google answers `Error 400: redirect_uri_mismatch`, GitHub that the `redirect_uri` must match the callback URL. Google keeps several redirect URIs for one client, so add the API's beside the old one. A GitHub OAuth app holds a single callback URL, so replace it.

Use your deployed HTTPS origin for `APP_URL`, `GOOGLE_REDIRECT_URI` and `GITHUB_REDIRECT_URI` outside development.

## Verify the backend

Run these from `oracle/agamemnon`. The Go suite uses fake OAuth providers, isolated in-memory databases and temporary SQLite files for concurrency and WebSocket tests. The socket tests bind a random loopback port.

```sh
go test -race ./...
go vet ./...
```

## Start Odysseus

Use Bun 1.5+ and Node 24 in another terminal at the worktree root.

```sh
cd oracle/odysseus
cp .env.example .env
bun install --frozen-lockfile
bun run dev
```

Open http://localhost:5173, sign in with a verified provider account, then create an organization.

`.env` names the API origin, `http://localhost:8000`. Without it the app calls its own dev server and every request answers 406, because the dev server serves pages and nothing else. `agamemnon/.env` must name this origin in `FRONTEND_URL` (`.env.example` already does), and both files must use the same host as the address bar: `localhost:5173` and `127.0.0.1:5173` are different sites to the browser, and the `SameSite=Lax` session cookie does not travel between them.

The dev server does not proxy `/api`. Odysseus calls the API origin named by
`VITE_API_URL` (see `odysseus/.env.example`), and Agamemnon allows that origin
when `FRONTEND_URL` names it, which is what lets the session cookie travel. The
two origins are only separate in development: a deployment serves `dist/client`
from `_shell.html` as the SPA fallback on the API's own origin, so every request
is same-origin through the same code path.

## Current contract

Application records use lowercase 26-character ULIDs. URL parameters accept either letter case. The framework generates its own session tokens and manages internal queue, cache and migration tables. Provider subjects keep the provider's value.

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
| GET /api/boards/{id} | Consistent snapshot with the organization ID and caller membership |
| GET /api/boards/{id}/organization | Look up the organization for a board link as a member |
| POST /api/boards/{id} | Change event with board revision and change |

Owners and admins can manage people. Only owners can change ownership. An invitation lasts 48 hours and expires early if the issuer loses manager access. Share the link from the People page or have the recipient open their inbox. There is no outgoing invitation email. Signing in from a board, organization or invitation link returns to that page.

Odysseus sends `?organizationId={id}` on directory reads and board creation. The server returns 409 if another tab switched organizations. Opening a link to an inactive organization prompts the member before switching.

Create a board with `{"title":"Launch","template":"kanban"}`. The template defaults to kanban. A blank template creates no lists.

These JSON commands illustrate the board write endpoint.

```json
{"type":"board.rename","title":"Release"}
{"type":"list.create","title":"Ideas","color":"violet","icon":"none"}
{"type":"card.create","listId":"<list ULID>","title":"Review release notes"}
```

## Live boards

Each board write runs in a short SQLite transaction. A change, its revision and the replay event commit together. The API keeps the last 100 events per board. Open a same-origin WebSocket at `/api/boards/{id}/live?since={revision}` with the snapshot revision. All edits use HTTP. The server sends the following frames.

| Frame | Meaning |
| --- | --- |
| access | This connection's membership ID and role |
| presence | Connected members by ID and name, with multiple tabs counted once |
| change | The same revisioned change returned by the write endpoint |
| ready | Caught up through this revision, also sent every 20 seconds |
| refresh | Fetch a new snapshot and reconnect because the cursor is outside the replay window |

Without a cursor the server sends revision numbers in place of changes. Odysseus ignores duplicate acknowledgments and reloads on gaps. The server rechecks access when the board changes and on each heartbeat. A dropped connection disappears when closed or when its 60-second lease expires.

For a small deployment, run one Agamemnon process next to its SQLite file. Local sockets wake after a commit. Another process on the same machine can pick up changes on the next heartbeat. Forward upgrades with the original Host and Origin. You can serve the static frontend separately. Independent API hosts would need a shared database and a cross-host notification mechanism for immediate updates. Keep the live WAL database off network filesystems.

## Running it

Agamemnon is one process plus its SQLite file, but two background processes do
work that a request cannot:

```shell
go run . queue:work     # sends email, retrying a provider that was unreachable
go run . schedule:run   # every minute, from cron, sends the digests that are due
```

Without the worker, an invitation is created and its email stays at `queued`
until `invites.Window` (35 seconds) passes, after which the guest list reports
`unknown` rather than claiming progress. Without the scheduler, nobody receives a
daily digest.

The cron entry for a deployed binary:

```cron
* * * * * cd /srv/openboard && ./agamemnon schedule:run >> /dev/null 2>&1
```

Each directory starts its own piece. `npm run dev` in `agamemnon` runs the API,
the queue worker and the scheduler together, the way `laravel dev` does without
Vite; Ctrl+C stops all three. `npm run dev:server`, `dev:queue` and
`dev:schedule` run one of them on its own. `npm run dev` in `odysseus` runs Vite.

## Email

Email goes through Loops, which renders the designs in `odysseus/emails`. A
design is available only when its key and transactional ID are both set and
`APP_URL` is an address a link in an inbox can use: `https`, or `http` on
loopback. Set `LOOPS_API_KEY`, the transactional ID of each design you published
and a public `APP_URL`; see `.env.example`. A deployment that leaves any of them
out is not a broken one: invitation links and the inbox still work, the settings
screen reports email as unavailable, creating an invitation reports `disabled`,
and nothing is queued, so no job spends its retries on a send that cannot
happen.

A card assignment has a design of its own, `LOOPS_CARD_ASSIGNMENT_ID`, which
leads with the card and its board. A deployment without that ID still emails
assignments through the activity design, so the notification is not lost.

Sending names the `loops` mailer explicitly, so `MAIL_MAILER` decides only how
any other mail leaves the application. `LOOPS_DISABLED=true` pauses sending
without removing the keys.

`go run . mail:test you@example.com` sends one email through the activity design
and names the setting that is missing when it cannot, so a fresh key is checked
without inviting anyone.

The worker only logs problems, so each email the provider accepts writes one
line of its own: `invitation email sent`, `activity email sent` or
`activity digest sent`, with the design's kind and the identifier it belongs to,
never the address. A send that fails is the worker's warning or error line.

## Migration scope

This rewrite starts with a fresh database. Importing existing data, accounts or sessions requires a separate migration. The original application's board commands and write path are still readable in `odysseus/src/domain/commands.ts` and `odysseus/docs/architecture.md`.

## Deploying

One container runs both apps: the multi-stage [Dockerfile](../Dockerfile) builds the
client, builds the API, and copies the client into the API's public directory, so a
single origin answers pages, `/api`, `/mcp` and the board WebSocket. A fallback route
serves `_shell.html` for client routes such as `/b/{id}`, while the API namespaces
keep their own `404`s.

```sh
docker build -t open-board .
docker run -p 8000:8000 -v open-board-data:/app/storage \
  -e APP_KEY="base64:..." -e APP_URL=https://boards.example.org \
  -e FRONTEND_URL=https://boards.example.org open-board
```

The image migrates on start, stores its database under `/app/storage` (mount a volume,
or a SQLite-aware backup), and needs the provider pairs and `LOOPS_*` variables in the
environment. Set `APP_URL` and the provider redirect URIs to the public HTTPS origin.
Run one container per database file, and run the queue and schedule as separate
commands (`queue:work`, `schedule:work`) so mail and digests are delivered.

CI runs the API checks (`gofmt`, `go vet`, `go test -race`), the client's
`bun run check` and, on `main`, the Playwright suite. A tag builds the image, pushes it
to `ghcr.io/<owner>/<repo>`, and attaches the client bundle and API binaries to the
release.
