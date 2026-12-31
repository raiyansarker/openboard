# Data model

Board and identity tables live in SQLite. Agamemnon defines them as forward-only migrations in `oracle/agamemnon/database/migrations`, applied with `go run . migrate`; the driver enables WAL, foreign keys and a five-second busy timeout.

## Tables

### `boards`

| Column            | Type    | Notes                                                                          |
| ----------------- | ------- | ------------------------------------------------------------------------------ |
| `id`              | text    | Primary key, UUID                                                              |
| `organization_id` | text    | References `organization.id`. Boards without an organization are inaccessible. |
| `assignee_id`     | text    | Optional membership ID for the person responsible for this board.              |
| `public_id`       | text    | Unique random UUID while public viewing is enabled. Otherwise `NULL`.          |
| `title`           | text    | 1–100 characters                                                               |
| `revision`        | integer | Logical clock, starts at `0`                                                   |
| `created_at`      | integer | Unix milliseconds                                                              |
| `updated_at`      | integer | Unix milliseconds, set on every accepted mutation                              |
| `pattern`         | text    | `dots`, `grid`, `rules`, `cross` or `none`, defaults to `dots`                 |
| `tone`            | text    | `paper`, `sand`, `blush`, `mist`, `sky` or `lilac`, defaults to `paper`        |
| `cover`           | text    | A chosen picture from `covers`; `NULL` derives one from the board id           |

The directory uses `board_organization` on `(organization_id, updated_at)`. Migration 0013 assigns legacy boards when exactly one organization exists. Otherwise, assign those boards explicitly before opening them.

### Personal notifications

Migration 0019 adds a nullable board assignee and two tables.

- `notification_preferences` stores one row per user across organizations. With no row, assignments appear in the app and both email categories are off. In-app mentions are always enabled.
- `notifications` stores an event ID, recipient membership, actor display name, kind, board and optional card and comment references, creation time and optional read time in Unix milliseconds. The feed pages through 25 events at a time for the current membership, newest first. A cursor uses both creation time and event ID so events from the same write stay distinct. There is no automatic expiry. Removing a membership or deleting referenced content cascades to its notifications. Chat notifications point to the board and retain no message body.

Migration 0020 adds `email_consents`. Each confirmed opt-in or withdrawal records the account ID, category, enabled state, consent text version and server time in Unix milliseconds in the same transaction as the preference. Deleting the account removes its history.

Migration 0021 adds `board_notification_settings` for each membership’s board overrides and `digest_zone` for the account’s daily schedule. A null zone selects immediate delivery. Only daily digest entries are stored in `activity_mail`. References cascade on deletion. Withdrawing consent removes pending entries for that category, and muting board emails removes pending entries for that board.

### Sharing and invitations

Migration 0016 adds the unique public link. Migration 0017 adds two tables.

- `board_guests` stores one invitation or accepted grant per board and lowercased email. Its UUID identifies the invitation. The inviter is recorded, the role is `viewer` or `editor`, and `expires_at` is in Unix milliseconds. A pending row has a null `user_id`. Acceptance binds the verified account ID, after which access continues until removal. Reinviting an expired address generates a new ID. Deleting the board or either referenced user cascades to the grant.
- `invitation_mail` records a delivery attempt ID, invitation ID, sender ID, recipient hash, queue time in Unix milliseconds and provider submission status. Indexes support per-invitation status, rate limits and cleanup. The next reservation removes rows older than a day. Invitation addresses remain in their respective invitation tables.

Migration 0018 installs membership triggers. Joining removes existing guest grants in the same organization. A departing or demoted manager’s outstanding invitations are canceled. The final owner cannot be removed or demoted while the organization exists. Keep these triggers when rebuilding membership tables.

### `board_covers`

| Column       | Type    | Notes                                            |
| ------------ | ------- | ------------------------------------------------ |
| `board_id`   | text    | Primary key, references `boards.id` with cascade |
| `mime`       | text    | `image/jpeg`, `image/png` or `image/webp`        |
| `data`       | blob    | The bytes, at most 512 KiB                       |
| `updated_at` | integer | Upload time, reused as the picture's cache token |

The bytes sit outside the board row so a snapshot read never carries them. `boards.cover` names a preset picture and is ignored while a row exists here.

### `lists`

| Column     | Type | Notes                                       |
| ---------- | ---- | ------------------------------------------- |
| `id`       | text | Primary key                                 |
| `board_id` | text | References `boards.id`, `ON DELETE CASCADE` |
| `title`    | text | 1–100 characters                            |
| `color`    | text | Key from the 40-color `listPalette`         |
| `icon`     | text | Value from `listIcons`, defaults to `none`  |
| `position` | text | Fractional index                            |

Indexes: `list_order` unique on `(board_id, position)`, and `list_board_id` unique on `(board_id, id)`.

The second index exists so that `cards` can declare a composite foreign key on `(board_id, list_id)` — that is what guarantees a card cannot reference a list belonging to another board.

### `cards`

| Column              | Type    | Notes                                                      |
| ------------------- | ------- | ---------------------------------------------------------- |
| `id`                | text    | Primary key                                                |
| `board_id`          | text    | Denormalised board reference                               |
| `list_id`           | text    | List containing the card                                   |
| `position`          | text    | Fractional index, scoped to the list                       |
| `version`           | integer | Optimistic lock for content edits                          |
| `title`             | text    | 1–240 characters                                           |
| `description`       | text    | Plain-text projection of `description_doc`                 |
| `description_doc`   | json    | Rich document, or `null`                                   |
| `assignee_id`       | text    | Organization membership ID or null                         |
| `photo_cover`       | text    | Uploaded cover photo ID or null                            |
| `comment_count`     | integer | Cached count                                               |
| `comments_revision` | integer | Board revision of the last comment change                  |
| `labels`            | json    | Up to 6 `{ name, color }`, names unique case-insensitively |
| `cover`             | text    | One of the six cover names, or `null`                      |
| `due_date`          | text    | ISO `YYYY-MM-DD`, or `null`                                |
| `completed`         | integer | Boolean                                                    |
| `checklist`         | json    | Up to 50 `{ id, text, done }`, ids unique                  |

Composite foreign key `(board_id, list_id)` → `lists(board_id, id)` with `ON DELETE CASCADE`, plus unique index `card_order` on `(board_id, list_id, position)`.

`description` is kept alongside the rich document so that search and validation can read plain text without walking the document. Sending a plain-text description clears `description_doc`; sending a document rewrites both.

Migration 0014 adds `card_assignee` on `(assignee_id, board_id)`. The room validates new assignments. Removing a membership leaves existing references intact so cards show **Former member** until reassigned. A cascading database update would bypass the board revision and replay log.

### `comments`

| Column       | Type    | Notes                                                          |
| ------------ | ------- | -------------------------------------------------------------- |
| `id`         | text    | Primary key                                                    |
| `card_id`    | text    | References `cards.id`, `ON DELETE CASCADE`                     |
| `member_id`  | text    | Authenticated author membership ID, null before migration 0015 |
| `author`     | text    | Display name, 1–80 characters                                  |
| `body`       | json    | Rich document                                                  |
| `created_at` | integer | Unix milliseconds                                              |
| `revision`   | integer | Board revision at creation                                     |
| `reactions`  | json    | `{ emoji, author, memberId }` (legacy entries omit `memberId`) |
| `parent_id`  | text    | Root comment for a reply, null for a root                      |

Unique index `comment_order` on `(card_id, revision)` gives a stable cursor: pages are fetched by `revision < before`, newest first, 30 at a time.

### `photos`

| Column       | Type    | Notes                                                                   |
| ------------ | ------- | ----------------------------------------------------------------------- |
| `id`         | text    | Primary key, UUID supplied by the editor                                |
| `card_id`    | text    | References `cards.id`, `ON DELETE CASCADE`                              |
| `comment_id` | text    | References `comments.id` with cascade, null for descriptions and covers |
| `mime`       | text    | Verified JPEG, PNG or WebP media type                                   |
| `data`       | blob    | Up to 512 KiB                                                           |
| `revision`   | integer | Upload's board revision, 0 for pre-migration images                     |

A card edit deletes a photo in the same transaction only when neither the description nor the cover references it. Comment photos are independent. Only image IDs and alternative text travel in rich documents and board events.

## Ordering with fractional indexes

Positions are strings from [`fractional-indexing`](https://github.com/rocicorp/fractional-indexing), compared with plain `<`/`>` rather than a locale-aware collator. That matches SQLite's default `BINARY` collation — `localeCompare` would sort `A` and `a` differently from the database and desynchronise the order.

Inserting between two neighbours produces a key that sorts strictly between them, so a move writes exactly one row:

```
between(null, null)        -> "a0"
between("a0", null)        -> "a1"
between("a0", "a1")        -> "a0V"
between("a0V", "a1")       -> "a0k"
```

`between` rejects unordered input with a `RangeError`. The client only ever sends `beforeId` — the id of the sibling to precede, or `null` for the end — so the rank is always computed server-side from current rows and two clients cannot invent conflicting keys.

## Rich text documents

`description_doc` and `comments.body` hold a deliberately small subset of ProseMirror JSON, validated in `src/domain/validate-document.ts`:

- Blocks include `paragraph`, `image`, `bulletList` and `orderedList`. Lists can nest up to four levels deep.
- Inline nodes: `text`, `hardBreak`. An ordered list may carry `attrs.start` between 1 and 999999999.
- Marks: `bold`, `italic`, `strike`, at most 3 per text node.
- Limits: plain text up to 8,000 characters and serialised size up to 48,000 characters.

Each document can reference up to six images. The server accepts an image UUID and up to 160 characters of alternative text. It rejects arbitrary URLs, HTML, CSS and unsupported nodes.

## Invariants

1. `boards.revision` increases by exactly one per accepted mutation and never decreases.
2. A revision is consumed only if the transaction commits. A failed write leaves the board untouched.
3. `(board_id, position)` and `(board_id, list_id, position)` are unique — two items can never occupy the same slot.
4. A card's list always belongs to the same board, enforced by the composite foreign key rather than by application checks.
5. `comments_revision` changes on comment traffic only; `version` changes on content edits only, so the two features never invalidate each other.
6. Replies are one level deep: a reply to a reply stores the root's id. Deleting a root clears its replies’ parent IDs in the same batch and lowers `comment_count` by one. Only the originating membership may delete a comment.
7. Deleting a board cascades to its lists, cards, comments and photos.
