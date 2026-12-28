# Coordinating work on OpenBoard

Use the coding session's team messages for assignments, decisions and handoffs.
When agents work in separate sessions, put the same information in the shared
issue or PR draft. Keep credentials, local board data and private conversations
out of both.

## Starting a task

- The lead describes the user-visible result, assigns each area to one owner
  and names the person integrating the changes. Include the files in scope,
  any shared types or API contracts, and how to verify the result.
- Each contributor checks `git status --short` and reads the relevant code
  before editing. Tell the lead about overlapping edits and agree on ownership
  before changing a shared file. Preserve work that belongs to someone else.
- For changes spanning the editor, API and storage, agree on the payload and
  validation rules first. Send a small example to everyone consuming it.

## Keeping others informed

Send a short update when a contract changes, a blocker affects another task,
or work is ready for integration. Name the affected owner, the evidence and
the decision or action needed. The lead relays decisions to affected owners.
If a direct message is unavailable, pass the update through the lead.

Use this format for a handoff.

```text
Owner and task
Changed files and observable behavior
Shared decisions or migrations
Verification commands, outcomes and any untested cases
Remaining risk or blocker and who owns the next step
```

## Integration

Use Bun 1.5+ with Node 24. See [development](docs/development.md) for local setup
and [architecture](docs/architecture.md) for the board write and replay paths.
Contributors run focused checks. The integrator reviews the combined diff,
runs `bun run check` and `bun run test:e2e` in sequence, and reports results
and any limitations. Both commands build into `dist/`. Coordinate before
starting concurrent builds or tests using the same Worker port and local state.
