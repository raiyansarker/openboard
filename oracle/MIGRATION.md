# Odysseus migration ledger

What the Agamemnon rewrite deleted from the original frontend, what it added, and
what it changed. Measured against the untouched Worker application at the
repository root (`src/`).

The adapters that replaced the Worker server helpers live in git at `7dbc150`
under `oracle/odysseus/src/client`, `oracle/odysseus/src/domain` and
`oracle/odysseus/src/components`. Restore from there instead of retyping them.

## Structure

| Category | Files | What it was |
| --- | --- | --- |
| Deleted | 36 | `db/` (5, Drizzle), `server/` (18, Worker handlers), `routes/api.*` (9, Worker endpoints), 3 client socket and worker files |
| Added | 7 | `client/`: `http.ts`, `queries.ts`, `notifications.ts`, `invitations.ts`, `public-board.ts`, `id.ts`, `inbox.ts` |
| Changed, call sites | 25 | 1–8 lines each: `../server/x` → `../client/x`, `m.user.name` → `m.name`, `hasRole(...)` → `===` |
| Changed, adapters | 2 | `client/auth-client.ts` (159 lines), `domain/permissions.ts` (103 lines) |
| Changed, behavioural | 5 | audited below |

## The five behavioural components

### `organization-people.tsx` — 104 lines — justified, keep

- Better Auth's paginated `organization.listMembers` loop replaced by one
  `getMembers(id)` call. The roster endpoint returns the whole list.
- `canManageMember` / `canLeave` / `hasRole` replaced by the server's per-member
  `can` map (`member.can.remove`, `member.can.leave`, `member.can.setOwner`).
  Permissions are now decided by Agamemnon, not recomputed in the browser. This
  is stricter than the original, which derived one `grantOwnership` flag from the
  viewer's own role.
- A role change now refetches (`setAttempt`) instead of patching local state,
  because a role change also changes who may leave or promote.
- `i.status === 'pending'` dropped: the invitations endpoint returns only pending
  rows, so the filter had nothing to remove.
- `memberIdOrEmail` → `memberId`, matching the Agamemnon payload.

### `organization-entry.tsx` — 32 lines — justified, keep

`authClient.organization.getActiveMemberRole()` replaced by the organization list
plus `team.can.rename` / `team.can.inviteMember`. Same reason: server-authoritative
permissions. One less request, too.

### `board-share.tsx` — 32 lines — justified, keep

`board.publicId` no longer travels in the board projection. Agamemnon keeps the
publication key out of every shared payload, so the panel fetches it from
`GET /api/boards/{id}/sharing` and shows a retry state when that fails. The trade
is one extra round-trip and a new failure mode in exchange for the key never
being present in a board snapshot.

### `new-card.tsx` — 25 lines — **regression, fix on rebuild**

The original could create a card and open it immediately: an "Add and open"
button plus `Mod+Enter`. The rewrite deleted the button, the `open` argument and
the `show({ kind: 'card', id })` call, and dropped the hint from
`panels.tsx` line 385.

Nothing about Agamemnon prevents it — `api.change` returns a `BoardEvent` whose
`change.card` carries the new ID. The feature was lost because the workspace
`submit` contract changed from `(open: boolean) => void` to `() => void` and the
created card ID stopped being threaded back.

Rebuild expectation: `submit` must thread the created card back so
"Add and open" and `Mod+Enter` work as they did originally.

### `card-composer.tsx` — 14 lines — same regression

`submit(open)` collapsed to `submit()`, and `save('open')` was removed with it.
Restore alongside `new-card.tsx`.

## Progress

Landed so far, each verified by typecheck against the original frontend:

- `client/http.ts` and `client/id.ts` — the transport floor and ULID generator.
- `server/notifications.ts`, `server/invitations.ts` and `server/public-board.ts` — the
  remaining modules any component imports now call the API. Seven Worker modules
  with no SPA analogue are deleted, along with `db/`, `server.ts` and the nine
  `routes/api.*` endpoint files: 29 files gone, no component changed.
- **Typecheck reaches 0 errors and `vite build` passes**, prerendering `/` as before.
- Better Auth is gone. `client/auth-client.ts` is plain HTTP, `domain/permissions.ts`
  keeps its own grant table, and the app has no Cloudflare, Wrangler, Drizzle or
  Better Auth dependency left — `tanstackStart({ spa: true })` on Vite only.

- `server/queries.ts` — all eleven exports call Agamemnon with their original
  names and shapes, so no component or route changed. Typecheck went from 80 to
  79 errors with none outside `server/`, `db/`, `server.ts` and `client/api.ts`.

Shape decisions worth keeping: a directory preview carries `publicId: null`
because the key belongs to the sharing panel, and `boardSnapshot` fetches it from
`GET /sharing` only when the board is published. Cards orphaned by a departing
assignee cannot exist — `assignee_id` is `ON DELETE SET NULL` — so there is no
former-member bucket to serve.

## Rebuild order

Nothing builds until the Worker entry and Drizzle are gone, so this is the
sequence that keeps each step reviewable:

1. Delete `src/db/` (Drizzle schema and mutations) — the database now lives in Agamemnon.
2. Delete `src/server/` and `src/server.ts` — the Worker entry, Durable Objects and
   server functions.
3. Delete `routes/api.*.ts`, `public-media.*`, `shared-media.*` — the Worker endpoints.
4. Restore the adapter modules from `7dbc150`: `client/http.ts`, `queries.ts`,
   `notifications.ts`, `invitations.ts`, `public-board.ts`, `id.ts`, `inbox.ts`.
5. Point the `../server/*` imports at them — the 25 call-site edits.
6. Re-apply `domain/permissions.ts` and `client/auth-client.ts`.
7. Re-apply the three justified components, and rebuild `new-card.tsx` and
   `card-composer.tsx` with "Add and open" working.

## Still missing from the backend

Email is the only user-visible gap: invitation mail, instant activity mail and the
daily digest are all absent, and the notification settings screen shows controls
that return `503`. See `README.md` for the contract that does exist.
