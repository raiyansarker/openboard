# HTTP and WebSocket API

The API is served by the same Worker as the UI. Every response carries `Cache-Control: no-store`.

## Conventions

- Bodies are JSON. `POST` requests must send `Content-Type: application/json`, otherwise `415`.
- Requests are capped at 128 KiB, checked against `Content-Length` and enforced again while streaming, to cover a lying header.
- `POST` requests must be same-origin: the `Origin` header, when present, has to match the request's own origin, otherwise `403`. This blocks naive cross-site writes without a token, because there are no accounts to tie a token to.
- Boards and cards are addressed by UUID. A malformed id is reported as `404` rather than `400` so probing tells you nothing.
- Errors are `{ "error": "<human readable message>" }`.

## Endpoints

| Method | Path                                          | Purpose                                      |
| ------ | --------------------------------------------- | -------------------------------------------- |
| `GET`  | `/api/boards`                                 | Board directory, most recently updated first |
| `POST` | `/api/boards`                                 | Create a board                               |
| `GET`  | `/api/boards/:boardId`                        | Board snapshot                               |
| `POST` | `/api/boards/:boardId`                        | Apply one command                            |
| `GET`  | `/api/boards/:boardId/live`                   | WebSocket upgrade                            |
| `GET`  | `/api/boards/:boardId/cards/:cardId/comments` | Paginated discussion                         |

### `GET /api/boards`

Returns `Board[]` ordered by `updatedAt` descending. Used for the board switcher.

### `POST /api/boards`

```json
{ "title": "Studio launch", "template": "kanban" }
```

`title` is 1–100 characters. `template` is `kanban` (four starter lists) or `blank`, defaulting to `kanban`. Responds `201` with a full `Snapshot`.

### `GET /api/boards/:boardId`

Returns a `Snapshot`:

```json
{
  "board": { "id": "…", "title": "…", "revision": 12, "createdAt": 0, "updatedAt": 0 },
  "lists": [{ "id": "…", "boardId": "…", "title": "To do", "color": "gray", "position": "a0" }],
  "cards": [{ "id": "…", "listId": "…", "position": "a0", "version": 1, "labels": [] }]
}
```

See [Data model](data-model.md) for every field.

### `POST /api/boards/:boardId`

Body is one command (below). Responds with the resulting `BoardEvent`:

```json
{
  "type": "change",
  "board": { "id": "…", "revision": 13, "…": "…" },
  "change": { "kind": "card.put", "card": { "id": "…", "…": "…" } }
}
```

The `change` is the smallest delta that brings a client up to date:

| Kind           | Payload |
| -------------- | ------- |
| `board.rename` | —       |
| `board.delete` | —       |
| `list.put`     | `list`  |
| `list.delete`  | `id`    |
| `card.put`     | `card`  |
| `card.delete`  | `id`    |

Comment commands are reported as `card.put`, because the only card-level effect is a new `commentCount` and `commentsRevision`.

### `GET /api/boards/:boardId/live`

Requires `Upgrade: websocket`, otherwise `426`. See the protocol below.

### `GET /api/boards/:boardId/cards/:cardId/comments?before=<revision>`

Returns the newest comments first, 30 per page:

```json
{
  "items": [
    {
      "id": "…",
      "author": "Noor",
      "body": { "type": "doc", "content": [] },
      "createdAt": 0,
      "revision": 4
    }
  ],
  "more": true
}
```

Pass the `revision` of the oldest item you hold as `before` to fetch the previous page. An invalid cursor is `400`.

## Commands

All commands are discriminated on `type` and validated with strict Zod objects, so unknown keys are rejected.

| Command          | Fields                     |
| ---------------- | -------------------------- |
| `board.rename`   | `title`                    |
| `board.delete`   | —                          |
| `list.create`    | `title`, `color`           |
| `list.update`    | `id`, `title`, `color`     |
| `list.move`      | `id`, `beforeId`           |
| `list.delete`    | `id`                       |
| `card.create`    | `listId`, `title`          |
| `card.update`    | `id`, `version`, `fields`  |
| `card.move`      | `id`, `listId`, `beforeId` |
| `card.delete`    | `id`                       |
| `comment.create` | `cardId`, `author`, `body` |
| `comment.delete` | `cardId`, `id`             |

Notes:

- `beforeId` is the id of the sibling the item should precede, or `null` for the end. Siblings keep their relative order; only the moved item's position changes.
- `color` is one of `gray`, `blue`, `violet`, `orange`, `green`, `rose`.
- `card.update.fields` accepts any non-empty subset of `title`, `description`, `labels`, `cover`, `dueDate`, `completed`, `checklist`. `description` may be plain text (up to 8000 characters) or a rich document; plain text clears the rich document. `cover` is one of `fold`, `bloom`, `orbit`, `tide`, `summit`, `weave`, or `null`.
- `author` is a free-form display name, 1–36 characters. There is no authentication.
- `comment.create.body` must contain visible text.

Example:

```bash
curl -X POST http://localhost:5173/api/boards/$BOARD_ID \
  -H 'Content-Type: application/json' \
  -d '{"type":"card.move","id":"'$CARD_ID'","listId":"'$LIST_ID'","beforeId":null}'
```

## WebSocket protocol

Connect with the board revision you already hold:

```
wss://<host>/api/boards/<boardId>/live?since=<revision>
```

`since` is `-1` when you have no snapshot. The server then either replays what you missed or tells you to refresh. Frames are JSON objects on the server side, and a bare string from the client.

### Server to client

| Message                                         | Meaning                                                           |
| ----------------------------------------------- | ----------------------------------------------------------------- |
| `{ "type": "change", "board": …, "change": … }` | A committed mutation. Apply by revision.                          |
| `{ "type": "ready", "revision": n }`            | You are caught up at revision `n`.                                |
| `{ "type": "refresh" }`                         | Replay was impossible. Re-read the board over HTTP and reconnect. |
| `{ "type": "presence", "count": n }`            | Number of open sockets in this room.                              |

### Client to server

| Frame  | Meaning                                                                                  |
| ------ | ---------------------------------------------------------------------------------------- |
| `ping` | Heartbeat. Answered with `pong` by the runtime's auto-response, without waking the room. |

Any other inbound frame closes the socket with code `1008`. Writes always go through the HTTP API, so the socket stays a pure broadcast channel and can hibernate.

### Close codes

| Code   | Reason                                     |
| ------ | ------------------------------------------ |
| `1000` | Board deleted.                             |
| `1008` | Unexpected client message.                 |
| `1011` | Delivery to that socket failed; reconnect. |

## Status codes

| Code  | When                                                         |
| ----- | ------------------------------------------------------------ |
| `400` | Malformed JSON, failed validation, bad comment cursor        |
| `403` | Cross-origin write                                           |
| `404` | Unknown board, list or card, or a malformed id               |
| `409` | Stale card version, or the destination of a move disappeared |
| `413` | Body over 128 KiB                                            |
| `415` | Missing or wrong `Content-Type`                              |
| `426` | Not a WebSocket upgrade                                      |
| `500` | Unexpected failure; the message is deliberately generic      |
