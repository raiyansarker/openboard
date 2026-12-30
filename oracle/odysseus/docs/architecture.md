# Architecture

OpenBoard is a single Cloudflare Worker. TanStack Start renders the UI and serves the HTTP API, and one Durable Object per board owns that board's writes. D1 is the source of truth; the Durable Object is the ordering authority in front of it.

```
browser ──► Worker (TanStack Start) ──► Durable Object "BoardRoom" ──► D1
              SSR + HTTP API              one instance per board      boards, lists,
              WebSocket upgrade ────────► serialized writes           cards, comments
                                          + event log
```

## Live workspace subscriptions

On supported browsers a SharedWorker opens one browser WebSocket per active membership at `/api/workspace/live`. Each tab gets a private port. The Worker forwards each board subscription to its own BoardRoom socket so revision replay, chat, presence and access checks stay independent. Five board tabs share the browser transport but retain five upstream board subscriptions. Unsupported browsers and failed handshakes fall back to direct room connections.

Visible tabs use Web Locks to elect an inbox subscriber and BroadcastChannel to forward change signals. InboxRoom checks active sessions and sends only an invalidation after a write. The badge fetches a count and the open inbox fetches its current page. Focus, reconnection and a missing heartbeat trigger reconciliation. The direct inbox endpoint is `/api/inbox/live`.

## Authorization

See the [authorization inventory and agent handoff](authorization.md) for role limits, command coverage and pending decisions.

[The shared permission policy](../src/domain/permissions.ts) defines board grants and uses Better Auth’s organization roles on both the client and server. Every new board command needs an entry in the grant table. All three roles can edit boards, delete cards, post comments, react and delete their own comments. Only admins and owners can delete boards or lists. HTTP and live requests use the same [membership selection](../src/server/membership.ts). OpenBoard has no command to edit a posted comment.

The UI checks the policy to show controls. The server uses the role from the current membership, scopes database queries to the organization and checks each command again in the board room before writing. Better Auth enforces organization changes, including ownership safeguards. A shared link never grants membership.

Public and guest pages read a limited projection from [public-board.ts](../src/server/public-board.ts). Each query, including media and discussion reads, checks the publication key or the verified account’s current grant. These pages refresh on visibility changes and every 30 seconds while visible. They receive no workspace replay, presence or chat. A guest edit passes through the same board room as a member edit. The room rechecks the session, accepted editor grant and [allowed commands](../src/domain/guests.ts) before writing. The guest receives an acknowledgement and reloads the projection.

Better Auth handles organization invitations. The board guest API handles single-board invitations. Both save the invitation before reserving an email attempt in D1. [The mail helper](../src/server/invitation-mail.ts) registers the Loops request and status update with `waitUntil`. The HTTP response can finish while email is in flight. See [invitation email](development.md#invitation-email) for setup and failure handling.

## Why a Durable Object

A board is a small domain with a strict invariant: every accepted mutation advances the board's `revision` by exactly one, and every connected tab must see those revisions in order. D1 alone cannot give that. Two concurrent requests could each read the same neighbours, compute the same insertion point and both commit.

So writes are funnelled through `BoardRoom` (`src/server/board-room.ts`), addressed by `BOARD_ROOMS.getByName(boardId)`. The object:

- runs each mutation inside `ctx.blockConcurrencyWhile`, making writes to one board sequential;
- validates that it really is the room for the requested board, rejecting mismatched ids;
- broadcasts the resulting event to every connected socket;
- keeps a bounded replay log so reconnecting clients can catch up.

Reads do not need the object. They go straight to D1 through a batched snapshot query.

## The write path

1. The client posts a command to `POST /api/boards/:boardId`.
2. `parseCommand` in `src/server/api.ts` checks origin, content type, the 128 KiB command cap and the Zod schema in `src/domain/commands.ts`. For multipart requests the Worker also checks photo count, byte limits, signatures and references in the submitted document.
3. `changeBoard` forwards the command to the board's Durable Object.
4. `BoardRoom.apply` enters `blockConcurrencyWhile` and calls `mutate` (`src/db/mutate.ts`).
5. `mutate` reads the current board, computes positions, and commits with `db.batch([...])` — the board revision bump plus the affected rows in one transactional batch. A failed batch never consumes a revision.
6. `mutate` returns a `BoardEvent`: the new board state and a single `change` describing what happened.
7. The room serializes that event, appends it to the replay log, and sends it to every socket. On a board delete it clears the log and closes each socket with code `1000`.
8. The requesting client receives the same event as its HTTP response, which it applies locally. The socket copy that follows is recognised as already applied.

Because the HTTP response and the socket frame can arrive in either order, applying an event is idempotent: anything at or below the current revision is ignored (`src/domain/sync.ts`).

## Revisions and the event log

`boards.revision` starts at `0` and increments by one per accepted mutation. It is the board's logical clock and the only ordering the client trusts.

The room stores recent events in its own SQLite storage:

```sql
CREATE TABLE events (revision INTEGER PRIMARY KEY, message TEXT NOT NULL)
```

Only the newest `historySize` (100) rows are kept, so the log is a replay cache, not a history. Every successful write deletes rows older than `revision - 100`.

## The read and catch-up path

A client opens `GET /api/boards/:boardId/live?since=<revision>` and the room upgrades it:

1. Under the same concurrency gate, it loads the board to read the current revision.
2. If the client is behind and the gap is covered by contiguous log rows — `canReplay` checks `current - since === rows.length` and that the revisions are consecutive — the room replays those events and then sends `{ type: 'ready', revision }`.
3. Otherwise it sends `{ type: 'refresh' }`, and the client re-reads the board over HTTP and reconnects from the new revision.

Joining happens under the gate as well, so no event can slip between the revision check and socket registration. The Worker passes the authenticated session ID to the room. Socket attachments retain the board and session IDs across hibernation. The room checks session expiry and active organization membership before replay and on writes and presence updates. Presence merges tabs by membership ID.

`loadBoard` (`src/db/boards.ts`) reads board, lists and cards in a single D1 batch, so a snapshot is always internally consistent.

## Client sync loop

`useBoard` (`src/client/use-board.ts`) owns the socket lifecycle:

- On connect it sends `?since=` the revision it holds, so a short disconnect costs a replay, not a reload.
- A `gap` from `applyEvent` triggers an immediate reconnect, which will fall back to a snapshot read.
- Failures back off exponentially: `min(15s, 400ms × 2^attempts)` plus jitter.
- Every 20s the client sends `ping`; the room's built-in auto-response replies `pong` without waking it. Silence for more than 50s forces a reconnect.
- Browser `online`/`offline`, `pagehide`/`pageshow` and `visibilitychange` all pause or resume the connection, so a background tab does not hold a dead socket.
- Every third consecutive failure also re-reads the board over HTTP, because a deleted board cannot be distinguished from a network error at the WebSocket upgrade.

The UI renders the connection state directly: `live` with the people online, `offline`, or `deleted`.

## Conflict handling

Two independent counters keep unrelated edits from colliding:

- `cards.version` guards card content. `card.update` must send the version it read; a mismatch returns `409` ("This card was edited elsewhere") instead of overwriting.
- `cards.commentsRevision` records the revision of the last comment change. Discussion updates bump that, not `version`, so commenting never invalidates someone's open editor.
- Moving a card changes only `listId` and `position`, leaving `version` untouched, so a drag never discards unsaved edits.

## Photos and caching

The editor shows local object URLs and prepares large images in the browser. Saving sends only new files still referenced by the document. The room verifies ownership, updates the document and adds or removes photos in a single D1 batch.

The Worker fills the named [Workers Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/) cache `openboard-photos` after a successful upload and on read misses. Entries use the board, card, photo and upload revision, with a one-day lifetime in the local data center. No extra Wrangler binding is required.

Each GET verifies ownership and the upload revision in D1 before returning a cached body or a browser `304`. A hit avoids fetching the blob. Deletion makes the previous key inaccessible even in other data centers. A later upload with the same ID gets a new key and ETag. D1 remains the fallback if the cache is unavailable.

## Drag previews

`groupCards` (`src/domain/placement.ts`) projects a drop onto a copy of the current grouping. It never writes to the store and never invents a rank — the real position is calculated by the server. If a collaborator deletes the destination list mid-drag, the projection is discarded and the canonical order wins.

## Interface primitives

The [UI SDK](https://ui-sdk.dev) dialog handles focus trapping, dismissal and scroll locking through `Modal` in `src/components/primitives.tsx`. The card sheet sets the focus destination to the last card viewed. The editor and creation form share the calendar, label combobox and cover picker in `src/components/card-fields.tsx`. The new card title is ready while the optional fields load.

`CardFace` renders each card in the list, drag overlay and settings preview. Only the live list passes the click and drag handlers. Settings uses the board subscription for appearance changes and renders a fixed set of sample cards in the preview. Relative due dates use one local date per view, with a fixed calendar label for the server render.

Cards use `@dnd-kit/core` and list headings use `@dnd-kit/sortable`. During a list drag the pointer selects the nearest horizontal slot. `projectLists` keeps a drop visible while waiting for the server. Dragging, menu actions and keyboard moves all submit the same `beforeId` commands.

## Keyboard and startup behavior

Board and sheet commands use [TanStack Hotkeys](https://tanstack.com/hotkeys/latest/docs/framework/react/guides/hotkeys). Board shortcuts pause when a panel, menu or drag owns the keyboard. The sheet scopes its navigation keys to its own element. Text fields keep editing keys. List and card buttons pass navigation to `boardStep`, which operates on the visible, filtered rows.

`src/client/shortcuts.ts` handles the single-key preference, search result navigation and form submission. Each card, comment and reply form handles its own submit shortcut before the rich editor can interpret the key as a line break. The handler checks DOM containment because events from a portaled picker can reach the React parent form. Keep the [keyboard guide](using-openboard.md#keyboard-shortcuts), Help panel and keyboard tests in sync.

During initial rendering, the board route briefly listens for clicks on server-rendered card, comment and add-card buttons. It replays the last pending click once the board mounts, provided the original button is still connected. It never queues a data change. The hydration tests delay script requests so this path runs reliably.

## Source map

```
src/
  server.ts               Worker entry: TanStack handler + BoardRoom export
  server/board-room.ts    The per-board Durable Object
  server/api.ts           HTTP handlers, validation, origin checks
  server/uploads.ts       Bounded request parsing and image type checks
  server/photos.ts        Photo reads and Worker cache
  server/queries.ts       SSR loaders for the board page and index
  routes/                 TanStack file routes (pages + /api endpoints)
  db/schema.ts            Drizzle tables, indexes, foreign keys
  db/boards.ts            Snapshot, directory, comments reads
  db/mutate.ts            Command → row writes → event
  domain/                 Shared model, commands, ordering, sync, rich text
  client/                 Socket loop, API client, workspace context
  components/             Board, columns, cards, panels, editor
```
