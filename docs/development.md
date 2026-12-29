# Development

## Requirements

- **Bun 1.5+** — owns `bun.lock` and runs every script; pinned by `packageManager`
- **Node 24+** (see `.nvmrc`) — the `wrangler`, `vitest` and `playwright` binaries still execute on Node
- A Cloudflare account only for deploying. Local development runs entirely under Miniflare.

## Setup

```bash
bun install
bun run setup
bun run dev
```

`bun run setup` runs three steps:

1. `bun run cf:types` — `wrangler types` writes `worker-configuration.d.ts`, which provides the `Env` type for D1 and Durable Object bindings. It is generated and gitignored.
2. `bun run db:migrate` — applies `drizzle/` migrations to the local D1 database.
3. `bun run db:seed` — loads `scripts/demo.sql`, a "Studio launch" board with four lists, eleven cards, checklists, covers and a two-message discussion.

The seed is written with `INSERT OR IGNORE` and only runs against a board still at revision `0`, so re-running setup preserves your edits. Never run `scripts/demo.sql` against production.

Local state lives in `.wrangler/state` and is gitignored. To start from an empty database, delete that directory and run the migrations again.

## Authentication

Use `BETTER_AUTH_URL=http://localhost:5173` in `.dev.vars` for the default Vite server. If the host or port changes, update this value and both provider callbacks together, then restart Vite. Set the deployed origin separately in the Worker environment.

Sign-in runs through [Better Auth](https://www.better-auth.com) with GitHub and Google as the only providers. There is no email or password provider, so nothing needs verification. The Worker serves every `/api/auth/*` request from `src/server/auth.ts`, mounted in `src/server.ts` before the router.

Set the credentials locally in `.dev.vars` (copy `.dev.vars.example`) and in production with `wrangler secret put`: `BETTER_AUTH_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`. Sign-in needs `BETTER_AUTH_SECRET` and at least one complete provider pair. Configure both pairs to offer both providers. Invitation acceptance requires a verified email. Callback URLs are `{origin}/api/auth/callback/github` and `{origin}/api/auth/callback/google`.

The sign-in callback checks current membership. A signed-in user with no memberships must finish `/onboarding`. Existing members use `/organizations/new` to create another organization. An active organization ID alone does not grant workspace access.

The `user`, `session`, `account` and `verification` tables come from `src/db/auth-schema.ts`, plus the organization plugin's `organization`, `member` and `invitation` tables; all migrate with the rest. Pages start sign-in and read the session through `authClient` in `src/client/auth-client.ts`.

When upgrading, run `bun run db:migrate` to apply pending local migrations. Migration `0004_photo_revision.sql` gives existing photos a revision of zero for cache keys and ETags. No reseed is needed.

## Scripts

| Script                             | What it does                                                           |
| ---------------------------------- | ---------------------------------------------------------------------- |
| `dev`                              | Vite dev server with the Cloudflare plugin, serving the Worker locally |
| `build`                            | Production build into `dist/`                                          |
| `preview`                          | Preview the built output                                               |
| `check`                            | `lint` → `format:check` → `typecheck` → `test` → `build`               |
| `lint` / `format`                  | `oxlint` / `oxfmt`, which rewrites files in place                      |
| `format:check`                     | `oxfmt --check`; fails when a file is not formatted                    |
| `typecheck`                        | Regenerates Worker types, then `tsc --noEmit`                          |
| `test`                             | Vitest unit tests                                                      |
| `test:e2e`                         | Playwright end-to-end tests                                            |
| `cf:types`                         | Regenerate `worker-configuration.d.ts`                                 |
| `db:generate`                      | Diff the schema and write a new migration                              |
| `db:migrate` / `db:migrate:remote` | Apply migrations locally / to the deployed database                    |
| `db:seed`                          | Load the local demo data                                               |
| `deploy`                           | Build and `wrangler deploy`                                            |
| `deploy:check`                     | Build and `wrangler deploy --dry-run`                                  |

## Testing

**Unit tests** cover the pure domain logic, which is where the tricky invariants live:

| File                      | Covers                                                            |
| ------------------------- | ----------------------------------------------------------------- |
| `tests/dates.test.ts`     | Calendar arithmetic, local dates and relative due date labels     |
| `tests/order.test.ts`     | Fractional index insertion and rejection of unordered input       |
| `tests/rich-text.test.ts` | Document validation, depth limits, plain-text projection          |
| `tests/sync.test.ts`      | Event application, staleness, gaps, deletions, replay feasibility |

**End-to-end tests** run against a real Worker:

```bash
bun run test:e2e
```

Playwright builds the app, applies migrations to an isolated `.wrangler/test-state`, then starts `wrangler dev` from the built config on port `8791`. The test setup creates local Better Auth sessions with a temporary test secret. Two workers share the suite. Run `bun run check` and then `bun run test:e2e` in sequence because both build into `dist/`.

| Browser test                            | Coverage                                                                                         |
| --------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `account.spec.ts`                       | Membership checks, first organization, profile photos and organization settings                  |
| `board.spec.ts`, `interactions.spec.ts` | Collaboration, board actions, drag and touch                                                     |
| `chat.spec.ts`                          | Board chat delivery, unread count, history across reloads and the panel's width                  |
| `keyboard.spec.ts`                      | Input composition, modifier handling, focus restoration, filtering and the single-key preference |
| `hydration.spec.ts`                     | Opening a card and starting entry before the client bundle loads                                 |
| `new-card.spec.ts`                      | Creation with optional fields, keyboard submission and rejected writes                           |
| `review.spec.ts`                        | Pinned comment box, drafts, replies, pickers, checklist dragging and phone calendar              |
| `settings.spec.ts`                      | Live preview and appearance on small screens                                                     |
| `photos.spec.ts`                        | Uploads, cache responses and deletion                                                            |
| `worker.spec.ts`                        | HTTP and WebSocket behavior                                                                      |

To run just the keyboard and review cases, use `bun run test:e2e keyboard.spec.ts review.spec.ts`. When changing shortcuts, update the [user guide](using-openboard.md) and the Help panel in `src/components/panels.tsx` together.

Set `PLAYWRIGHT_CHANNEL=chrome` to use an installed browser instead of the bundled one.

## Code style

Oxc enforces formatting and lint rules: `oxfmt` reads `.oxfmtrc.json` (100-character lines, single quotes, no semicolons, two-space indentation) and `oxlint` reads `.oxlintrc.json` (correctness as errors, suspicious and performance rules as warnings). Run `bun run format` before committing. `src/routeTree.gen.ts` and `worker-configuration.d.ts` are generated, excluded from both tools, and should never be edited by hand.

TypeScript runs in `strict` mode with `noUncheckedIndexedAccess`, `noUnusedLocals`, `noUnusedParameters` and `verbatimModuleSyntax`. Imports of types must use `import type`.

## Deploying

1. Create the database and copy its id:

   ```bash
   npx wrangler d1 create openboard
   ```

2. Put the id into `wrangler.jsonc`, replacing the placeholder `database_id`.

3. Apply migrations to the deployed database:

   ```bash
   bun run db:migrate:remote
   ```

4. Validate and deploy:

   ```bash
   bun run deploy:check
   bun run deploy
   ```

The Durable Object is declared with migration tag `v1` and `new_sqlite_classes: ["BoardRoom"]`. If you rename the class, add a new migration entry rather than reusing `v1`; Cloudflare treats those tags as append-only.

## Troubleshooting

**`Cannot find name 'Env'` or missing binding types** — `worker-configuration.d.ts` is generated. Run `bun run cf:types` (or just `bun run typecheck`, which does it first). Rerun it whenever you edit bindings in `wrangler.jsonc`.

**Local board list is empty after `bun run dev`** — migrations were applied to a different state directory. Run `bun run db:migrate && bun run db:seed` again, and check that nothing sets `--persist-to` for local development.

**Port already in use** — Vite picks the next free port; for the Playwright suite, free port `8791`.

**A drag does nothing and the console shows a 409** — the destination changed while you were dragging (a collaborator moved or deleted the list). The snapshot is authoritative; retry the drop.

**WebSocket stays `offline` behind a proxy** — the upgrade must reach the Worker. Check that the platform forwards `Upgrade` and does not buffer the connection.

## Contributing

- Schema changes: edit `src/db/schema.ts`, run `bun run db:generate`, and commit the generated SQL.
- New commands: add the variant to `boardCommand` in `src/domain/commands.ts`, handle it in `mutate`, and add its delta to `Change` — the switch in `applyEvent` will fail to compile until the client handles it, which is intentional.
- Run `bun run check` before pushing. Keep domain logic in `src/domain/` free of Worker and React imports so it stays unit-testable.
