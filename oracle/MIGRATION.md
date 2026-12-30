# Odysseus migration ledger

What the Agamemnon rewrite deleted from the original frontend, what it added, and
what it changed. Measured against the untouched Worker application that used to
sit at the repository root; it now lives in `odysseus/src`, adapted.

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

### `new-card.tsx` — 25 lines — **resolved by restoring the original**

The rewrite had deleted the "Add and open" button, the `open` argument and the
`show({ kind: 'card', id })` call, and dropped the hint from `panels.tsx`, because
the workspace `submit` contract had changed from `(open: boolean) => void` to
`() => void` and the created card ID stopped being threaded back.

Nothing about Agamemnon required that. `api.change` returns a `BoardEvent` whose
`change.card` carries the new ID, and Agamemnon answers `card.create` with
`{ kind: "card.put", card }`. Restoring the pristine component was therefore the
whole fix: `new-card.tsx`, `card-composer.tsx` and `panels.tsx` are byte-identical
to the original again, and `tests/feature/contracts_test.go` now fails if the
response ever stops carrying the created card.

### `card-composer.tsx` — 14 lines — same resolution

`submit(open)` and `save('open')` are the original's again, with the same file
restored.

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
7. Apply the three justified components. `new-card.tsx`, `card-composer.tsx` and
   `panels.tsx` are the original's, and `contracts_test.go` pins the response
   "Add and open" depends on.

## Where the project lives

The original project is not split across the repository any more. Its source,
docs, email designs, example and both test suites moved into `odysseus/`, and the
Worker-only material at the root was deleted: `src/`, `public/`, `drizzle/` and
its config, `wrangler.jsonc`, `.dev.vars.example`, the D1 seed SQL, and the root
`package.json`, `tsconfig.json`, `vite.config.ts`, `playwright.config.ts`,
`bun.lock` and `node_modules`. Nothing in the repository targets Cloudflare now.

Three test files went with the backend they tested: `invitation-mail.test.ts`,
`notifications.test.ts` and `membership.test.ts` exercised D1 and the Worker mail
planner. Email planning is covered by `agamemnon/tests/feature/mail_test.go`; the
"keeps the last owner" invariant by `policies/organization_test.go`; and the
invitations of a departing manager are invalidated rather than deleted, because
both the offer list and acceptance require the inviter to still be an
admin or owner. The remaining 33 unit tests run unchanged.

`odysseus/playwright.config.ts` now starts the dev server instead of
`wrangler dev`, and the specs read captured sessions through `state()`. The UI
suite still needs a way to mint many actor sessions, which is recorded in
`odysseus/tests/e2e/README.md`.

## Deliberate changes to the app

These are product decisions, not migration drift. Everything the migration
touched was kept as the original had it; these are the changes asked for after
the rewrite.

- **The landing page is gone.** A signed-out visitor now goes straight to sign
  in. `routes/__root.tsx` already redirected guests to `/login` everywhere else,
  and one exception kept `/` open so it could show the marketing page. Removing
  the exception is the whole change: `/` only ever renders the workspace, so
  `routes/index.tsx` no longer has a signed-out branch or marketing metadata, and
  `components/landing-page.tsx` is deleted. The prerendered shell is the sign-in
  screen, so even the first paint without JavaScript lands where a visitor
  belongs.

## Origin and transport

The dev server no longer proxies `/api`. Odysseus calls the origin named by
`VITE_API_URL` and Agamemnon agrees to it through `FRONTEND_URL`, so development
exercises the same CORS, cookie and redirect path a deployment uses. A
deployment sets neither and serves the SPA from the API's own origin.

Both settings are origins, and the host inside them matters as much as the port.
Keep `localhost` everywhere, including in the address bar: `127.0.0.1` and
`localhost` are different sites to the browser, so a `SameSite=Lax` session
cookie set by one is never sent to the other. A missing `VITE_API_URL` is the
other failure mode, and a quiet one — the app calls its own dev server, which
answers `406 Only HTML requests are supported here`, and the board shows a
connection error that has nothing to do with the network. Both are now called
out: the client logs the missing variable, and Agamemnon warns at boot when
`FRONTEND_URL` is absent or is not a bare origin.

Opening that path exposed two live endpoints the Worker left behind. Neither
existed in Agamemnon, and both had been dead since the runtime was removed:

- `client/live-inbox.ts` opened `/api/inbox/live` and reconnected forever. It
  now polls the unread count every 20 seconds from one elected tab, so any
  number of tabs still costs one request per interval.
- `client/workspace-worker.ts` opened `/api/workspace/live` and multiplexed
  board subscriptions over it. When the Worker went away the SharedWorker could
  not connect, and every board waited 8.5 seconds for its watchdog before
  falling back to the board's own socket. The multiplexer is gone: one board,
  one socket, authorized against that board.

## Email

All four flows now send, and the notification settings screen reports real state
instead of `503`:

| Flow | Where |
| --- | --- |
| Organization invitation | `handlers/organizations/invitations.go`, `mails.OrganizationInvitation` |
| Board invitation | `handlers/boards/guests.go`, `mails.BoardInvitation` |
| Assignment and mention mail | `handlers/boards/notices.go`, `mails.Activity` |
| Daily digest | `commands/digests.go`, `mails.ActivityDigest` |

Loops stays the provider, because the designs in `emails/*.lmx` are the product's
email design and re-authoring them would be a design change. The rewrite had
silently swapped Loops for Resend/SMTP and wired neither; this restores the
original provider as a first-class mailer.

- `mail/loops` is a `mail.Transport`, so delivery runs through the framework's
  mailer: rendering, validation, queueing with retries and `mailtest`. Sending
  names the `loops` mailer explicitly, so another default mailer for other mail
  cannot change how these leave.
- A design is available only when its key and transactional ID are set. Without
  them the deployment still runs: invitation links and the inbox work, and the
  contract the screens read is `disabled` for a new invitation, `limited` when
  the delivery budget refuses it.
- `invites.Window` (35s) keeps a stale `queued` row from claiming progress, and
  `invites.Retention` (24h) bounds both the budget and the guest list.
- The delivery budget is one atomic statement: 60s per recipient, 10 per
  recipient, 50 per sender per hour.
- A retried job reuses its reservation's identifier as the provider's
  idempotency key, so a timeout cannot send twice. A 409 counts as sent.
- Digests are rows until the scheduled `digests:send` command runs, which
  consumes each group before contacting the provider. The time is the next local
  09:00 computed on the wall clock, so a daylight saving change overnight still
  delivers at 09:00.

Deliberately preserved from the original: the origin in a link comes from
`APP_URL` and never from a request header, display names are collapsed, bounded
and broken at dots so they cannot auto-link a domain, and provider errors never
carry the recipient address into a log.

## Sessions live in the cookie

`SESSION_DRIVER=cookie`, which is the framework's default. The session is
encrypted into the cookie by `EncryptCookies`, so a request reads no database
row, and the browser carries the selected organization instead of the server
remembering it.

Three things used to hang off the `sessions` row, and each moved rather than
disappeared:

- **The selected organization** is a value in the session, written by
  `workspace.Activate` after it checks the membership still exists. It used to
  be the `sessions.active_membership_id` column, chosen by an `ORDER BY` in the
  fragment every scoped query embeds.
- **Presence** is the lease a socket renews while it is open. The foreign key
  from `board_connections` to `sessions` is gone, together with the trigger that
  dropped a session's sockets when its organization changed: `Activate` deletes
  the leases for the membership it is leaving, in the same transaction, and the
  handler wakes the rooms after committing. Logging out deletes the session's
  leases the same way. A lease that stops renewing disappears on its own.
- **Signing out after the provider changes the address** was
  `DELETE FROM sessions WHERE user_id=?`. A session that lives in the browser
  cannot be deleted from the server, so it records the address it was opened
  with and `identity.Guard` signs it out when the account's address no longer
  matches. The invitation inbox still follows the verified address on the
  account.

The trade is worth stating: two tabs writing the session at once overwrite each
other, because last write wins on a cookie. Only login and switching organization
write, and both are followed by a reload, so the window is one request wide.

Migration `2026_12_31_000001_detach_sessions` rebuilds `board_connections`
without the foreign key and drops the trigger, the index and the column. It runs
in place on an existing database; `go run . migrate` applies it.
