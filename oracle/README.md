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

GitHub builds Linux x86-64 images for both the combined application and the standalone API.
The server only needs Docker with a recent Compose plugin and a persistent
local disk. Publishing a new image leaves the running server alone.

### Publish an image

- For a one-off build, open **Actions → Release → Run workflow**, select the
  branch and run it. Copy the `OPENBOARD_IMAGE` line from the run summary and
  extract `compose.yaml` from the `open-board-compose` artifact.
- For a numbered release, push a new tag from the commit you want to ship,
  for example `git tag v1.0.0 && git push origin v1.0.0`. The GitHub Release
  includes the image reference, [compose.yaml](../compose.yaml), standalone API
  binaries, a client archive and checksums.

After the first push, open the `openboard` package under **GitHub → Packages →
Package settings**. To allow anyone to download the image without credentials,
change the package visibility to **Public**. If you keep it private, run
`docker login ghcr.io -u YOUR_GITHUB_USERNAME` on the server and enter a classic
personal access token with `read:packages` at the prompt.

### First install

Place `compose.yaml` in a dedicated directory on the server. For a fresh install,
run the following once in that directory to create a private `.env` file.

```sh
umask 077
printf 'APP_KEY=base64:%s\n' "$(openssl rand -base64 32)" >> .env
```

Add the following lines to `.env`. Substitute the image from your release or
workflow summary, your HTTPS origin and your [sign-in provider](#optional-browser-sign-in)
credentials. Register the exact callback URL with the provider.

```dotenv
OPENBOARD_IMAGE=ghcr.io/raiyansarker/openboard:v1.0.0
APP_URL=https://boards.example.org
GITHUB_CLIENT_ID=replace-me
GITHUB_CLIENT_SECRET=replace-me
GITHUB_REDIRECT_URI=https://boards.example.org/api/auth/callback/github
```

For an existing installation, preserve its original `APP_KEY` and storage.
Compose uses the `open-board-data` Docker volume by default. Set
`OPENBOARD_VOLUME` to reuse another named volume. Stop the previous instance
and back up the data before starting this stack.

```sh
docker compose up -d --pull always --wait
curl -fsS http://127.0.0.1:8000/up
```

Point your HTTPS reverse proxy on the same host at `127.0.0.1:8000` and preserve
the public `Host` header. Forward WebSocket upgrades too. The web service applies migrations, then serves the client,
API, MCP and board WebSocket. The queue and scheduler start when the web
service passes its health check. Add the `LOOPS_*` settings from the
[API example](agamemnon/.env.example) to enable email.

### Upgrade manually

Update `OPENBOARD_IMAGE` in `.env` to the new image reference. Pull first
so a failed download leaves the current version running.

```sh
docker compose pull && docker compose stop
```

Back up the stopped volume, which holds SQLite and uploaded files. Keep a
secure copy of the previous configuration and image reference. Then run

```sh
docker compose up -d --wait
docker compose ps
```

Migrations are forward-only. To roll back after a schema change, stop the
stack, restore the matching storage backup and previous `.env`, then run
`docker compose up -d --wait`. Avoid `docker compose down -v`, which deletes
the data volume.

### Separate frontend and API

For version tags from v0.0.2 onward, set `OPENBOARD_IMAGE=ghcr.io/raiyansarker/openboard:v0.0.2-api`
in the server's private .env and use the same compose.yaml. The API-only target
omits client files. Keep port 8000 on loopback and route a Cloudflare Tunnel
hostname to http://127.0.0.1:8000. Keep the storage volume and APP_KEY across upgrades.

Cloudflare Workers Builds connects the existing `openboard-frontend` Worker to
GitHub. Pushes to `main` that change `oracle/odysseus/`, `deploy/` or
`wrangler.jsonc` trigger production builds. Run from the repository root with
Node 24 and Bun 1.5.0. The build command is `bash deploy/frontend.sh` and
Cloudflare runs `npx --yes wrangler@4.176.1 deploy` in its deployment step.
Local builds produce static files only. The API release workflow is independent.

For another installation, change the Worker name, custom domain and API_ORIGIN
in wrangler.jsonc. The Worker serves static assets and forwards API requests,
WebSockets and OAuth callbacks to the tunnel. Set the tunnel HTTP Host Header
to the frontend hostname so the API accepts the forwarded requests. Set
APP_URL, FRONTEND_URL and MCP_ORIGIN to the frontend HTTPS origin. Register
/api/auth/callback/google and /api/auth/callback/github on that same origin.
Keep backend credentials on the server. The API-only image returns 404 for
page URLs. The Worker handles deep links.
