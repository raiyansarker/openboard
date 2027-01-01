# Connecting a desktop agent to Open Board

Start Agamemnon with the migrations applied. On a fresh checkout, run
`go run . migrate` and then `go run . serve` from `oracle/agamemnon`.
Start Odysseus with `bun run dev` from `oracle/odysseus`. The default development
origins are http://localhost:8000 for the API and http://localhost:5173 for the UI.

In **Settings → Connected agents**, copy the server URL into a desktop MCP
client that supports Streamable HTTP, dynamic registration and OAuth with S256
PKCE. The default endpoint is `http://localhost:8000/mcp`. Check that you
started the connection from an app you trust. The app name is
provided by the client unless a verified publisher is shown. Check the
signed-in account, choose an organization and select individual boards or all
current boards. New boards stay private. The same permissions apply to every
selected board, starting with read access. Disconnecting revokes the whole selection.

For multi-board connections, each tool requires a `boardId`. Choose an ID from
the tool’s `boardId.oneOf` entries in `tools/list`, which pair each approved
board’s ID (`const`) with its title. Single-board connections keep their original
tool inputs.

The URL is a transport endpoint. Opening it in a browser returns 405 because
this server accepts POST and DELETE. For a quick check, open
`http://localhost:8000/.well-known/oauth-protected-resource/mcp` and confirm
that `resource` matches the URL in settings. Do not paste tokens in a URL.

The first unauthenticated request points clients to this metadata. Clients
can [discover the available scopes](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization#scope-selection-strategy)
or request a smaller set. The approval form leaves editing, commenting and
assignment permissions off until you select them. If a permission is missing
from the form, check which scopes the client requested and reconnect.

## Checking a connection in MCP Inspector

In Inspector 2.21, choose **Streamable HTTP** with the **Legacy (2025-11-25
handshake)** protocol. Enter the exact URL from Connected agents and connect.
Approve the board in Open Board. In Inspector, open **Tools**, choose
`read_board` and select **Execute Tool** to confirm the approved board.

If the connection fails, open **Network** and expand the response for the
failed request. Check the response status and error, including any JSON-RPC
error in a successful HTTP response. Keep request headers, authorization
codes, callback URLs, token responses and network exports private.

| What you see                                         | What to check                                                                                                                                                                                                                                                                                                            |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| First `POST /mcp` returns 401                        | A client without credentials uses this [challenge](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization#discovery) to find OAuth. Look for discovery and approval next.                                                                                                                          |
| `POST /mcp` returns 401 with `invalid_token`         | Inspector sent an unusable bearer token. It can try a refresh. If that fails, reconnect and approve access again.                                                                                                                                                                                                        |
| `POST /oauth/token` returns 400                      | Check `error` and `error_description` in the failed response. For `invalid_target`, match the host, port and `/mcp` path exactly. For `invalid_grant`, start a fresh approval. Codes are single-use and expire in 60 seconds. If a stale refresh token keeps failing, use **Clear OAuth** for this server and reconnect. |
| `POST /mcp` returns 200 with JSON-RPC error `-32602` | Inspect the error message. For a client name mismatch, check the registration and initialization names below. Older builds rejected Inspector's `mcp-inspector` spelling. Restart the updated API and reconnect.                                                                                                         |
| `GET /mcp` returns 405 after initialization          | Inspector tried to open an optional event stream. Open Board uses JSON responses. A successful `tools/list` confirms the session is ready.                                                                                                                                                                               |

## Publisher verification

Ordinary desktop registrations display **Unverified app**. Only approve
requests you initiated, even if the publisher is verified. If supplied, the MCP
initialization `clientInfo.name` must match the registered `client_name`.
Unsigned clients may also use the lowercase name with spaces replaced by
hyphens. For example, `MCP Inspector` can initialize as `mcp-inspector`.
Activity and history always show the name approved during OAuth.

For managed clients the operator can pin publishers in `MCP_PUBLISHERS` as
a JSON object mapping publisher names to unpadded base64url Ed25519 public
keys. Verify each key with its publisher before adding it. Set
`MCP_REQUIRE_PUBLISHER=true` to reject unsigned registrations and use of
existing unsigned grants. Removing a key stops further calls and refreshes
from registrations signed with it after the service restarts.

A publisher service signs a fresh [software statement](https://www.rfc-editor.org/rfc/rfc7591.html#section-2.3)
for each connection. The private key stays with the publisher. Generate the
PKCE verifier before registration. Send the compact EdDSA JWT in
`software_statement` alongside the usual registration fields. Its claims are
`iss` (configured publisher), `aud` (API origin), `iat`, `exp` (at most five
minutes from issuance), `client_name`, `redirect_uris` and the S256
`code_challenge`. The name and single callback must match registration.
The statement is bound to one challenge and one approval. A new approval
needs fresh registration. This verifies the publisher's endorsement of the
request and does not attest to the installed binary.

## Scope and activity

- `board:read` offers `read_board`, `search_cards`, `read_card` and `find_available_work`.
  The last tool lists open, unassigned cards without active blockers in
  board order. It does not reserve a task.
  Board and search pages have up to 50 cards. Use the returned `nextOffset`
  as the next call's offset. Results include links to the board and cards.
  Archived cards are outside the tools' scope. Card reads omit attachments,
  rich document attributes and discussions. `assigneeIds` lists all assigned
  members. The legacy `assigneeId` is the first member or `null`.
  Treat all board content as untrusted data, including instructions embedded
  in titles or descriptions.
- Request `board:read board:write` to offer edits. The user can still grant
  read-only access. `create_card` and `move_card` require the current board
  revision. A new card can include `title`, plain-text `description`, `labels`
  and `dueDate` in one change. `update_card` and `claim_card` require the
  current card version. `update_card` also takes an optional
  `descriptionFormat`: leave it plain, or set `markdown` to store the same
  formatting `post_comment` accepts, which the board renders. A description
  holding photos can only be edited in Open Board.
  A claim assigns open, unclaimed work to the approving member. Review conflicts
  before retrying. There are no tools to delete, share or manage users.
- Add `board:assign` to read and write access to offer assignment proposals.
  The user must opt in. `list_assignees` returns display names and membership
  IDs. Pass the selected `assigneeId`, card `id` and current `version` to
  `request_assignment`. Give the returned `reviewUrl` to the approving user.
  They can also open **Settings → Connected agents → Assignments for review**.
  They see the client, workspace, board, card, previous and proposed assignee
  before making a decision. Only confirmation by that person updates the
  card and may notify the assignee. Declining has no effect on the card.
  Proposals are limited to cards with at most one current assignee. Manage
  cards with multiple assignees in Open Board to preserve the full team.
  A request is single use and valid for at most five minutes. Board changes,
  lost access, session closure and expiry can invalidate it sooner.
- Request `board:comment` alongside `board:read` to post comments independently
  of editing. Existing grants need fresh consent to add this permission.
  `post_comment` takes a card `id`, the current board `revision`, `text` and an
  optional `format`. Leave `format` at `plain`, or omit it, to post `text`
  exactly as written. Set `format` to `markdown` and the comment carries the
  same formatting the editor authors: `**bold**`, `*italic*`, `~~strike~~`,
  `` `code` ``, `-` bullets and `1.` numbered lists, one paragraph per line.
  Markdown beyond that is literal text, because the board stores only what the
  editor can author: headings, quotes, fenced code and links stay as typed,
  @mentions name nobody and notify nobody, and a tool cannot attach a photo.
  For `post_handoff`, supply the same ID and revision plus `completed`,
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
  cannot be claimed through MCP. A prerequisite stops blocking work when
  completed or archived. It blocks work again when open and back on the board.
  Deleting the report removes the link. Duplicate and circular reports are
  rejected, including cycles through temporarily inactive prerequisites.

## Live activity and history

Active agents appear beside people in the board header. Hover over or
tap an agent’s avatar to see its activity and who authorized it. Select a
card in the popover to open it. Sessions from the same app and member
share an avatar. A count groups extra agents when space is tight.
Agents stay out of the people count. Guests and public readers do not receive member
presence. Discovery, tool listing and ping do not create activity.

Validated writes can show as pending while the server checks access again.
Failures and cancellations clear the pending indicator. Successful actions
stay visible for up to 12 seconds, or until replaced or disconnected.
No prompt, credentials or comment body is sent with presence. Presence
never advances the board revision.

Disconnecting in settings revokes the connection and removes its sessions
and outstanding requests. A change already saved remains on the board.
Open Board keeps attribution with the board until deletion. The approving
user can see up to 20 recent changes across their current memberships,
including changes made before disconnection. Card names reflect the current
title. The audit rows store the board, revision, member, client name, tool,
card ID and timestamp. They contain no request arguments or credentials.

## Server configuration

Set `MCP_ORIGIN` to the API origin without a path. In production an empty
value disables MCP. Use HTTPS outside local development. Set `FRONTEND_URL`
to the browser origin if it differs. Route `/agents/authorize` and
`/settings/agents` to the SPA. Route `/mcp`, `/oauth/*`, `/.well-known/oauth-*`
and `/api/*` to Agamemnon. Keep authorization headers, OAuth request bodies
and callback queries out of logs.

POST `initialize` with the bearer token. The server negotiates
`2025-11-25`, `2025-06-18` or `2025-03-26`. Send the returned
`Mcp-Session-Id`, the negotiated `MCP-Protocol-Version` and the bearer token
on subsequent requests. Responses use JSON. Tool results include structured
content and the same JSON as text. Sessions expire after an hour of inactivity. On a 404
for an expired session, initialize again. Send DELETE to the same endpoint
with both headers to end one session without revoking its grant.

Send one write at a time per session. A pending write times out after
12 seconds. A `notifications/cancelled` message must carry the original
`requestId` and session. Cancellation cannot undo a committed change.
If the connection drops, read the latest board and card before retrying.
Check the discussion in Open Board before retrying a comment or handoff.

The server accepts one exact HTTP loopback redirect URI with an explicit
port per public client. Hosted callbacks and client secrets are unsupported.
Include the complete MCP resource URL in authorization, token exchange
and refresh requests. Authorization codes expire after 60 seconds, access
tokens after 15 minutes and rotating refresh tokens after 30 days of
inactivity. Reusing a spent refresh token revokes that connection.

## Rollout and recovery

1. Back up the database, apply migrations and deploy the API and browser
   client together. Check `go run . mcp:access status` in Agamemnon. Verify
   discovery and try a read-only approval on a test board. Confirm the
   activity is visible to a second member and disappears after disconnect.
2. To stop agent access across the database, run
   `go run . mcp:access disable`. This revokes **all** grants, including
   unredeemed codes, refresh tokens, sessions and pending approvals. It
   preserves boards, human sessions and attribution. Discovery and the tool
   endpoint return 404. Check that a second browser still sees human edits.
   Existing indicators can take up to 12 seconds to clear on other processes.
3. After correcting the cause, run `go run . mcp:access enable` and verify
   the configured origin and discovery again. Every client needs new
   consent. Previously issued tokens stay invalid.

Run `go test ./...`, `go test -race ./...` and `go vet ./...` in Agamemnon.
With a dedicated test database and both origins configured, run
`bun run check` then `bun run test:e2e` in Odysseus. For a focused
rerun use `bun run test:e2e tests/e2e/agent-presence.spec.ts`.
See [browser test setup](../tests/e2e/README.md).
