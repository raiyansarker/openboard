# Open Board

A real-time Kanban board for teams. **Agamemnon** is the Go API — SQLite
storage, permissions, email and live boards — and **Odysseus** is the TanStack
Start client. One product, two apps, run on your own server.

```text
oracle/
├── agamemnon/   Go API — SQLite, permissions, email, live boards
├── odysseus/    the frontend project: components, domain logic, docs, tests
│   └── emails/  Loops designs the API sends
├── README.md    setup guide for running both
└── MIGRATION.md what the rewrite changed and why
```

Start with the [setup guide](oracle/README.md). See
[Agamemnon](oracle/README.md#start-agamemnon) for the API and
[Odysseus](oracle/odysseus/README.md) for the client, its scripts and its tests.

## Connect an MCP client

Copy the server URL from **Settings → Connected agents**. The local endpoint
is `http://localhost:8000/mcp`. Choose one board and review the permissions
before approving access. The [MCP guide](oracle/odysseus/docs/mcp.md) covers
client setup, live activity, assignment approvals and revocation.

## Layout notes

The frontend project — components, domain logic, docs, email designs and the
test suites — lives in `oracle/odysseus`, and the API that serves it lives in
`oracle/agamemnon`. Start in `oracle/README.md`.

What changed on the way is recorded in [MIGRATION.md](oracle/MIGRATION.md): the
API layers that Agamemnon replaced, the screens kept byte-identical, and the
deliberate product changes asked for since.

## License

[MIT](LICENSE)
