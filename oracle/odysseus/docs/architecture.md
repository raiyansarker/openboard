# Architecture

Open Board is one product in two apps. **Agamemnon** is the Go API: it answers JSON,
upgrades the board WebSocket and keeps its data in SQLite. **Odysseus** is the
TanStack Start client in SPA mode: it renders the UI and calls the API origin named
by `VITE_API_URL`. The [MIGRATION.md](../../MIGRATION.md) ledger records what the
rewrite replaced along the way.

```text
browser ──► Odysseus (TanStack Start SPA) ──► Agamemnon (Go) ──► SQLite
            Vite build, dist/client           routes + handlers    one file, WAL
            WebSocket ──────────────────────► /api/boards/{board}/live
                                                queue worker ────► Loops email
```

## Board writes

A board command is a JSON or multipart `POST /api/boards/{board}` (`routes/api.go`,
`handlers/boards/boards.go`). Validation rejects unknown keys, checks the request
origin and content type, and caps the payload; multipart requests also check photo
count, byte sizes and signatures sniffed from the bytes.

The write itself is one database transaction (`handlers/boards/commands.go`):

1. read the board inside the transaction;
2. apply the command, computing list or card order as needed;
3. advance `boards.revision` by exactly one;
4. append a `board_events` row holding the payload verbatim;
5. return the new board state and the change, then wake live sockets.

Only the newest 100 events are kept (`historySize`), so the table is a replay cache
rather than a history. Pruning runs inside the same transaction that appends.

Concurrency is the database's, not an application lock layer. The SQLite driver
opens transactions with `_txlock=immediate`, which takes the write lock at `BEGIN`,
and `busy_timeout(5000)` makes a second writer wait instead of interleaving its
read of the revision. There is no per-board mutex, actor or single-writer
goroutine; the hub in `live/hub.go` holds a mutex only over its in-memory room map
and exists to coalesce wake-ups.

Card content carries a second guard: `card.update` must send the `version` it read,
and a mismatch returns `409` ("This card was edited elsewhere") instead of
overwriting (`handlers/boards/cards.go`).

## Live board subscriptions

A client opens `GET /api/boards/{board}/live?since=<revision>`
(`handlers/boards/live.go`) with a matching `Origin` header. Each socket runs a
20-second tick that re-reads presence and re-authorizes the session, so a role
change or revocation lands without waiting for a reconnect. Wakes are coalesced:
one pending wake per socket, however many writes land.

Frames sent to the client are `change`, `access`, `presence`, `revision`, `ready`,
`refresh` and `chat`; the client's union lives in `src/domain/model.ts`.

Presence is stored, not remembered: each tab owns a lease row in `board_connections`
with a 60-second expiry that a heartbeat renews, and `presence.go` projects the
people and agents currently holding one.

Replay lives in `handlers/boards/replay.go`. When the requested cursor is behind and
the gap is covered by contiguous events, the server writes those payloads verbatim
and then `{"type":"ready","revision":n}`. When the cursor is ahead of the board or
the gap exceeds the retained 100 events, it sends `{"type":"refresh"}` and the
client re-reads over HTTP. Replay requires live lease rows, so a stale tab cannot
pull a log for a board it no longer holds.

Chat uses the same socket (`handlers/boards/chat.go`) and answers `ping` with
`pong` without touching the database.

The notification badge and an open inbox agree through BroadcastChannel and Web
Locks in `src/client/live-inbox.ts`: the badge polls
`/api/notifications/unread`, announces changes to other tabs, and the open page
refetches its current page when it hears one.

## Authorization

See the [authorization inventory and agent handoff](authorization.md) for role
limits, command coverage and pending decisions.

[The shared policy](../src/domain/permissions.ts) defines board grants for the UI —
which controls to show, which shortcut to offer. The server never trusts it:
Agamemnon resolves the membership from the session, scopes every query to the
organization and checks the command again inside the transaction
(`oracle/agamemnon/policies/board.go`). All three roles can edit boards, delete
cards, post comments, react and delete their own comments; only admins and owners
can delete boards or lists. There is no command to edit a posted comment.

Public and guest pages read a limited projection built by Agamemnon
(`handlers/boards/sharing.go`, `guests.go`). Each query, including media and
discussion reads, checks the publication key or the verified account's current
grant, and an audience-specific policy runs before any read. A shared link never
grants membership. These pages poll on visibility changes and every 30 seconds
while visible; they receive no replay, presence or chat.

A guest edit passes through the same command path as a member edit, rechecking the
session, the accepted editor grant and the allowed commands before writing. The
guest receives an acknowledgement and reloads the projection.

Invitations are saved before an email attempt is queued, and the API response can
finish while delivery is in flight. See [invitation email](development.md#invitation-email).

## Conflict handling

Two independent counters keep unrelated edits from colliding:

- `cards.version` guards card content. `card.update` must send the version it read;
  a mismatch returns `409` instead of overwriting.
- `cards.comments_revision` records the revision of the last comment change.
  Discussion updates bump that, not `version`, so commenting never invalidates
  someone's open editor.
- Moving a card changes only `list_id` and `position`, leaving `version` untouched,
  so a drag never discards unsaved edits.

## Client sync loop

`useBoard` (`src/client/use-board.ts`) owns the socket lifecycle:

- On connect it sends `?since=` the revision it holds, so a short disconnect costs
  a replay, not a reload.
- A `gap` from `applyEvent` triggers an immediate reconnect, which falls back to a
  snapshot read.
- Failures back off exponentially: `min(15s, 400ms × 2^attempts)` plus jitter.
- Silence for more than 50s forces a reconnect.
- Browser `online`/`offline`, `pagehide`/`pageshow` and `visibilitychange` all pause
  or resume the connection, so a background tab does not hold a dead socket.
- Every third consecutive failure also re-reads the board over HTTP, because a
  deleted board cannot be distinguished from a network error at the WebSocket
  upgrade.

The UI renders the connection state directly: `live` with the people online,
`offline`, or `deleted`.

## Photos and storage

The editor shows local object URLs and prepares large images in the browser. Saving
sends only new files still referenced by the document, as multipart parts on the
same board POST: at most 512 KiB each, at most seven of them, and the type is
sniffed from the bytes rather than trusted from the upload (`handlers/boards/photos.go`).

Bytes are written to a storage disk — `photos/<card>/<id>-<ULID>.<ext>` and
`covers/<board>/<ULID>.<ext>` — and the row keeps only the key. Reads verify
ownership and redirect to the disk's public URL, or to a 12-hour temporary URL when
the disk has no public base. The application adds no cache of its own: API responses
are `Cache-Control: private, no-store`, and an `ETag` comes from the disk, which can
be S3-compatible (the example environment points one disk at R2).

Deleting a card removes the row and its keys in the same transaction. A later
upload gets a new key, so a stale URL cannot serve the replacement.

## Drag previews

`groupCards` (`src/domain/placement.ts`) projects a drop onto a copy of the current
grouping. It never writes to the store and never invents a rank — the real position
is calculated by the server. If a collaborator deletes the destination list
mid-drag, the projection is discarded and the canonical order wins.

## Interface primitives

The [UI SDK](https://ui-sdk.dev) dialog handles focus trapping, dismissal and
scroll locking through `Modal` in `src/components/primitives.tsx`. The card sheet
sets the focus destination to the last card viewed. The editor and creation form
share the calendar, label combobox and cover picker in `src/components/card-fields.tsx`.
The new card title is ready while the optional fields load.

`CardFace` renders each card in the list, drag overlay and settings preview. Only
the live list passes the click and drag handlers. Settings uses the board
subscription for appearance changes and renders a fixed set of sample cards in the
preview. Relative due dates use one local date per view, with a fixed calendar label
for the static build.

Cards use `@dnd-kit/core` and list headings use `@dnd-kit/sortable`. During a list
drag the pointer selects the nearest horizontal slot. `projectLists` keeps a drop
visible while waiting for the server. Dragging, menu actions and keyboard moves all
submit the same `beforeId` commands.

## Keyboard and startup behavior

Board and sheet commands use [TanStack Hotkeys](https://tanstack.com/hotkeys/latest/docs/framework/react/guides/hotkeys).
Board shortcuts pause when a panel, menu or drag owns the keyboard. The sheet scopes
its navigation keys to its own element. Text fields keep editing keys. List and card
buttons pass navigation to `boardStep`, which operates on the visible, filtered rows.

`src/client/shortcuts.ts` handles the single-key preference, search result navigation
and form submission. Each card, comment and reply form handles its own submit
shortcut before the rich editor can interpret the key as a line break. The handler
checks DOM containment because events from a portaled picker can reach the React
parent form. Keep the [keyboard guide](using-openboard.md#keyboard-shortcuts), Help
panel and keyboard tests in sync.

During initial rendering, the board route briefly listens for clicks on
server-rendered card, comment and add-card buttons. It replays the last pending click
once the board mounts, provided the original button is still connected. It never
queues a data change. The hydration tests delay script requests so this path runs
reliably.

## Source map

```text
oracle/agamemnon/          Go API (module "app")
  routes/                  Web, API and agent route tables
  handlers/boards/         Board commands, replay, presence, chat, photos, sharing
  handlers/agents/         MCP endpoints and approvals
  policies/                Server-side grants and audience checks
  live/                    Wake-up hub for board sockets
  database/migrations/     Forward-only schema, applied with `go run . migrate`
  mails/, mailer/, mail/   Transactional email types and the Loops mailer
  jobs/, commands/         Queue work, digests, seeding, mail:test

oracle/odysseus/           TanStack Start client (SPA)
  src/routes/              TanStack file routes (pages)
  src/components/          Board, columns, cards, panels, editor
  src/client/              API client, socket loop, workspace context
  src/domain/              Shared model, ordering, sync, rich text, permissions
  emails/                  Loops designs the API sends
  tests/                   Vitest unit tests and the Playwright UI suite
```
