# OpenBoard workspace refresh

## UI integration

- [x] Finish the [compact UI and organization navigation handoff](ui-handoff.md). The centered pill expands around both pickers and adjusts smoothly as boards load.
- [x] Verify mobile drill-down, long titles, rapid reopening, clipboard copying and lost organization access.
- [x] Run `bun run check` followed by `bun run test:e2e` using Bun 1.5.0 and Node 24.20.0. Lint, type checking, 17 unit tests, production build and 64 browser tests passed locally.

## Completed baseline

Codex completed integration and local verification on 2026-12-29.

- [x] Scope the gallery, board API and live rooms to the active organization. Migrate existing boards when exactly one organization exists.
- [x] Connect Home navigation, membership roles and invitations in organization settings.
- [x] Restore the rounded workspace, dotted background, miniature board previews and floating controls. Keep only a subtle directional highlight on primary and secondary buttons.
- [x] `bun run check` passed including 17 unit tests. All 60 tests passed in `bun run test:e2e`.

Invitations use the in-app inbox and shareable links. Email drafts require manual sending. Live OAuth and remote deployment were outside local verification.
