# Oracle

OpenBoard, rewritten. **Agamemnon** is the Laravel Go API and **Odysseus** is the
TanStack Start client: one product, two apps, and no Cloudflare runtime.

```text
oracle/
├── agamemnon/   Go API — SQLite, permissions, email, live boards
├── odysseus/    the frontend project: components, domain logic, docs, tests
│   └── emails/  Loops designs the API sends
├── README.md    setup guide for running both
└── MIGRATION.md what the rewrite changed and why
```

Start with the [setup guide](oracle/README.md). Each app keeps its own README:
[Agamemnon](oracle/agamemnon/README.md) documents the API and its processes,
[Odysseus](oracle/odysseus/README.md) the client, its scripts and its tests.

## Layout notes

The original Cloudflare Worker application used to sit at the repository root.
It has been moved into `oracle/odysseus` — the whole project, including the
docs, the email designs and the test suites — and adapted where the backend
took over its work. Nothing of the Worker runtime remains: no `src/` at the
root, no `wrangler.jsonc`, no Drizzle schema, no D1 migrations.

What changed on the way is recorded in [MIGRATION.md](oracle/MIGRATION.md): the
API layers that Agamemnon replaced, the screens kept byte-identical, and the
deliberate product changes asked for since.

## License

[MIT](LICENSE)
