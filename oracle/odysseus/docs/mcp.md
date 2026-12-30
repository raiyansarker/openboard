# Connecting a desktop agent to OpenBoard

Start Agamemnon with the migrations applied. On a fresh checkout, run
`go run . migrate` and then `go run . serve` from `oracle/agamemnon`.
Start Odysseus with `bun run dev` from `oracle/odysseus`. The default development
origins are http://localhost:8000 for the API and http://localhost:5173 for the UI.

In **Settings → Connected agents**, copy the server URL into a desktop MCP
client that supports Streamable HTTP, dynamic registration and OAuth with S256
PKCE. The default endpoint is `http://localhost:8000/mcp`. Check that you
started the connection and recognize the local callback. The app name is
provided by the client. Choose a board and optionally allow edits or comments. A second
board requires a separate authorization.

## Scope and activity

- `board:read` offers `read_board`, `search_cards`, `read_card` and `find_available_work`.
  The last tool lists open, unassigned cards without active blockers in
  board order. It does not reserve a task.
  Board and search pages have up to 50 cards. Use the returned nextOffset
  as the next call's offset.
- Request `board:read board:write` to offer edits. The user can still grant
  read-only access. `create_card` and `move_card` require the current board
  revision. `update_card` and `claim_card` require the current card version.
  A claim assigns open, unclaimed work to the approving member. Review conflicts
  before retrying. There are no tools to delete, share or manage users.
- Request `board:comment` alongside `board:read` to post comments independently
  of editing. Existing grants need fresh consent to add this permission.
  `post_comment` takes a card `id`, the current board `revision` and plain
  `text`. For `post_handoff`, supply the same ID and revision plus `completed`,
  `verification`, `risks`, `nextOwner` and `nextStep`. Each handoff field is
  a single line of up to 240 characters. A handoff leaves the assignee
  unchanged. Names and @mentions are plain text and trigger no notifications.
  Both tools return a comment ID and a new board revision. After a lost
  response, check the discussion before posting again. Board members see
  the author and agent label. Shared readers see the author and a generic AI
  label. Comments remain visible after disconnection.
- With both edit and comment access, `report_blocker` takes `id`, `blockerId`,
  `revision`, `reason` and `resolver`. Both cards must be open on this board.
  The report links the prerequisite in the discussion. Board and search
  summaries include active prerequisite IDs in `blockedBy`. A blocked card
  cannot be claimed through MCP. Completing its prerequisite releases that
  dependency and reopening it restores the dependency. Deleting the report
  removes the link. Duplicate and circular reports are rejected.
- A successful board tool call shows the latest activity for that connection
  for 12 seconds. Human avatar counts stay independent. Each initialized session
  has its own indicator, even under the same approval. Discovery, tool listing and ping do not access
  board content or create presence.
- Disconnecting in settings revokes both tokens and clears activity.
  The approving user can review the last 20 changes across their current
  memberships, including edits made before disconnection. Card names reflect
  the current title. Attribution is stored until the board is deleted.

## Server configuration

Set `MCP_ORIGIN` to the API origin without a path. In production an empty
value disables MCP. Use HTTPS outside local development. Set `FRONTEND_URL`
to the browser origin if it differs. Route `/agents/authorize` and
`/settings/agents` to the SPA. Route `/mcp`, `/oauth/*`, `/.well-known/oauth-*`
and `/api/*` to Agamemnon. Keep authorization headers, OAuth request bodies
and callback queries out of logs.

Send the returned `Mcp-Session-Id` header and the bearer token on requests
after initialization. Sessions expire after an hour of inactivity. On a 404
for an expired session, initialize again. Send DELETE to the same endpoint
with both headers to end one session without revoking its grant.

The server accepts one exact HTTP loopback redirect URI with an explicit
port per public client. Hosted callbacks and client secrets are unsupported.
Include the complete MCP resource URL in authorization, token exchange
and refresh requests. Authorization codes expire after 60 seconds, access
tokens after 15 minutes and rotating refresh tokens after 30 days of
inactivity. Reusing a spent refresh token revokes that connection.

## Verification

Run `go test ./...` in Agamemnon. With a dedicated test database and both
origins configured, run `bun run test:e2e tests/e2e/agent-presence.spec.ts`
in Odysseus. See [browser test setup](../tests/e2e/README.md).
