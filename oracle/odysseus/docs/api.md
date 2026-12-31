# HTTP and WebSocket API

The API is served by Agamemnon on the same origin as the UI. Every API response carries `Cache-Control: private, no-store`.

Requests under `/api/boards` and WebSocket upgrades require an Agamemnon session cookie and a current organization membership. Writes also send the CSRF token from `GET /api/csrf-cookie` as `X-XSRF-TOKEN`. Signed-out requests receive `401` and users without memberships receive `403`. The directory and board creation use the active organization. Both accept an optional `X-OpenBoard-Organization` header and return `409` if another tab has changed the active team. Boards outside it return `404`. Without a valid active selection the earliest current membership is used. Only owners and admins can publish, manage guests or delete boards and lists. All members can issue `card.delete`, which also removes the discussion. Denied commands return `403` without advancing the revision.

## Conventions

- Use `application/json` for commands or `multipart/form-data` for commands that include new photos.
- The JSON limit is 128 KiB. Multipart requests allow another 7 × 512 KiB for files and 16 KiB for framing. The API checks both `Content-Length` and bytes read.
- `POST` requests must be same-origin: the `Origin` header, when present, has to match the request's own origin, otherwise `403`.
- Boards and cards are addressed by UUID. A malformed id is reported as `404` rather than `400` so probing tells you nothing.
- Errors are `{ "error": "<human readable message>" }`.

## Endpoints

| Method         | Path                                                 | Purpose                                      |
| -------------- | ---------------------------------------------------- | -------------------------------------------- |
| `GET`          | `/api/boards`                                        | Board directory, most recently updated first |
| `POST`         | `/api/boards`                                        | Create a board                               |
| `GET`          | `/api/boards/:boardId`                               | Board snapshot                               |
| `POST`         | `/api/boards/:boardId`                               | Apply one command                            |
| `GET`          | `/api/boards/:boardId/live`                          | WebSocket upgrade                            |
| `GET`          | `/api/boards/:boardId/cards/:cardId/comments`        | Paginated discussion                         |
| `GET`          | `/api/boards/:boardId/cards/:cardId/photos/:photoId` | Inline photo                                 |
| `GET`          | `/api/boards/:boardId/cover`                         | The board's uploaded picture                 |
| `GET` / `POST` | `/api/boards/:boardId/guests`                        | List or manage board guests                  |
| `GET`          | `/public/:key` and `/public-media/:key/:file`        | Published board page and pictures            |
| `GET`          | `/shared/:key` and `/shared-media/:key/:file`        | Recipient page and authorized pictures       |
| `POST`         | `/shared/:key`                                       | Accept, decline or submit an editor command  |

### Sharing

The manager endpoint returns `{ guests, mailEnabled }`. A guest row includes `id`, `email`, `role`, `accepted`, `expiresAt` in Unix milliseconds and `delivery` (`queued`, `sent`, `failed`, `unknown` or `null`). The four same-origin JSON actions have a 2 KiB limit.

| Action   | Fields                                      | Result                                                                                   |
| -------- | ------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `invite` | `email`, `role` set to `viewer` or `editor` | `201` with `{ id, mail }`. Existing members and guests return `409`.                     |
| `resend` | `id`                                        | Refreshes a pending invitation and returns `{ id, mail }`. Disabled email returns `503`. |
| `role`   | `id`, `role`                                | Updates a pending or accepted role.                                                      |
| `revoke` | `id`                                        | Removes a pending or accepted grant.                                                     |

Use `type` for the action, for example `{ "type": "invite", "email": "reader@example.com", "role": "viewer" }`. The return value `mail` is `queued`, `limited`, `disabled` or `failed`. The link remains usable when email is unavailable. Only the matching verified account can review and accept an unexpired invitation.

`POST /shared/:key` accepts `{ "type": "accept", "role": "viewer" }` with the offered role, `{ "type": "decline" }`, or `{ "type": "edit", "command": … }`. Success returns `{ "ok": true }`. Guest editors can issue `list.create`, `list.update`, `card.create` without an assignee, `card.move` and `card.update` limited to `title`, `completed`, `dueDate` and `checklist`. The room rejects disallowed commands and rechecks the grant. Guest responses omit the workspace event.

Published links and guest links use separate UUIDs. For either media route, `:file` is `cover` or a photo UUID. Each read checks the link and, for guest media, the accepted account. Missing or revoked links and unavailable media return `404`. The page and media responses use `no-store`.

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
  "lists": [
    {
      "id": "…",
      "boardId": "…",
      "title": "To do",
      "color": "gray",
      "icon": "none",
      "position": "a0"
    }
  ],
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

| Kind             | Payload     |
| ---------------- | ----------- |
| `board.update`   | —           |
| `board.delete`   | —           |
| `list.put`       | `list`      |
| `list.delete`    | `id`        |
| `card.put`       | `card`      |
| `cards.restored` | `ids`       |
| `cards.archived` | `ids`, `at` |
| `card.delete`    | `id`        |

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
      "revision": 4,
      "reactions": [{ "emoji": "👍", "author": "Noor" }],
      "parentId": null
    }
  ],
  "more": true
}
```

Pass the `revision` of the oldest item you hold as `before` to fetch the previous page. An invalid cursor is `400`.

The server records the authenticated author’s `memberId` when a comment is posted. Older comments have `memberId: null`. A display signature can be shared by several people, so clients must only use the membership ID to resolve photos.

`parentId` names the root comment a reply belongs to. Threads stay one level deep: sending a reply's id as `parentId` files the new comment under the same root. A reply whose root is on an earlier page stands on its own until that page loads.

### Attaching photos

For `card.create`, `card.update` or `comment.create`, send a multipart POST to the board URL. Include exactly one string field named `command` containing the JSON command. Use the UUID of each new image as its file field name. Its rich document node looks like this.

```json
{
  "type": "image",
  "attrs": { "id": "32141f03-394c-488d-84c7-d3e03bcaadcd", "alt": "Layout sketch" }
}
```

Use up to six JPEG, PNG or WebP images per document, each at most 512 KiB. The server checks file signatures and MIME types. A description may retain its existing images by ID. A card edit deletes bytes only after the last description or cover reference is removed. Each comment owns its own uploads.

### `GET /api/boards/:boardId/cover`

Returns the board's uploaded picture with its MIME type and an `ETag` that carries the upload timestamp, so a `304` is safe and a replaced picture cannot be served from cache. A missing picture returns `404`, and the board falls back to the preset named in `board.cover`.

### `GET /api/boards/:boardId/cards/:cardId/photos/:photoId`

Redirects to the object on the storage disk, or to a 12-hour temporary URL when the disk has no public base. A missing photo or a board/card mismatch returns `404`. API responses are `Cache-Control: private, no-store`; an `ETag` comes from the disk, so conditional requests are handled there.

## Commands

All commands are discriminated on `type` and validated with strict Zod objects, so unknown keys are rejected.

| Command                  | Fields                                                                                  |
| ------------------------ | --------------------------------------------------------------------------------------- |
| `board.assign`           | `assigneeId` (organization member ID or `null` to clear)                                |
| `board.rename`           | `title`                                                                                 |
| `board.design`           | at least one of `pattern`, `tone`, `cover`                                              |
| `board.cover`            | one uploaded image in a multipart body                                                  |
| `board.cover.remove`     | —                                                                                       |
| `board.publish`          | `enabled` boolean. Publishing assigns a public UUID. Disabling clears it.               |
| `board.delete`           | —                                                                                       |
| `list.create`            | `title`, `color`, optional `icon`                                                       |
| `list.update`            | `id` and at least one of `title`, `color`, `icon`                                       |
| `list.move`              | `id`, `beforeId`                                                                        |
| `list.archive-completed` | `id`                                                                                    |
| `cards.undo-archive`     | `revision`                                                                              |
| `cards.restore-all`      | `revision`                                                                              |
| `card.archive`           | `id`, `version`                                                                         |
| `card.restore`           | `id`, `version`                                                                         |
| `list.delete`            | `id`                                                                                    |
| `card.create`            | `listId`, `title`, optional `labels`, `cover`, `dueDate`, `assigneeIds`, one photo file |
| `card.update`            | `id`, `version`, `fields`                                                               |
| `card.move`              | `id`, `listId`, `beforeId`                                                              |
| `card.delete`            | `id`                                                                                    |
| `comment.create`         | `cardId`, `body`, optional `author`, `parentId`                                         |
| `comment.delete`         | `cardId`, `id`                                                                          |
| `comment.react`          | `cardId`, `id`, `emoji`, `on`                                                           |

Notes:

- `beforeId` is the id of the sibling the item should precede, or `null` for the end. Siblings keep their relative order; only the moved item's position changes.
- List appearance uses the keys of `listPalette` and values of `listIcons` in [the shared model](../src/domain/model.ts). New lists default to `icon: "none"`. Label colors use the separate `colors` array. Omitted fields in list updates keep their current values.
- `card.create` accepts the same label, cover and date values as an edit. Omitted labels default to `[]`. The cover and date default to `null`. All fields are validated and inserted together. The resulting `card.put` has version 1 and consumes one board revision.
- `card.create` also carries at most one photo file, keyed by a fresh id. The file becomes the card's picture cover, stored in `photos` for that card, and the card's `photoCover` names it. The picture cover wins over a preset cover in the interface.
- A card can have up to six labels with distinct names, compared without regard to case. Label names are trimmed and limited to 32 characters. Use a calendar day such as `"2026-09-18"` for `dueDate`, or `null` to clear it.
- `card.update.fields` accepts any non-empty subset of `title`, `description`, `labels`, `cover`, `dueDate`, `completed`, `checklist`, `assigneeIds`, `photoCover`. `description` may be plain text (up to 8000 characters) or a rich document; plain text clears the rich document. `cover` is one of `fold`, `bloom`, `orbit`, `tide`, `summit`, `weave`, or `null`.
- Completing or reopening a card preserves its position. Completion sets `completedAt` in Unix milliseconds. Reopening clears it. Cards completed before timestamp tracking may lack this field.
- `list.archive-completed` archives all completed, unarchived cards in the specified list in one revision. It returns `409` if none qualify. Apply `cards.archived` by setting `archivedAt` to `at` and incrementing the version of each card in `ids`. Organization snapshots include these cards. Shared views, list counts and My Work exclude them.
- `cards.undo-archive` takes the revision of a recent `cards.archived` event. It restores only cards still archived by that batch and emits `cards.restored`. An expired or empty batch returns `409`.
- `cards.restore-all` restores all archived cards on the board in one revision. A stale board revision or empty archive returns `409`. Apply `cards.restored` by clearing `archivedAt` and incrementing the version for each returned ID.
- `card.archive` accepts an open or completed card at its current version, preserves its status and returns `card.put` with an archive timestamp.
- `card.restore` requires the archived version and returns `card.put` with the archive timestamp cleared. The list, position, completion and discussion are preserved. Only organization members can archive or restore. Members can read archived comments and photos through the board routes. Archived discussions are read-only. Public and guest links exclude these cards, comments and photos.
- Card `assigneeIds` contains distinct membership IDs (up to 64 bytes each). Send `{"assigneeIds":["member-a","member-b"]}` to replace the selection, `[]` to clear it, or omit the field to preserve it. Existing former members can remain. New assignments outside the team return `409`. The legacy `assigneeId` reads as the first ID or `null`. Send only one field. Legacy writes that change a multi-person selection return `409`.
- To replace a cover, send a fresh UUID in `fields.photoCover` and upload the image under that UUID. Send `null` to remove the upload. Omitting the field preserves it.
- `comment.create.author` is a display signature of 1–80 characters and defaults to the signed-in name. The server ignores any `author` supplied with a reaction and uses the authenticated membership ID for ownership.
- Descriptions, comments and replies accept an inline node such as `{"type":"mention","attrs":{"memberId":"m1","name":"Sam"}}` inside a paragraph. The server checks the membership and display name against the board roster. Stale selections are stored as visible text. Search, public links and guest views use the text `@Sam` without a membership ID.
- `comment.create.body` must contain visible text or an image.
- `comment.create.parentId` must name a comment on the same card; anything else is `404`.
- `comment.delete` requires the current membership to match the stored author ID. A mismatch or missing author ID returns `403`. The batch removes only that comment, clears its replies’ `parentId` and lowers `commentCount` by one.
- `comment.react` sets or clears the signed-in member’s reaction with `on: true` or `on: false`. A person keeps one reaction per comment: turning a new emoji on replaces their previous one. Choose an emoji from `reactions` in the [shared model](../src/domain/model.ts). Reactions refresh the discussion without changing the comment count.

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

`since` is `-1` when you have no snapshot. The server then either replays what you missed or tells you to refresh. The room derives presence from the authenticated membership and ignores browser-supplied `id`, `name` and `color`. Frames are JSON objects on the server side, and a bare string from the client.

### Server to client

| Message                                          | Meaning                                                                                                        |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `{ "type": "change", "board": …, "change": … }`  | A committed mutation. Apply by revision.                                                                       |
| `{ "type": "ready", "revision": n }`             | You are caught up at revision `n`.                                                                             |
| `{ "type": "refresh" }`                          | Replay was impossible. Re-read the board over HTTP and reconnect.                                              |
| `{ "type": "access", "memberId": …, "role": … }` | Your membership on join and when the room observes a change. Sent only to your socket, outside the replay log. |
| `{ "type": "presence", "people": [ … ] }`        | Open people as `{ id, name, color }`, merged by id across tabs.                                                |
| `{ "type": "chat", "messages": [ … ] }`          | The last 60 chat messages when you join, oldest first.                                                         |
| `{ "type": "chat", "message": { … } }`           | One new chat message, sent to every socket in the room including its author.                                   |

### Client to server

| Frame                             | Meaning                                                                                                     |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `ping`                            | Heartbeat. Answered with `pong` by the runtime's auto-response, without waking the room.                    |
| `{ "type": "chat", "text": "…" }` | A chat message of 1–500 characters. Fields fetched from the socket: the author is the authenticated member. |

A chat frame can include `mentions`, an array of member IDs and zero-based UTF-16 ranges in the submitted text. For example, `{"type":"chat","text":"Hi @Sam","mentions":[{"memberId":"m1","start":3,"end":7}]}` selects the four characters from index 3 up to, but excluding, index 7. Ranges must be ordered and non-overlapping. The room verifies each selected name against current members with board access. Invalid mentions remain plain text. Delivered messages and history include the verified ranges adjusted for trimming.

Any other inbound frame closes the socket with code `1008`. Board writes always go through the HTTP API, so the socket stays a broadcast channel and can hibernate. Chat is the one exception: the room rechecks the sender's membership, stamps the author from it, keeps the last 60 messages in its own storage and relays them. Messages are delivered to whoever is connected, so chat is a side channel rather than an audit log.

### Close codes

| Code   | Reason                                     |
| ------ | ------------------------------------------ |
| `1000` | Board deleted.                             |
| `1008` | Unexpected client message.                 |
| `1011` | Delivery to that socket failed; reconnect. |

## Status codes

| Code  | When                                                     |
| ----- | -------------------------------------------------------- |
| `400` | Malformed JSON, failed validation, bad comment cursor    |
| `403` | Cross-origin write or insufficient permission            |
| `404` | Unknown board, list, card or photo, or a malformed id    |
| `409` | Stale version, missing destination or duplicate photo ID |
| `413` | Request, command or individual photo over its limit      |
| `415` | Unsupported content type or mismatched photo signature   |
| `426` | Not a WebSocket upgrade                                  |
| `500` | Unexpected failure; the message is deliberately generic  |
