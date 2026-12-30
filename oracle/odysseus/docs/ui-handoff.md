# OpenBoard UI handoff

## Owner and task

For access-control work, start with the [authorization inventory and agent handoff](authorization.md).

Codex integrated the workspace changes in the existing working tree. The checklist below tracks the original requests. See [Using OpenBoard](using-openboard.md) for navigation instructions.

**Keep the current rounded design.** The user asked to revert the previous broad redesign. Preserve the warm dotted canvas, floating left rail, rounded board tiles with miniature list previews, pill controls, centered dark switcher, top-right avatar and Roboto Flex on account and home screens. Keep the slight directional light on buttons. The user accepts the current lighting and primarily wants smaller controls and less wasted space. Avoid reintroducing the full-width header, square controls or large cover banners.

## Requested behavior and files

### 1. Home board actions

- [x] Give every board tile a visible, compact action button. The ellipsis offers **Board settings** and **Copy link**. Keep destructive actions in the existing settings flow unless requested.
- [x] Make the trigger a sibling of the tile link so using the menu never opens the board. Give it a board-specific accessible name, support touch and keyboard, and return focus on dismissal. Keep search, sort, creation and Home navigation working.

See `BoardTile` and `BoardActions` in `src/routes/index.tsx`.

### 2. Compact controls and account dropdown

- [x] Reduce the oversized desktop buttons, especially their height, padding and icon gaps. Keep rounded edges, readable labels, focus rings and comfortable touch targets. Review shared button variants and local size overrides before changing global defaults.
- [x] Tighten the profile dropdown around the avatar, identity block, divider and action rows. Keep it anchored to the visible avatar. Preserve the dropdown interaction and sign-out behavior.
- [x] Use **IconMCP** for recognizable profile and sign-out icons. Replace the current edit pencil and generic right arrow with a person and a door/exit icon. Match existing stroke weight, optical size and alignment. Existing SVGs in `src/components/icons.tsx` already use IconMCP. Preserve attribution in `public/iconmcp-LICENSE.txt`.

See `src/components/workspace-menus.tsx` at `AccountMenu`, then review `src/components/ui.tsx`, `src/components/settings-page.tsx` and `src/styles.css`. The account and organization menus share row styles.

### 3. Profile page

- [x] Give **My profile** a deliberate layout. The layout uses a compact identity header with the photo and name, closely grouped photo controls, clear field hierarchy and a small save area. Use the existing visual language and avoid filler sections.
- [x] Preserve photo upload, preview, removal and validation, editable display name, read-only provider email, saving and error feedback, and avatar updates in the header.

See `src/routes/profile.tsx`, `PhotoField` and `SettingsPage`. Check shared changes on organization settings too.

### 4. Animated top-center switcher

- [x] Expand the centered pill around the organization picker on Home and settings and the board picker on a board. The charcoal surface continues through the picker, tracks the content height as results load and contracts back to the original pill.
- [x] Coordinate width, height, corner radius, chevron and content transitions. Keep the center stable without pushing the page around. Handle quick reopen, switching selections, outside click, Escape and keyboard focus. Use the existing Motion setup where useful and respect reduced motion.
- [x] Carry subtle motion through the UI, particularly button presses, menu opening, selection feedback and transitions between picker panes. Keep actions immediate and avoid distracting movement.

See `Switcher` in `src/components/switcher.tsx`, the shell styles in `src/styles.css`, `OrganizationMenu` in `src/components/workspace-menus.tsx` and `BoardSwitcher` in `src/components/boards.tsx`. Both use the same Motion transition.

### 5. Split organization and board picker

- [x] Replace the flat **All boards** picker on a board. Show organizations in one pane and the selected organization's boards in the other. Keep the current organization and board visibly identified. Preserve board search, creation, the rail shortcut and the B key. On narrow screens, use a compact drill-down with Back if both panes cannot fit.
- [x] Distinguish browsing another organization from committing a switch. Members can browse without changing the current board, activate the destination organization when a board is chosen, then navigate. Handle empty organizations, failed activation, lost membership and stale searches. Make the destination of board creation explicit.

See `src/components/board.tsx`, `src/components/boards.tsx` and `src/client/api.ts`.

### 6. Discoverable settings and organization pages

- [x] Settings and Organizations are linked directories. Members and invitations are tabs inside each organization’s settings. Provide clear navigation to both from familiar places. Home links directly to Members and Organization settings. Owners and admins can open Invite people from the roster. The account menu links to a settings hub with profile and organizations, plus an organization overview with direct access to settings, members and invitations where permitted.
- [x] Reuse the existing per-organization settings linked by the small icon beside each organization. Preserve organization creation, switching, role restrictions, invitations and member management. Keep board settings distinct from organization settings.

Existing routes include `/profile`, `/organizations/new`, `/organizations/$organizationId/settings` and `/b/$boardId/settings`. The new hub is at `/settings` and the overview is at `/organizations`. See `src/routes/organizations.$organizationId.settings.tsx` and `src/components/organization-people.tsx`.

## Shared decisions and data access

Migration 0013 isolates organizations. Migration 0014 adds optional card assignments. Migration 0015 associates new comments with the authenticated member so their profile photo can be resolved. Keep the discussion in `src/components/discussion.tsx` as a continuous feed with spacing between authors and a line beside replies. Keep the header, discussion and footer on a continuous off-white surface. The details panel is white with rounded corners and padding. Checklist entry accepts one item per line. The current board directory, snapshots, photos, writes and live rooms use the active organization. Preserve mandatory onboarding for accounts without memberships and the Google/GitHub sign-in flow.

The read-only `pickerBoards` server function in `src/server/queries.ts` accepts an organization ID, for example `{ data: "org-a" }`. It checks membership in the same query that reads board IDs and titles. An empty team returns `[]`. Missing membership returns `null`. Selecting a destination activates the organization before navigating. Failed activation refreshes the list to clear stale results. Creation always uses the active organization.

## Verification

Focused browser coverage in `tests/e2e/switcher.spec.ts`, `account.spec.ts`, `board.spec.ts`, `keyboard.spec.ts` and `interactions.spec.ts` checks pill bounds and focus on Home, settings and boards, plus tile actions, account changes, keyboard focus, reopening, reduced motion, mobile navigation, empty teams and lost membership. See [integration results](in-progress.md) for the complete run.
