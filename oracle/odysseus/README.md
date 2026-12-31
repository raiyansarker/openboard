# Odysseus

OpenBoard's client: a TanStack Start single-page app that talks to
[Agamemnon](../agamemnon), the Laravel Go API. This folder is the whole original
frontend project — components, domain logic, docs, email designs and tests.

## Features

- **Teams** — switch organizations, invite people, manage roles and review open cards before removing a member.
- **Board sharing** — invite a viewer or editor to one board, or publish a read-only link. Invitations are sent by Agamemnon through Loops.
- **My work** — assign cards, filter by teammate and see your tasks across the active organization.
- **Live collaboration** — each open board holds one WebSocket to Agamemnon, which fans out changes and shows how many people are viewing.
- **No lost updates** — the server stamps each board with a monotonic revision, and card edits carry a version, so a stale editor gets a clear conflict instead of silently overwriting a teammate.
- **Reconnecting resumes** — a bounded event log replays the gap; if the gap is too large, one snapshot read catches up.
- **Rich cards** — set a list, labels, cover and due date when creating a card. Add a formatted description, photos and a sortable checklist.
- **Card review** — open a comment count to read the discussion. Reply in a thread, react to a message and browse the visible cards in a list without closing the sheet.
- **Custom lists** — drag a heading to reorder a column. Open its three-dot menu to choose a color or icon, rename the list or move it one place.
- **Keyboard navigation** — use arrows to navigate, `Shift` + arrows to move, `Enter` to open and `M` to choose a card destination. Press `N` in a list and use `Enter` to add cards in succession. `Esc` finishes entry.
- **[Keyboard shortcuts](docs/using-openboard.md#keyboard-shortcuts)** — press `⌘ / Ctrl + K` to search, `B` for boards, `C` on a card to comment and `?` for help. Single-key shortcuts can be switched off in Help.

## Stack

| Layer         | Choice                                              |
| ------------- | --------------------------------------------------- |
| Runtime       | Vite single-page app in the browser                 |
| Framework     | TanStack Start + React 19                           |
| API           | Agamemnon (Go) — see [its README](../README.md)     |
| Styling       | Tailwind CSS v4                                     |
| Editor        | Tiptap                                              |
| UI primitives | UI SDK                                              |
| Shortcuts     | TanStack Hotkeys                                    |
| Tooling       | Bun, Vite, Oxc (oxlint + oxfmt), Vitest, Playwright |

No Cloudflare runtime is involved: the Worker entry, the Durable Objects and the
Drizzle/D1 layer are gone, and their behaviour now lives in Agamemnon.

## Quick start

Requires **Bun 1.5+** with **Node 24**, and Agamemnon running on its own port.

```bash
cp .env.example .env     # VITE_API_URL=http://localhost:8000
bun install
bun run dev              # http://localhost:5173
```

The dev server has no `/api` proxy on purpose: the browser calls the origin in
`VITE_API_URL`, so CORS, the session cookie and the redirect after sign-in behave
the same in development as in a deployment, where Agamemnon serves the built SPA
from one origin. Start the API with `go run . serve` in `../agamemnon`, and point
its `FRONTEND_URL` at this origin so it allows the request.

Use `localhost` in both places. The session cookie is `SameSite=Lax`, so the
browser only sends it between hosts it considers one site: open the page at
`127.0.0.1:5173` while `VITE_API_URL` says `localhost:8000` and every request
arrives signed out. `FRONTEND_URL` must match the address bar exactly too, or
CORS withholds credentials and sign-in appears to do nothing.

## Scripts

| Command                           | Description                                                  |
| --------------------------------- | ------------------------------------------------------------ |
| `bun run dev`                     | Development server                                           |
| `bun run build`                   | Production build into `dist/`                                |
| `bun run check`                   | Lint, format, typecheck, test, build                         |
| `bun run test`                    | Unit tests (Vitest)                                          |
| `bun run test:e2e`                | UI suite (Playwright) — see [its notes](tests/e2e/README.md) |
| `bun run lint` / `bun run format` | Lint with oxlint / format with oxfmt                         |

## Documentation

- [Using OpenBoard](docs/using-openboard.md) — create, review and discuss cards, use keyboard shortcuts and change board appearance
- [Connect an MCP client](docs/mcp.md) — approve access to a board, review agent activity and disconnect a client
- [Authorization and agent handoff](docs/authorization.md) — role matrix, operation inventory and enforcement
- [Data model](docs/data-model.md) — schema, invariants, ordering
- [HTTP and WebSocket API](docs/api.md) — endpoints, commands, event stream
- [Development](docs/development.md) — setup, tests, troubleshooting

`docs/architecture.md` and the parts of `docs/api.md` and `docs/development.md`
that describe the Worker runtime are history: the write and replay paths now live
in Agamemnon, whose own documentation is [here](../../README.md) and
[here](../MIGRATION.md).

## Email designs

`emails/` holds the Loops templates Agamemnon sends: organization and board
invitations, activity mail and the daily digest, plus the artwork source. Edit a
design here, publish it to Loops, and set its transactional ID in Agamemnon's
`.env`.

## Access model

Members can read and edit all boards in their active organization. Owners and
admins can invite teammates from organization settings or invite a guest from
**Share board**. A guest can accept with a matching verified Google or GitHub
account without creating an organization. Invitations appear in the recipient’s
account even when email is disabled.

Public viewing is off by default. Anyone with a published link can read the
board, photos and discussions. Turning it off invalidates the link. See the
[access rules](docs/authorization.md) before sharing.

## License

[MIT](LICENSE)
