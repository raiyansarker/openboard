# Oracle

OpenBoard’s rewrite pairs **Agamemnon**, the Laravel Go API, with **Odysseus**, the TanStack Start frontend. See the [setup guide](oracle/README.md) to run both apps.

---

The following documentation covers the original Worker application.

<div align="center">

<img src="public/favicon.svg" alt="" width="72" height="72">

# OpenBoard

**A real-time Kanban board that runs entirely on Cloudflare.**

</div>

OpenBoard is a multiplayer Kanban board built on Cloudflare Workers, Durable Objects and D1. Every board is a durable room: writes are serialized, revisions are ordered, and open tabs converge over a WebSocket stream that replays what they missed instead of reloading.

## Features

- **Teams** — switch organizations, invite people, manage roles and review open cards before removing a member.
- **Board sharing** — invite a viewer or editor to one board, or publish a read-only link. Send [transactional invitations through Loops](docs/development.md#invitation-email).
- **My work** — assign cards, filter by teammate and see your tasks across the active organization.
- **Live collaboration** — changes fan out through a hibernating Durable Object WebSocket, and the header shows how many people are viewing.
- **No lost updates** — the server stamps each board with a monotonic revision, and card edits carry a version, so a stale editor gets a clear conflict instead of silently overwriting a teammate.
- **Reconnecting resumes** — a bounded event log replays the gap; if the gap is too large, one snapshot read catches up.
- **Rich cards** — set a list, labels, cover and due date when creating a card. Add a formatted description, photos and a sortable checklist.
- **Card review** — open a comment count to read the discussion. Reply in a thread, react to a message and browse the visible cards in a list without closing the sheet.
- **Custom lists** — drag a heading to reorder a column. Open its three-dot menu to choose a color or icon, rename the list or move it one place.
- **Keyboard navigation** — use arrows to navigate, `Shift` + arrows to move, `Enter` to open and `M` to choose a card destination. Press `N` in a list and use `Enter` to add cards in succession. `Esc` finishes entry.
- **[Keyboard shortcuts](docs/using-openboard.md#keyboard-shortcuts)** — press `⌘ / Ctrl + K` to search, `B` for boards, `C` on a card to comment and `?` for help. Single-key shortcuts can be switched off in Help.
- **Edge native** — SSR, API and WebSockets served by one Worker. No origin server, no polling.

## Stack

| Layer         | Choice                                                   |
| ------------- | -------------------------------------------------------- |
| Runtime       | Cloudflare Workers + Durable Objects                     |
| Framework     | TanStack Start + React 19                                |
| Database      | Cloudflare D1 + Drizzle ORM                              |
| Styling       | Tailwind CSS v4                                          |
| Editor        | Tiptap                                                   |
| UI primitives | UI SDK                                                   |
| Shortcuts     | TanStack Hotkeys                                         |
| Tooling       | Bun, Vite, Oxc (oxlint + oxfmt), Vitest, Playwright, Zod |

## Quick start

Requires **Bun 1.5+** and **Node 24+** — Bun installs and runs the scripts, while the Cloudflare, Vitest and Playwright CLIs still execute on Node.

```bash
bun install
bun run setup   # generate Worker types, apply migrations, seed a demo board
bun run dev
```

Open the printed URL for an interactive sample board. It runs in the browser and resets on reload. Configure [Google or GitHub sign-in](docs/development.md#authentication) to use a workspace. `bun run setup` applies migrations to the local D1 database and seeds a "Studio launch" board with cards and a comment thread. It is safe to run more than once.

For an existing installation, run `bun run db:migrate` locally or `bun run db:migrate:remote` against your configured D1 database before deploying. The photo cache uses the built-in Workers Cache API.

## Scripts

| Command                           | Description                                    |
| --------------------------------- | ---------------------------------------------- |
| `bun run dev`                     | Local development server                       |
| `bun run build`                   | Production build                               |
| `bun run check`                   | Lint, typecheck, unit tests and build          |
| `bun run test`                    | Unit tests (Vitest)                            |
| `bun run test:e2e`                | End-to-end tests (Playwright)                  |
| `bun run lint` / `bun run format` | Lint with oxlint / format with oxfmt           |
| `bun run db:generate`             | Generate a migration after changing the schema |
| `bun run db:migrate`              | Apply migrations to the local database         |
| `bun run deploy`                  | Build and deploy to Cloudflare                 |

## Documentation

- [Using OpenBoard](docs/using-openboard.md) — create, review and discuss cards, use keyboard shortcuts and change board appearance
- [Authorization and agent handoff](docs/authorization.md) — role matrix, operation inventory, enforcement and pending decisions
- [Architecture](docs/architecture.md) — how a write travels from the UI to D1 and back out to every tab
- [HTTP and WebSocket API](docs/api.md) — endpoints, commands, event stream
- [Data model](docs/data-model.md) — schema, invariants, ordering
- [Development](docs/development.md) — setup, tests, deployment, troubleshooting

## Access model

Members can read and edit all boards in their active organization. Owners and admins can invite teammates from organization settings or invite a guest from **Share board**. A guest can accept with a matching verified Google or GitHub account without creating an organization. Invitations appear in the recipient’s account even when email is disabled.

Public viewing is off by default. Anyone with a published link can read the board, photos and discussions. Turning it off invalidates the link. See the [access rules](docs/authorization.md) before sharing.

## License

[MIT](LICENSE)
