# Open Board workspace refresh

## Card sharing and editor polish

Codex integrated card URLs in `board.tsx`, profile photos in `card-face.tsx` and `discussion.tsx`, consistent label sizes and a multiline checklist editor. A review session uses one history entry. Browsing updates `?card=<id>`, Back closes the sheet and Forward restores the last card. Unsaved drafts require confirmation.

Migration `0015_comment_member.sql` was applied locally. The server records the membership ID for new comments. Never infer identity from a display name. Older comments retain initials. Apply the migration before deploying the updated Worker.

## Card review and team management

Codex integrated the card editor, discussion and settings preview. The card fields in `src/components/card-editor.tsx` wrap beneath the title. Keep the entire discussion pane off-white with unboxed comments. The appearance preview in `src/components/board-settings.tsx` uses sample cards even on populated boards.

The organization roster links to open work and flags cards that need reassignment. **My work** groups assignments across the active team. See [Using Open Board](using-openboard.md) for navigation and [the API](api.md) for assignment, reaction and photo commands.

Migration `0014_card_assignee.sql` adds a nullable membership ID and an index. Existing cards start unassigned. Local migration and upgrade from 0013 were verified. Remote migration and real-provider sign-in remain with the deployment owner.

Local verification on 2026-12-30 used an isolated copy with a separate Worker port. `bun run check` passed with 17 unit tests, followed by 82 passing browser tests in `bun run test:e2e`. An additional automated accessibility scan reported no violations across 25 populated desktop and mobile views.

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
